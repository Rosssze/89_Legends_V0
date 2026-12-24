import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';

const TEST_PORT = 3201;
const SERVER_URL = `http://127.0.0.1:${TEST_PORT}`;

function waitForHealth(timeoutMs = 8000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = async () => {
      try {
        const res = await fetch(`${SERVER_URL}/api/health`);
        if (res.ok) {
          resolve();
          return;
        }
      } catch {
        // retry
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error('Server health check timed out'));
        return;
      }
      setTimeout(tick, 120);
    };
    void tick();
  });
}

function connectClient() {
  return new Promise((resolve, reject) => {
    const sock = io(SERVER_URL, {
      transports: ['websocket'],
      reconnection: false,
    });
    sock.once('connect', () => resolve(sock));
    sock.once('connect_error', reject);
  });
}

function emitAck(sock, event, payload) {
  return new Promise((resolve) => {
    sock.emit(event, payload, (res) => resolve(res));
  });
}

function waitForRoomWhere(sock, predicate, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      sock.off('room_state', onRoom);
      reject(new Error('Timed out waiting for room_state predicate'));
    }, timeoutMs);
    const onRoom = (room) => {
      if (predicate(room)) {
        clearTimeout(timer);
        sock.off('room_state', onRoom);
        resolve(room);
      }
    };
    sock.on('room_state', onRoom);
  });
}

test('Banker rotation rotates after configured rounds and can be updated live', async (t) => {
  const serverProc = spawn('node', ['server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(TEST_PORT) },
    stdio: 'pipe',
  });

  t.after(() => {
    serverProc.kill('SIGTERM');
  });

  await waitForHealth();

  const alice = await connectClient();
  const bob = await connectClient();
  t.after(() => {
    alice.disconnect();
    bob.disconnect();
  });

  const created = await emitAck(alice, 'create_room', {
    playerName: 'Alice',
    clientId: 'rot-alice',
    rotateBanker: true,
    bankerRoundsPerPlayer: 2,
  });
  assert.equal(created.ok, true);
  assert.equal(created.room.rotateBanker, true);
  assert.equal(created.room.bankerRoundsPerPlayer, 2);
  assert.equal(created.room.bankerRoundCount, 1);

  const joined = await emitAck(bob, 'join_room', {
    code: created.code,
    playerName: 'Bob',
    clientId: 'rot-bob',
  });
  assert.equal(joined.ok, true);

  // Start match -> Round 1 (Alice is Banker, 1/2)
  const r1Bet = waitForRoomWhere(alice, (r) => r.phase === 'betting' && r.roundNumber === 1);
  alice.emit('start_match');
  const roomR1 = await r1Bet;
  assert.equal(roomR1.players[roomR1.bankerIndex].id, 'rot-alice');
  assert.equal(roomR1.bankerRoundCount, 1);

  // Play Round 1 to showdown
  const r1Showdown = waitForRoomWhere(alice, (r) => r.phase === 'showdown' && r.roundNumber === 1);
  bob.emit('lock_bet', { amount: 25 });
  await waitForRoomWhere(alice, (r) => r.phase === 'betting' && r.players.every((p) => p.role === 'banker' || p.betLocked));
  alice.emit('deal_round');

  // Stand whenever it's Bob's or Alice's turn until showdown
  const onTurnR1 = (r) => {
    if (r.roundNumber !== 1) return;
    if (r.phase === 'player_turns' && r.activePlayerId === 'rot-bob') {
      bob.emit('stand');
    } else if (r.phase === 'banker_turn' && r.activePlayerId === 'rot-alice') {
      alice.emit('stand');
    }
  };
  alice.on('room_state', onTurnR1);
  await r1Showdown;
  alice.off('room_state', onTurnR1);

  // Next Round -> Round 2 (Alice is STILL Banker, 2/2)
  const r2Bet = waitForRoomWhere(alice, (r) => r.phase === 'betting' && r.roundNumber === 2);
  alice.emit('next_round');
  const roomR2 = await r2Bet;
  assert.equal(roomR2.players[roomR2.bankerIndex].id, 'rot-alice');
  assert.equal(roomR2.bankerRoundCount, 2);

  // Play Round 2 to showdown
  const r2Showdown = waitForRoomWhere(alice, (r) => r.phase === 'showdown' && r.roundNumber === 2);
  bob.emit('lock_bet', { amount: 25 });
  await waitForRoomWhere(alice, (r) => r.phase === 'betting' && r.players.every((p) => p.role === 'banker' || p.betLocked));
  alice.emit('deal_round');

  const onTurnR2 = (r) => {
    if (r.roundNumber !== 2) return;
    if (r.phase === 'player_turns' && r.activePlayerId === 'rot-bob') {
      bob.emit('stand');
    } else if (r.phase === 'banker_turn' && r.activePlayerId === 'rot-alice') {
      alice.emit('stand');
    }
  };
  alice.on('room_state', onTurnR2);
  await r2Showdown;
  alice.off('room_state', onTurnR2);

  // Next Round -> Round 3: Banker rotates to Bob (1/2)!
  const r3Bet = waitForRoomWhere(bob, (r) => r.phase === 'betting' && r.roundNumber === 3);
  alice.emit('next_round');
  const roomR3 = await r3Bet;
  assert.equal(roomR3.players[roomR3.bankerIndex].id, 'rot-bob');
  assert.equal(roomR3.bankerRoundCount, 1);

  // Live update during play: Host changes roundsPerPlayer to 3
  const liveUpdated = waitForRoomWhere(bob, (r) => r.bankerRoundsPerPlayer === 3);
  alice.emit('set_banker_rotation', { enabled: true, roundsPerPlayer: 3 });
  const updatedRoom = await liveUpdated;
  assert.equal(updatedRoom.rotateBanker, true);
  assert.equal(updatedRoom.bankerRoundsPerPlayer, 3);
});
