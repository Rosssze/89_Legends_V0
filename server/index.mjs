/**
 * Real-Time Multiplayer Server for "89 Legends"
 * Express + Socket.IO — handles live rooms (2–10 players), private invite codes,
 * mobile tab-switch reconnection grace period (2 min), optional AI bots,
 * cheat-proof dealing, $5–$500 betting, and single-server static hosting.
 */

import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { Server } from 'socket.io';
import {
  BANKRUPT_RESET_CASH,
  BORROW_MAX_DEBT,
  BORROW_MIN,
  BORROW_STEP,
  DEFAULT_BET,
  MAX_BET,
  MIN_BET,
  STARTING_BANKER_CASH,
  STARTING_PLAYER_CASH,
  buildDealOrder,
  clampBet,
  compareBankerVsPlayer,
  createShuffledDeck,
  evaluateHand,
  formatMoney,
  formatSignedMoney,
  nextBotName,
  randomAiBet,
  serializeRoomForViewer,
  shouldBotDraw,
} from './gameEngine.mjs';
import {
  PRIVATE_CHAT_MAX_HISTORY,
  PRIVATE_CHAT_RATE_LIMIT_MS,
  getConversationKey,
  pickAiChatReply,
  validatePrivateChatMessage,
} from './privateChat.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3001;
const DISCONNECT_GRACE_MS = 120_000; // 2 minutes so switching to WhatsApp/SMS never kills a room!

const app = express();
app.use(cors());
app.use(express.json());

/** @type {Map<string, any>} roomCode -> room */
const rooms = new Map();
/** @type {Map<string, { code: string, playerId: string }>} socketId -> seat binding */
const socketBindings = new Map();
/** @type {Map<string, ReturnType<typeof setTimeout>>} `${code}:${playerId}` -> grace timer */
const disconnectTimers = new Map();

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, game: '89 Legends', activeRooms: rooms.size });
});

app.get('/api/rooms/:code', (req, res) => {
  const cleanCode = String(req.params.code || '').trim().toUpperCase();
  const room = rooms.get(cleanCode);
  if (!room) {
    return res.status(404).json({ ok: false, exists: false });
  }
  return res.json({
    ok: true,
    exists: true,
    code: room.code,
    phase: room.phase,
    playerCount: room.players.length,
  });
});

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
  pingTimeout: 60000,
  pingInterval: 25000,
});

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  do {
    code = '';
    for (let i = 0; i < 4; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
  } while (rooms.has(code));
  return code;
}

function clearRoomTimers(room) {
  if (!room.timers) return;
  for (const id of room.timers) {
    clearTimeout(id);
  }
  room.timers = [];
}

function cancelDisconnectTimer(code, playerId) {
  const key = `${code}:${playerId}`;
  const timer = disconnectTimers.get(key);
  if (timer) {
    clearTimeout(timer);
    disconnectTimers.delete(key);
  }
}

function syncBankerIndex(room) {
  let idx = room.players.findIndex((p) => p.role === 'banker');
  if (idx === -1 && room.players.length > 0) {
    room.players[0].role = 'banker';
    room.players[0].bet = 0;
    room.players[0].betLocked = true;
    idx = 0;
  }
  room.bankerIndex = idx;
}

function broadcastRoom(room, eventName = null, eventPayload = null) {
  syncBankerIndex(room);
  for (const player of room.players) {
    if (player.isBot || !player.socketId) continue;
    const sock = io.sockets.sockets.get(player.socketId);
    if (!sock) continue;
    sock.emit('room_state', serializeRoomForViewer(room, player.id));
    if (eventName) {
      sock.emit(eventName, eventPayload);
    }
  }
}

function createSeat({ id, socketId, name, role, isBot }) {
  return {
    id,
    socketId: socketId || null,
    connected: true,
    name: String(name || 'Player').trim().slice(0, 20) || 'Player',
    role,
    isBot,
    score: role === 'banker' ? STARTING_BANKER_CASH : STARTING_PLAYER_CASH,
    bet: role === 'banker' ? 0 : isBot ? randomAiBet() : DEFAULT_BET,
    betLocked: role === 'banker' || isBot,
    hand: [],
    revealed: false,
    turnDone: false,
    lastRoundDelta: null,
    lastOutcome: null,
    lastResultNote: null,
    debt: 0,
  };
}

function getBoundContext(socket) {
  const binding = socketBindings.get(socket.id);
  if (!binding) return null;
  const room = rooms.get(binding.code);
  if (!room) return null;
  const seatIndex = room.players.findIndex((p) => p.id === binding.playerId);
  if (seatIndex === -1) return null;
  return { room, playerId: binding.playerId, seatIndex, seat: room.players[seatIndex] };
}

function enterBettingPhase(room, resetCash = false) {
  clearRoomTimers(room);
  syncBankerIndex(room);

  room.deck = createShuffledDeck();
  room.phase = 'betting';
  room.activePlayerIndex = null;
  room.bankerInstantOpened = false;

  room.players.forEach((p) => {
    const startCash = p.role === 'banker' ? STARTING_BANKER_CASH : STARTING_PLAYER_CASH;
    if (resetCash) {
      p.score = startCash;
      p.debt = 0;
    }
    p.hand = [];
    p.revealed = false;
    p.turnDone = false;
    p.lastRoundDelta = null;
    p.lastOutcome = null;
    p.lastResultNote = null;

    if (p.role === 'banker') {
      p.bet = 0;
      p.betLocked = true;
    } else if (p.isBot) {
      p.bet = randomAiBet();
      p.betLocked = true;
    } else {
      p.bet = clampBet(p.bet || DEFAULT_BET);
      p.betLocked = false;
    }
  });

  const unlockedCount = room.players.filter((p) => p.role === 'player' && !p.betLocked).length;

  if (unlockedCount > 0) {
    room.betDeadline = Date.now() + 15_000;
    room.statusMessage = `Round ${room.roundNumber} — Players have 15s to place & lock bets ($${MIN_BET}–$${MAX_BET}), or current bet is locked automatically.`;

    const betTimer = setTimeout(() => {
      if (!rooms.has(room.code) || room.phase !== 'betting') return;
      const autoPlaced = [];
      room.players.forEach((p) => {
        if (p.role === 'player' && !p.betLocked) {
          p.bet = clampBet(p.bet || DEFAULT_BET);
          p.betLocked = true;
          autoPlaced.push(p.name);
        }
      });
      room.betDeadline = null;
      const total = room.players.reduce((s, p) => s + p.bet, 0);
      room.statusMessage =
        autoPlaced.length > 0
          ? `Time's up! Bets locked for ${autoPlaced.join(', ')} (${formatMoney(total)} total). Banker can now Deal Cards!`
          : `All bets locked (${formatMoney(total)} total)! Click Deal Cards.`;
      broadcastRoom(room, 'sfx', { type: 'click' });
    }, 15_000);
    room.timers.push(betTimer);
  } else {
    room.betDeadline = null;
    const total = room.players.reduce((s, p) => s + p.bet, 0);
    room.statusMessage = `Round ${room.roundNumber} — All bets placed (${formatMoney(total)} total)! Banker can click Deal Cards.`;
  }

  broadcastRoom(room);
}

function startDealingRound(room) {
  if (room.phase !== 'betting') return;
  if (room.players.length < 2) return;

  // Rule: Banker cannot start/deal before every other player has placed their bet
  const allLocked = room.players.every((p) => p.role === 'banker' || p.betLocked);
  if (!allLocked) return;

  clearRoomTimers(room);
  syncBankerIndex(room);
  room.betDeadline = null;

  room.deck = createShuffledDeck();
  room.phase = 'dealing';
  room.activePlayerIndex = null;
  room.statusMessage = `Round ${room.roundNumber} — Shuffling & dealing 2 cards each…`;
  broadcastRoom(room, 'sfx', { type: 'shuffle' });

  const dealOrder = buildDealOrder(room.players.length, room.bankerIndex);
  const stepMs = room.players.length <= 6 ? 105 : 90;

  dealOrder.forEach((seatIdx, step) => {
    const t = setTimeout(() => {
      if (!rooms.has(room.code) || room.phase !== 'dealing') return;
      const target = room.players[seatIdx];
      const card = room.deck.shift();
      if (target && card) {
        target.hand.push(card);
        broadcastRoom(room, 'sfx', { type: 'deal' });
      }
    }, 280 + step * stepMs);
    room.timers.push(t);
  });

  const finishTimer = setTimeout(() => {
    if (!rooms.has(room.code) || room.phase !== 'dealing') return;

    // Banker instant-open rule: Natural 8/9 or Two Face Cards settles immediately with no 3rd cards
    const banker = room.players[room.bankerIndex];
    if (banker) {
      const bankerEval = evaluateHand(banker.hand);
      if (bankerEval.mustRevealImmediately) {
        room.bankerInstantOpened = true;
        settleShowdown(
          room,
          `Banker (${banker.name}) opened ${bankerEval.label}! No 3rd cards — `
        );
        // Only if there are no human Players at the table (e.g. human Banker vs bots),
        // let 1 bot throw 1 single object — human Players always pick which object to throw.
        const hasHumanPlayers = room.players.some(
          (p) => !p.isBot && p.role !== 'banker'
        );
        const singleBotThrower = !hasHumanPlayers
          ? room.players.find((p) => p.isBot && p.role !== 'banker')
          : null;
        if (singleBotThrower) {
          const kinds = ['cake', 'poop', 'banana'];
          const bt = setTimeout(() => {
            if (!rooms.has(room.code) || room.phase !== 'showdown' || !room.bankerInstantOpened) return;
            const kind = kinds[Math.floor(Math.random() * kinds.length)];
            broadcastRoom(room, 'reaction_event', {
              id: `rx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              kind,
              fromId: singleBotThrower.id,
              fromName: singleBotThrower.name,
              bankerId: banker.id,
              bankerName: banker.name,
            });
          }, 650);
          room.timers.push(bt);
        }
        return;
      }
    }

    const openedNames = [];
    room.players.forEach((p) => {
      if (p.role === 'banker') return;
      const ev = evaluateHand(p.hand);
      if (ev.mustRevealImmediately) {
        p.turnDone = true;
        if (!p.isBot) {
          p.revealed = true;
          openedNames.push(`${p.name} (${ev.label})`);
        }
      }
    });

    const prefix = openedNames.length > 0 ? `Opened at once: ${openedNames.join(', ')}. ` : '';
    advanceTurn(room, prefix);
  }, 280 + dealOrder.length * stepMs + 260);
  room.timers.push(finishTimer);
}

function advanceTurn(room, prefix = '') {
  clearRoomTimers(room);
  syncBankerIndex(room);
  const n = room.players.length;

  for (let offset = 1; offset < n; offset++) {
    const idx = (room.bankerIndex + offset) % n;
    const seat = room.players[idx];
    if (!seat.turnDone) {
      room.phase = 'player_turns';
      room.activePlayerIndex = idx;
      room.statusMessage = `${prefix}${seat.name}'s turn — Draw 3rd card or Stand.`;
      broadcastRoom(room);
      if (seat.isBot) {
        scheduleBotAction(room, seat.id);
      }
      return;
    }
  }

  const banker = room.players[room.bankerIndex];
  if (banker && !banker.turnDone) {
    const bankerEval = evaluateHand(banker.hand);
    room.phase = 'banker_turn';
    room.activePlayerIndex = room.bankerIndex;
    room.statusMessage = bankerEval.mustRevealImmediately
      ? `${prefix}Banker (${banker.name}) turn — Open Cards for showdown.`
      : `${prefix}Banker (${banker.name}) turn — Draw 3rd card or Open Cards.`;
    broadcastRoom(room);
    if (banker.isBot) {
      scheduleBotAction(room, banker.id);
    }
    return;
  }

  settleShowdown(room);
}

function scheduleBotAction(room, botId) {
  const delay = room.players.length <= 5 ? 600 : 400;
  const t = setTimeout(() => {
    if (!rooms.has(room.code)) return;
    const idx = room.players.findIndex((p) => p.id === botId);
    if (idx === -1 || idx !== room.activePlayerIndex) return;
    const bot = room.players[idx];
    if (bot.turnDone) return;

    if (shouldBotDraw(bot.hand, bot.role === 'banker')) {
      handleSeatDraw(room, idx);
    } else {
      handleSeatStand(room, idx);
    }
  }, delay);
  room.timers.push(t);
}

function handleSeatDraw(room, seatIndex) {
  const seat = room.players[seatIndex];
  if (!seat || seat.turnDone || seat.hand.length >= 3) return;
  const ev = evaluateHand(seat.hand);
  if (ev.mustRevealImmediately) return;

  const card = room.deck.shift();
  if (card) {
    seat.hand.push(card);
  }
  seat.turnDone = true;
  broadcastRoom(room, 'sfx', { type: 'deal' });

  if (seatIndex === room.bankerIndex) {
    settleShowdown(room);
  } else {
    advanceTurn(room);
  }
}

function handleSeatStand(room, seatIndex) {
  const seat = room.players[seatIndex];
  if (!seat || seat.turnDone) return;
  seat.turnDone = true;
  broadcastRoom(room, 'sfx', { type: 'click' });

  if (seatIndex === room.bankerIndex) {
    settleShowdown(room);
  } else {
    advanceTurn(room);
  }
}

function settleShowdown(room, statusPrefix = '') {
  clearRoomTimers(room);
  syncBankerIndex(room);
  const banker = room.players[room.bankerIndex];
  if (!banker) return;

  let bankerNetDelta = 0;
  let wins = 0;
  let losses = 0;
  let ties = 0;

  room.players.forEach((p, idx) => {
    p.revealed = true;
    p.turnDone = true;
    if (idx === room.bankerIndex) return;

    const result = compareBankerVsPlayer(banker.hand, p.hand);
    const amount = p.bet * result.multiplier;

    if (result.winner === 'player') {
      p.lastRoundDelta = amount;
      p.lastOutcome = 'win';
      p.score += amount;
      bankerNetDelta -= amount;
      losses += 1;
    } else if (result.winner === 'banker') {
      p.lastRoundDelta = -amount;
      p.lastOutcome = 'loss';
      p.score -= amount;
      bankerNetDelta += amount;
      wins += 1;
    } else {
      p.lastRoundDelta = 0;
      p.lastOutcome = 'tie';
      ties += 1;
    }
    p.lastResultNote = result.reason;
  });

  banker.lastRoundDelta = bankerNetDelta;
  banker.score += bankerNetDelta;
  banker.lastOutcome = bankerNetDelta > 0 ? 'win' : bankerNetDelta < 0 ? 'loss' : 'tie';
  banker.lastResultNote = `${wins}W · ${losses}L${ties ? ` · ${ties}T` : ''}`;

  room.phase = 'showdown';
  room.activePlayerIndex = null;
  room.statusMessage = `${statusPrefix}Round ${room.roundNumber} complete! Banker (${banker.name}): ${formatSignedMoney(bankerNetDelta)}.`;
  broadcastRoom(room, 'sfx', { type: 'showdown' });
}

function clearPlayerPrivateChats(room, playerId) {
  if (room.privateChats) {
    for (const key of room.privateChats.keys()) {
      const parts = key.split('::');
      if (parts.includes(playerId)) {
        room.privateChats.delete(key);
      }
    }
  }
  if (room.lastPrivateChatByPlayer) {
    room.lastPrivateChatByPlayer.delete(playerId);
  }
}

function permanentlyRemovePlayer(code, playerId) {
  cancelDisconnectTimer(code, playerId);

  const room = rooms.get(code);
  if (!room) return;

  const idx = room.players.findIndex((p) => p.id === playerId);
  if (idx === -1) return;

  clearPlayerPrivateChats(room, playerId);

  const removed = room.players[idx];
  if (removed.socketId) {
    socketBindings.delete(removed.socketId);
  }

  const wasActive = room.activePlayerIndex === idx;
  const wasBanker = removed.role === 'banker';
  room.players.splice(idx, 1);

  const remainingHumans = room.players.filter((p) => !p.isBot);
  if (remainingHumans.length === 0) {
    clearRoomTimers(room);
    rooms.delete(code);
    return;
  }

  if (room.hostId === playerId) {
    room.hostId = remainingHumans[0].id;
  }

  if (wasBanker) {
    room.players.forEach((p) => {
      p.role = 'player';
    });
    remainingHumans[0].role = 'banker';
    remainingHumans[0].bet = 0;
    remainingHumans[0].betLocked = true;
  }

  syncBankerIndex(room);

  if (room.players.length < 2) {
    clearRoomTimers(room);
    room.phase = 'lobby';
    room.activePlayerIndex = null;
    room.statusMessage = 'Waiting for at least 2 players to start.';
    broadcastRoom(room);
    return;
  }

  if (wasBanker && room.phase !== 'lobby') {
    enterBettingPhase(room, false);
    return;
  }

  if (wasActive && (room.phase === 'player_turns' || room.phase === 'banker_turn')) {
    advanceTurn(room);
    return;
  }

  if (room.activePlayerIndex !== null && idx < room.activePlayerIndex) {
    room.activePlayerIndex -= 1;
  }

  broadcastRoom(room);
}

function handleSocketLeaveImmediately(socket) {
  const ctx = getBoundContext(socket);
  if (!ctx) return;
  socket.leave(ctx.room.code);
  permanentlyRemovePlayer(ctx.room.code, ctx.playerId);
}

io.on('connection', (socket) => {
  socket.on('create_room', (payload, ack) => {
    const {
      playerName,
      clientId,
      rotateBanker = false,
      bankerRoundsPerPlayer = 3,
    } = payload || {};
    handleSocketLeaveImmediately(socket);

    const playerId = String(clientId || socket.id).slice(0, 48);
    const code = generateRoomCode();
    const clampedRounds = Math.max(
      1,
      Math.min(10, Math.round(Number(bankerRoundsPerPlayer) || 3))
    );
    const hostSeat = createSeat({
      id: playerId,
      socketId: socket.id,
      name: playerName || 'Host',
      role: 'banker',
      isBot: false,
    });

    const room = {
      code,
      hostId: playerId,
      phase: 'lobby',
      roundNumber: 1,
      deck: [],
      players: [hostSeat],
      bankerIndex: 0,
      rotateBanker: Boolean(rotateBanker),
      bankerRoundsPerPlayer: clampedRounds,
      bankerRoundCount: 1,
      activePlayerIndex: null,
      statusMessage: 'Share the room code or invite link with friends!',
      loans: [],
      loanRequests: [],
      timers: [],
      lastThrowByPlayer: new Map(),
      privateChats: new Map(),
      lastPrivateChatByPlayer: new Map(),
    };

    rooms.set(code, room);
    socketBindings.set(socket.id, { code, playerId });
    socket.join(code);

    const snapshot = serializeRoomForViewer(room, playerId);
    if (typeof ack === 'function') {
      ack({ ok: true, code, playerId, room: snapshot });
    }
    broadcastRoom(room);
  });

  socket.on('join_room', (payload, ack) => {
    const { code, playerName, clientId } = payload || {};
    const cleanCode = String(code || '').trim().toUpperCase();
    const room = rooms.get(cleanCode);
    if (!room) {
      if (typeof ack === 'function') {
        ack({
          ok: false,
          error: `Room "${cleanCode}" not found. Ask the Host to check the 4-letter code.`,
        });
      }
      return;
    }

    const playerId = String(clientId || socket.id).slice(0, 48);

    // If this same clientId is already seated in the room (e.g., reconnecting), reattach cleanly!
    const existingSeat = room.players.find((p) => p.id === playerId);
    if (existingSeat) {
      cancelDisconnectTimer(cleanCode, playerId);
      if (existingSeat.socketId && existingSeat.socketId !== socket.id) {
        socketBindings.delete(existingSeat.socketId);
      }
      existingSeat.socketId = socket.id;
      existingSeat.connected = true;
      if (playerName && String(playerName).trim()) {
        existingSeat.name = String(playerName).trim().slice(0, 20);
      }
      socketBindings.set(socket.id, { code: cleanCode, playerId });
      socket.join(cleanCode);

      const snapshot = serializeRoomForViewer(room, playerId);
      if (typeof ack === 'function') {
        ack({ ok: true, code: cleanCode, playerId, room: snapshot });
      }
      broadcastRoom(room);
      return;
    }

    if (room.players.length >= 10) {
      if (typeof ack === 'function') {
        ack({ ok: false, error: 'Room is full (max 10 players).' });
      }
      return;
    }

    handleSocketLeaveImmediately(socket);

    const newSeat = createSeat({
      id: playerId,
      socketId: socket.id,
      name: playerName || `Player ${room.players.length + 1}`,
      role: 'player',
      isBot: false,
    });

    if (room.phase !== 'lobby' && room.phase !== 'betting') {
      newSeat.turnDone = true;
      newSeat.betLocked = true;
    }

    room.players.push(newSeat);
    socketBindings.set(socket.id, { code: cleanCode, playerId });
    socket.join(cleanCode);

    const snapshot = serializeRoomForViewer(room, playerId);
    if (typeof ack === 'function') {
      ack({ ok: true, code: cleanCode, playerId, room: snapshot });
    }
    broadcastRoom(room);
  });

  socket.on('rejoin_room', (payload, ack) => {
    const { code, clientId } = payload || {};
    const cleanCode = String(code || '').trim().toUpperCase();
    const room = rooms.get(cleanCode);
    if (!room || !clientId) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Room expired.' });
      return;
    }

    const seat = room.players.find((p) => p.id === clientId);
    if (!seat) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Seat no longer exists.' });
      return;
    }

    cancelDisconnectTimer(cleanCode, clientId);
    if (seat.socketId && seat.socketId !== socket.id) {
      socketBindings.delete(seat.socketId);
    }
    seat.socketId = socket.id;
    seat.connected = true;
    socketBindings.set(socket.id, { code: cleanCode, playerId: clientId });
    socket.join(cleanCode);

    const snapshot = serializeRoomForViewer(room, clientId);
    if (typeof ack === 'function') {
      ack({ ok: true, code: cleanCode, playerId: clientId, room: snapshot });
    }
    broadcastRoom(room);
  });

  socket.on('leave_room', () => {
    handleSocketLeaveImmediately(socket);
  });

  socket.on('set_banker', ({ targetId }) => {
    const ctx = getBoundContext(socket);
    if (!ctx || ctx.room.hostId !== ctx.playerId) return;
    const { room } = ctx;
    if (room.phase !== 'lobby' && room.phase !== 'betting' && room.phase !== 'showdown') return;

    const target = room.players.find((p) => p.id === targetId);
    if (!target) return;

    room.players.forEach((p) => {
      const makeBanker = p.id === targetId;
      p.role = makeBanker ? 'banker' : 'player';
      if (room.phase === 'lobby') {
        p.score = makeBanker ? STARTING_BANKER_CASH : STARTING_PLAYER_CASH;
      }
      if (makeBanker) {
        p.bet = 0;
        p.betLocked = true;
      } else {
        p.bet = clampBet(p.bet || DEFAULT_BET);
        p.betLocked = p.isBot;
      }
    });

    room.bankerRoundCount = 1;
    syncBankerIndex(room);
    broadcastRoom(room);
  });

  socket.on('set_banker_rotation', ({ enabled, roundsPerPlayer } = {}) => {
    const ctx = getBoundContext(socket);
    if (!ctx || ctx.room.hostId !== ctx.playerId) return;
    const { room } = ctx;

    if (typeof enabled === 'boolean') {
      room.rotateBanker = enabled;
    }
    if (roundsPerPlayer !== undefined) {
      room.bankerRoundsPerPlayer = Math.max(
        1,
        Math.min(10, Math.round(Number(roundsPerPlayer) || 3))
      );
    }
    broadcastRoom(room);
  });

  socket.on('add_bot', () => {
    const ctx = getBoundContext(socket);
    if (!ctx || ctx.room.hostId !== ctx.playerId) return;
    const { room } = ctx;
    if (room.players.length >= 10) return;

    const bot = createSeat({
      id: `bot-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      socketId: null,
      name: nextBotName(room.players),
      role: 'player',
      isBot: true,
    });
    if (room.phase !== 'lobby' && room.phase !== 'betting') {
      bot.turnDone = true;
    }
    room.players.push(bot);
    broadcastRoom(room);
  });

  socket.on('remove_bot', ({ botId }) => {
    const ctx = getBoundContext(socket);
    if (!ctx || ctx.room.hostId !== ctx.playerId || ctx.room.phase !== 'lobby') return;
    const { room } = ctx;

    const idx = room.players.findIndex((p) => p.id === botId && p.isBot);
    if (idx === -1) return;
    room.players.splice(idx, 1);
    syncBankerIndex(room);
    broadcastRoom(room);
  });

  socket.on('start_match', () => {
    const ctx = getBoundContext(socket);
    if (!ctx || ctx.room.hostId !== ctx.playerId) return;
    if (ctx.room.players.length < 2) return;

    ctx.room.roundNumber = 1;
    enterBettingPhase(ctx.room, true);
  });

  socket.on('set_bet', ({ amount }) => {
    const ctx = getBoundContext(socket);
    if (!ctx || ctx.room.phase !== 'betting') return;
    if (ctx.seat.role === 'banker') return;

    ctx.seat.bet = clampBet(amount);
    ctx.seat.betLocked = false;
    broadcastRoom(ctx.room);
  });

  socket.on('lock_bet', ({ amount }) => {
    const ctx = getBoundContext(socket);
    if (!ctx || ctx.room.phase !== 'betting') return;
    if (ctx.seat.role === 'banker') return;

    if (amount !== undefined) {
      ctx.seat.bet = clampBet(amount);
    }
    ctx.seat.betLocked = true;

    const allLocked = ctx.room.players.every((p) => p.role === 'banker' || p.betLocked);
    if (allLocked) {
      clearRoomTimers(ctx.room);
      ctx.room.betDeadline = null;
      const total = ctx.room.players.reduce((s, p) => s + p.bet, 0);
      ctx.room.statusMessage = `All bets locked (${formatMoney(total)} total)! Banker can now Deal Cards.`;
    }
    broadcastRoom(ctx.room);
  });

  socket.on('deal_round', () => {
    const ctx = getBoundContext(socket);
    if (!ctx || ctx.room.phase !== 'betting') return;

    const { room, playerId } = ctx;
    const isHostOrBanker =
      room.hostId === playerId || room.players[room.bankerIndex]?.id === playerId;
    if (!isHostOrBanker) return;

    const allLocked = room.players.every((p) => p.role === 'banker' || p.betLocked);
    if (!allLocked) return;

    startDealingRound(room);
  });

  socket.on('draw_card', () => {
    const ctx = getBoundContext(socket);
    if (!ctx) return;
    const { room, seatIndex } = ctx;
    if (room.phase !== 'player_turns' && room.phase !== 'banker_turn') return;
    if (seatIndex !== room.activePlayerIndex) return;
    handleSeatDraw(room, seatIndex);
  });

  socket.on('stand', () => {
    const ctx = getBoundContext(socket);
    if (!ctx) return;
    const { room, seatIndex } = ctx;
    if (room.phase !== 'player_turns' && room.phase !== 'banker_turn') return;
    if (seatIndex !== room.activePlayerIndex) return;
    handleSeatStand(room, seatIndex);
  });

  socket.on('next_round', () => {
    const ctx = getBoundContext(socket);
    if (!ctx || ctx.room.phase !== 'showdown') return;
    const { room, playerId } = ctx;

    const isHostOrBanker =
      room.hostId === playerId || room.players[room.bankerIndex]?.id === playerId;
    if (!isHostOrBanker) return;

    room.roundNumber += 1;

    if (room.rotateBanker && room.players.length >= 2) {
      const targetRounds = room.bankerRoundsPerPlayer || 3;
      const currentCount = room.bankerRoundCount || 1;
      if (currentCount >= targetRounds) {
        const nextBankerIndex = (room.bankerIndex + 1) % room.players.length;
        room.players.forEach((p, idx) => {
          const isNextBanker = idx === nextBankerIndex;
          p.role = isNextBanker ? 'banker' : 'player';
          if (isNextBanker) {
            p.bet = 0;
            p.betLocked = true;
          } else {
            p.bet = clampBet(p.bet || DEFAULT_BET);
            p.betLocked = p.isBot;
          }
        });
        syncBankerIndex(room);
        room.bankerRoundCount = 1;
      } else {
        room.bankerRoundCount = currentCount + 1;
      }
    } else {
      room.bankerRoundCount = 1;
    }

    enterBettingPhase(room, false);
  });

  socket.on('restart_game', () => {
    const ctx = getBoundContext(socket);
    if (!ctx || ctx.room.hostId !== ctx.playerId) return;

    ctx.room.roundNumber = 1;
    ctx.room.bankerRoundCount = 1;
    ctx.room.loans = [];
    ctx.room.loanRequests = [];
    enterBettingPhase(ctx.room, true);
  });

  socket.on('top_up', () => {
    const ctx = getBoundContext(socket);
    if (!ctx || ctx.seat.score >= MIN_BET) return;

    ctx.seat.score += 1000;
    broadcastRoom(ctx.room);
  });

  const applyApprovedLoan = (room, borrower, lender, roundedAmount) => {
    lender.score -= roundedAmount;
    borrower.score += roundedAmount;

    if (!Array.isArray(room.loans)) {
      room.loans = [];
    }

    const existing = room.loans.find(
      (l) => l.borrowerId === borrower.id && l.lenderId === lender.id && l.remaining > 0,
    );
    if (existing) {
      existing.amount += roundedAmount;
      existing.remaining += roundedAmount;
      existing.borrowerName = borrower.name;
      existing.lenderName = lender.name;
    } else {
      room.loans.push({
        id: `loan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        borrowerId: borrower.id,
        borrowerName: borrower.name,
        lenderId: lender.id,
        lenderName: lender.name,
        amount: roundedAmount,
        remaining: roundedAmount,
        createdAt: Date.now(),
      });
    }
  };

  socket.on('borrow_money', (payload, ack) => {
    const ctx = getBoundContext(socket);
    if (!ctx) {
      ack?.({ ok: false, error: 'Room not found.' });
      return;
    }

    const { room, seat: borrower } = ctx;
    if (room.phase !== 'betting' && room.phase !== 'showdown') {
      ack?.({ ok: false, error: 'Can only borrow money between rounds.' });
      return;
    }
    if (borrower.score >= 0) {
      ack?.({ ok: false, error: 'You can only borrow when your cash is negative.' });
      return;
    }

    const lenderId = typeof payload?.lenderId === 'string' ? payload.lenderId : '';
    const lender = room.players.find((p) => p.id === lenderId && p.id !== borrower.id);
    if (!lender) {
      ack?.({ ok: false, error: 'Selected lender not found.' });
      return;
    }

    const rawAmount = Number(payload?.amount);
    const roundedAmount = Number.isFinite(rawAmount) ? Math.round(rawAmount / 5) * 5 : 0;
    if (roundedAmount < 5 || roundedAmount > lender.score) {
      ack?.({ ok: false, error: `${lender.name} does not have enough cash for that loan.` });
      return;
    }

    // AI bots consent automatically
    if (lender.isBot) {
      applyApprovedLoan(room, borrower, lender, roundedAmount);
      room.statusMessage = `${lender.name} agreed to lend $${roundedAmount} to ${borrower.name}.`;
      broadcastRoom(room);
      ack?.({ ok: true, pending: false });
      return;
    }

    // Human players must be notified and give consent
    if (!Array.isArray(room.loanRequests)) {
      room.loanRequests = [];
    }

    const existingReq = room.loanRequests.find(
      (r) => r.borrowerId === borrower.id && r.lenderId === lender.id,
    );
    const request = existingReq
      ? Object.assign(existingReq, {
          amount: roundedAmount,
          borrowerName: borrower.name,
          lenderName: lender.name,
          createdAt: Date.now(),
        })
      : {
          id: `lreq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          borrowerId: borrower.id,
          borrowerName: borrower.name,
          lenderId: lender.id,
          lenderName: lender.name,
          amount: roundedAmount,
          createdAt: Date.now(),
        };

    if (!existingReq) {
      room.loanRequests.push(request);
    }

    room.statusMessage = `${borrower.name} is asking ${lender.name} to borrow $${roundedAmount}…`;
    broadcastRoom(room);
    ack?.({ ok: true, pending: true, request });
  });

  socket.on('respond_loan_request', (payload, ack) => {
    const ctx = getBoundContext(socket);
    if (!ctx) {
      ack?.({ ok: false, error: 'Room not found.' });
      return;
    }

    const { room, seat: lender } = ctx;
    const requestId = typeof payload?.requestId === 'string' ? payload.requestId : '';
    const approve = Boolean(payload?.approve);

    if (!Array.isArray(room.loanRequests)) {
      room.loanRequests = [];
    }

    const reqIndex = room.loanRequests.findIndex(
      (r) => r.id === requestId && r.lenderId === lender.id,
    );
    if (reqIndex === -1) {
      ack?.({ ok: false, error: 'Loan request not found or already handled.' });
      return;
    }

    const [req] = room.loanRequests.splice(reqIndex, 1);
    const borrower = room.players.find((p) => p.id === req.borrowerId);

    if (!approve) {
      room.statusMessage = `${lender.name} declined ${req.borrowerName}'s loan request ($${req.amount}).`;
      broadcastRoom(room);
      ack?.({ ok: true, approved: false });
      return;
    }

    if (!borrower) {
      ack?.({ ok: false, error: 'Borrower is no longer in the room.' });
      broadcastRoom(room);
      return;
    }
    if (borrower.score >= 0) {
      ack?.({ ok: false, error: `${borrower.name}'s cash is no longer negative.` });
      broadcastRoom(room);
      return;
    }
    if (lender.score < req.amount) {
      ack?.({ ok: false, error: 'You no longer have enough cash for this loan.' });
      broadcastRoom(room);
      return;
    }

    applyApprovedLoan(room, borrower, lender, req.amount);
    room.statusMessage = `${lender.name} agreed to lend $${req.amount} to ${borrower.name}!`;
    broadcastRoom(room);
    ack?.({ ok: true, approved: true });
  });

  socket.on('repay_loan', (payload, ack) => {
    const ctx = getBoundContext(socket);
    if (!ctx) {
      ack?.({ ok: false, error: 'Room not found.' });
      return;
    }

    const { room, seat: borrower } = ctx;
    if (room.phase !== 'betting' && room.phase !== 'showdown') {
      ack?.({ ok: false, error: 'Can only repay loans between rounds.' });
      return;
    }

    const loanId = typeof payload?.loanId === 'string' ? payload.loanId : '';
    const loans = Array.isArray(room.loans) ? room.loans : [];
    const loanIndex = loans.findIndex((l) => l.id === loanId && l.borrowerId === borrower.id);
    if (loanIndex === -1) {
      ack?.({ ok: false, error: 'Loan record not found.' });
      return;
    }

    const loan = loans[loanIndex];
    const requested =
      payload?.amount !== undefined && payload?.amount !== null
        ? Math.round(Number(payload.amount) / 5) * 5
        : loan.remaining;
    const repayAmount = Math.min(loan.remaining, Math.max(5, requested));

    if (!Number.isFinite(repayAmount) || repayAmount <= 0) {
      ack?.({ ok: false, error: 'Invalid repayment amount.' });
      return;
    }
    if (borrower.score < repayAmount) {
      ack?.({ ok: false, error: `Not enough cash. Need $${repayAmount} to repay.` });
      return;
    }

    borrower.score -= repayAmount;
    const lender = room.players.find((p) => p.id === loan.lenderId);
    if (lender) {
      lender.score += repayAmount;
    }

    loan.remaining -= repayAmount;
    if (loan.remaining <= 0) {
      loans.splice(loanIndex, 1);
    }

    room.statusMessage = `${borrower.name} paid back $${repayAmount} to ${loan.lenderName}!`;
    broadcastRoom(room);
    ack?.({ ok: true });
  });

  socket.on('house_borrow', (payload, ack) => {
    const ctx = getBoundContext(socket);
    if (!ctx) {
      ack?.({ ok: false, error: 'Room not found.' });
      return;
    }

    const { room, seat } = ctx;
    // Borrowing is only allowed between rounds (showdown), never during betting or mid-hand
    if (room.phase !== 'showdown') {
      ack?.({ ok: false, error: 'Borrowing is only allowed between rounds.' });
      return;
    }

    const currentDebt = seat.debt ?? 0;
    const remainingCap = Math.max(0, BORROW_MAX_DEBT - currentDebt);
    if (remainingCap < BORROW_MIN) {
      ack?.({ ok: false, error: `Debt cap of $${BORROW_MAX_DEBT.toLocaleString()} reached.` });
      return;
    }

    const rawAmount = Number(payload?.amount);
    if (
      !Number.isFinite(rawAmount) ||
      rawAmount < BORROW_MIN ||
      rawAmount > remainingCap ||
      rawAmount % BORROW_STEP !== 0
    ) {
      ack?.({
        ok: false,
        error: `Amount must be $${BORROW_MIN}–$${remainingCap.toLocaleString()} in $${BORROW_STEP} steps.`,
      });
      return;
    }

    seat.score += rawAmount;
    seat.debt = currentDebt + rawAmount;
    broadcastRoom(room);
    ack?.({ ok: true, amount: rawAmount, cash: seat.score, debt: seat.debt });
  });

  socket.on('house_repay', (payload, ack) => {
    const ctx = getBoundContext(socket);
    if (!ctx) {
      ack?.({ ok: false, error: 'Room not found.' });
      return;
    }

    const { room, seat } = ctx;
    if (room.phase !== 'showdown') {
      ack?.({ ok: false, error: 'Repaying is only allowed between rounds.' });
      return;
    }

    const currentDebt = seat.debt ?? 0;
    if (currentDebt <= 0) {
      ack?.({ ok: false, error: 'You have no debt to repay.' });
      return;
    }

    const maxRepayable = Math.max(0, Math.min(seat.score, currentDebt));
    if (maxRepayable <= 0) {
      ack?.({ ok: false, error: 'Not enough cash to repay debt.' });
      return;
    }

    let repayAmount = 0;
    if (payload?.all) {
      repayAmount = maxRepayable;
    } else {
      const rawAmount = Number(payload?.amount);
      if (
        !Number.isFinite(rawAmount) ||
        rawAmount < BORROW_STEP ||
        rawAmount > maxRepayable ||
        rawAmount % BORROW_STEP !== 0
      ) {
        ack?.({
          ok: false,
          error: `Repay amount must be in $${BORROW_STEP} steps up to $${maxRepayable.toLocaleString()}, or choose Repay All.`,
        });
        return;
      }
      repayAmount = rawAmount;
    }

    seat.score -= repayAmount;
    seat.debt = Math.max(0, currentDebt - repayAmount);
    broadcastRoom(room);
    ack?.({ ok: true, repaid: repayAmount, cash: seat.score, debt: seat.debt });
  });

  socket.on('bankrupt_restart', (ack) => {
    const ctx = getBoundContext(socket);
    if (!ctx) {
      ack?.({ ok: false, error: 'Room not found.' });
      return;
    }

    const { room, seat } = ctx;
    if (room.phase !== 'showdown') {
      ack?.({ ok: false, error: 'Can only reset between rounds.' });
      return;
    }
    if (seat.score >= MIN_BET || (seat.debt ?? 0) < BORROW_MAX_DEBT) {
      ack?.({ ok: false, error: 'You are not bankrupt.' });
      return;
    }

    seat.score = BANKRUPT_RESET_CASH;
    seat.debt = 0;
    broadcastRoom(room);
    ack?.({ ok: true, cash: seat.score, debt: seat.debt });
  });

  socket.on('throw_reaction', (payload, ack) => {
    const respond = (result) => {
      if (typeof ack === 'function') ack(result);
    };

    const ctx = getBoundContext(socket);
    if (!ctx) {
      respond({ ok: false, error: 'Not in a room.' });
      return;
    }

    const { room, seat } = ctx;
    if (room.phase === 'lobby') {
      respond({ ok: false, error: 'Start the match before throwing items.' });
      return;
    }

    const { kind, targetId } = payload || {};
    if (kind !== 'cake' && kind !== 'poop' && kind !== 'banana') {
      respond({ ok: false, error: 'Invalid throwable item.' });
      return;
    }

    const banker = room.players[room.bankerIndex];
    const target = targetId
      ? room.players.find((p) => p.id === targetId)
      : banker;

    if (!target) {
      respond({ ok: false, error: 'Target player not found.' });
      return;
    }
    if (target.id === seat.id) {
      respond({ ok: false, error: 'Select another player as your target.' });
      return;
    }

    const THROW_COOLDOWN_MS = 5000;
    const THROW_DURATIONS = { banana: 2500, cake: 3000, poop: 3500 };
    if (!room.lastThrowByPlayer) {
      room.lastThrowByPlayer = new Map();
    }

    const now = Date.now();
    const lastAt = room.lastThrowByPlayer.get(seat.id) || 0;
    const elapsed = now - lastAt;
    if (elapsed < THROW_COOLDOWN_MS) {
      const cooldownMs = THROW_COOLDOWN_MS - elapsed;
      respond({
        ok: false,
        error: `Please wait ${Math.ceil(cooldownMs / 1000)}s before throwing again.`,
        cooldownMs,
      });
      return;
    }

    room.lastThrowByPlayer.set(seat.id, now);

    const eventPayload = {
      id: `rx-${now}-${Math.random().toString(36).slice(2, 7)}`,
      kind,
      fromId: seat.id,
      fromName: seat.name,
      targetId: target.id,
      targetName: target.name,
      bankerId: banker ? banker.id : target.id,
      bankerName: banker ? banker.name : target.name,
      durationMs: THROW_DURATIONS[kind],
    };

    broadcastRoom(room, 'reaction_event', eventPayload);
    respond({ ok: true, cooldownMs: THROW_COOLDOWN_MS, event: eventPayload });
  });

  socket.on('chat:private:send', (payload, ack) => {
    const respond = (result) => {
      if (typeof ack === 'function') ack(result);
    };

    const ctx = getBoundContext(socket);
    if (!ctx) {
      respond({ ok: false, error: 'Not in a room.' });
      return;
    }

    const { room, seat } = ctx;
    const banker = room.players[room.bankerIndex];

    // Rule: The current banker cannot send or receive private messages
    if (seat.role === 'banker' || (banker && banker.id === seat.id)) {
      respond({
        ok: false,
        code: 'BANKER_FORBIDDEN',
        error: 'Banker cannot send or receive private messages.',
      });
      return;
    }

    const toPlayerId = String(payload?.toPlayerId || '').trim();
    if (!toPlayerId || toPlayerId === seat.id) {
      respond({ ok: false, code: 'INVALID_TARGET', error: 'Invalid recipient.' });
      return;
    }

    // Verify receiver is in the same room and is not the current banker
    const receiver = room.players.find((p) => p.id === toPlayerId);
    if (!receiver) {
      respond({ ok: false, code: 'NOT_IN_ROOM', error: 'Recipient is not in this room.' });
      return;
    }
    if (receiver.role === 'banker' || (banker && banker.id === receiver.id)) {
      respond({
        ok: false,
        code: 'BANKER_FORBIDDEN',
        error: 'Cannot send private messages to the current banker.',
      });
      return;
    }

    // Rate limit: max 1 message per second per player
    if (!room.lastPrivateChatByPlayer) {
      room.lastPrivateChatByPlayer = new Map();
    }
    const now = Date.now();
    const lastSentAt = room.lastPrivateChatByPlayer.get(seat.id) || 0;
    const elapsed = now - lastSentAt;
    if (elapsed < PRIVATE_CHAT_RATE_LIMIT_MS) {
      const retryAfterMs = PRIVATE_CHAT_RATE_LIMIT_MS - elapsed;
      respond({
        ok: false,
        code: 'RATE_LIMITED',
        error: 'Please wait 1 second between messages.',
        retryAfterMs,
      });
      return;
    }

    // Anti-collusion validation (max 100 chars, card rank/suit blocker, quick phrases only during a hand)
    const validation = validatePrivateChatMessage(payload?.message, room.phase);
    if (!validation.ok) {
      respond(validation);
      return;
    }

    room.lastPrivateChatByPlayer.set(seat.id, now);

    // Store in memory only (max 50 messages per conversation), never in serialized room state
    if (!room.privateChats) {
      room.privateChats = new Map();
    }
    const convKey = getConversationKey(seat.id, receiver.id);
    const history = room.privateChats.get(convKey) || [];
    history.push({
      fromPlayerId: seat.id,
      toPlayerId: receiver.id,
      message: validation.message,
      timestamp: now,
    });
    if (history.length > PRIVATE_CHAT_MAX_HISTORY) {
      history.splice(0, history.length - PRIVATE_CHAT_MAX_HISTORY);
    }
    room.privateChats.set(convKey, history);

    // Deliver ONLY to the intended recipient's socket (never broadcast to room or banker)
    if (!receiver.isBot && receiver.socketId) {
      io.to(receiver.socketId).emit('chat:private:receive', {
        fromPlayerId: seat.id,
        message: validation.message,
        timestamp: now,
      });
    } else if (receiver.isBot) {
      // Optional AI bot canned reply in private rooms, delivered ONLY to sender
      const delayMs = 700 + Math.floor(Math.random() * 750);
      const botId = receiver.id;
      const senderId = seat.id;
      const replyTimer = setTimeout(() => {
        const latestRoom = rooms.get(room.code);
        if (!latestRoom) return;
        const latestBanker = latestRoom.players[latestRoom.bankerIndex];
        const latestSender = latestRoom.players.find((p) => p.id === senderId);
        const latestBot = latestRoom.players.find((p) => p.id === botId);
        if (!latestSender || !latestBot || !latestSender.socketId) return;
        if (
          latestSender.role === 'banker' ||
          latestBot.role === 'banker' ||
          (latestBanker && (latestBanker.id === senderId || latestBanker.id === botId))
        ) {
          return;
        }
        const replyText = pickAiChatReply();
        const replyTs = Date.now();
        const botHistory = latestRoom.privateChats?.get(convKey) || [];
        botHistory.push({
          fromPlayerId: botId,
          toPlayerId: senderId,
          message: replyText,
          timestamp: replyTs,
        });
        if (botHistory.length > PRIVATE_CHAT_MAX_HISTORY) {
          botHistory.splice(0, botHistory.length - PRIVATE_CHAT_MAX_HISTORY);
        }
        latestRoom.privateChats?.set(convKey, botHistory);
        io.to(latestSender.socketId).emit('chat:private:receive', {
          fromPlayerId: botId,
          message: replyText,
          timestamp: replyTs,
        });
      }, delayMs);
      room.timers.push(replyTimer);
    }

    respond({
      ok: true,
      toPlayerId: receiver.id,
      message: validation.message,
      timestamp: now,
    });
  });

  socket.on('disconnect', () => {
    const ctx = getBoundContext(socket);
    if (!ctx) return;

    const { room, playerId, seat } = ctx;
    socketBindings.delete(socket.id);

    // Only mark disconnected if this socket is still the seat's active socket
    if (seat.socketId !== socket.id) return;
    seat.connected = false;
    seat.socketId = null;
    broadcastRoom(room);

    // Keep room & seat alive for 2 minutes so switching to WhatsApp/SMS never destroys the room
    cancelDisconnectTimer(room.code, playerId);
    const key = `${room.code}:${playerId}`;
    disconnectTimers.set(
      key,
      setTimeout(() => {
        disconnectTimers.delete(key);
        const latestRoom = rooms.get(room.code);
        const latestSeat = latestRoom?.players.find((p) => p.id === playerId);
        if (latestSeat && !latestSeat.connected) {
          permanentlyRemovePlayer(room.code, playerId);
        }
      }, DISCONNECT_GRACE_MS)
    );
  });
});

// Serve built React frontend in production (single-server cloud deployment!)
const distDir = path.resolve(__dirname, '..', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.use((req, res, next) => {
    if (req.path.startsWith('/socket.io') || req.path.startsWith('/api')) {
      return next();
    }
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`89 Legends Multiplayer Server running on http://0.0.0.0:${PORT}`);
});
