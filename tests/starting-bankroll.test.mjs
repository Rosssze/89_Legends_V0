import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';
import {
  DEFAULT_STARTING_BANKROLL,
  MAX_STARTING_BANKROLL,
  MIN_STARTING_BANKROLL,
  clampStartingBankroll,
} from '../server/gameEngine.mjs';

function emitAck(socket, event, payload) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${event}`)), 5000);
    socket.emit(event, payload, (res) => {
      clearTimeout(timer);
      resolve(res);
    });
  });
}

function waitForRoom(socket, predicate, label = 'room_state') {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('room_state', onRoom);
      reject(new Error(`Timeout waiting for ${label}`));
    }, 5000);
    const onRoom = (room) => {
      if (predicate(room)) {
        clearTimeout(timer);
        socket.off('room_state', onRoom);
        resolve(room);
      }
    };
    socket.on('room_state', onRoom);
  });
}

test('clampStartingBankroll enforces $100–$50,000 in $100 steps with $2,000 default', () => {
  assert.equal(clampStartingBankroll(undefined), DEFAULT_STARTING_BANKROLL);
  assert.equal(clampStartingBankroll(NaN), DEFAULT_STARTING_BANKROLL);
  assert.equal(clampStartingBankroll(50), MIN_STARTING_BANKROLL);
  assert.equal(clampStartingBankroll(100), 100);
  assert.equal(clampStartingBankroll(540), 500);
  assert.equal(clampStartingBankroll(560), 600);
  assert.equal(clampStartingBankroll(5000), 5000);
  assert.equal(clampStartingBankroll(99999), MAX_STARTING_BANKROLL);
});

test('Online room starting bankroll applies equally to host, joining player, bots, and restart', async () => {
  const port = 3457;
  const serverProc = spawn('node', ['server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Server failed to start')), 5000);
    serverProc.stdout.on('data', (chunk) => {
      if (String(chunk).includes('running on')) {
        clearTimeout(timeout);
        resolve();
      }
    });
    serverProc.stderr.on('data', (chunk) => {
      if (String(chunk).includes('EADDRINUSE')) {
        clearTimeout(timeout);
        reject(new Error(String(chunk)));
      }
    });
  });

  const url = `http://127.0.0.1:${port}`;
  const host = io(url, { transports: ['websocket'] });
  const guest = io(url, { transports: ['websocket'] });

  try {
    await Promise.all([
      new Promise((r) => host.on('connect', r)),
      new Promise((r) => guest.on('connect', r)),
    ]);

    // Host creates room with $5,000 starting bankroll
    const created = await emitAck(host, 'create_room', {
      playerName: 'HostAlice',
      clientId: 'host-bankroll-1',
      startingBankroll: 5000,
    });
    assert.equal(created.ok, true);
    assert.equal(created.room.startingBankroll, 5000);
    assert.equal(created.room.players[0].score, 5000);

    // Guest joins room — sees startingBankroll = $5,000 in lobby and starts with $5,000
    const joined = await emitAck(guest, 'join_room', {
      code: created.code,
      playerName: 'GuestBob',
      clientId: 'guest-bankroll-2',
    });
    assert.equal(joined.ok, true);
    assert.equal(joined.room.startingBankroll, 5000);
    assert.equal(joined.room.players.length, 2);
    assert.equal(joined.room.players[0].score, 5000);
    assert.equal(joined.room.players[1].score, 5000);

    // Host adds an AI bot — bot also receives $5,000
    const botAddedP = waitForRoom(host, (r) => r.players.length === 3, 'bot added');
    host.emit('add_bot');
    const lobbyWithBot = await botAddedP;
    assert.equal(lobbyWithBot.startingBankroll, 5000);
    for (const p of lobbyWithBot.players) {
      assert.equal(p.score, 5000, `Expected ${p.name} to start with $5,000`);
    }

    // Start match -> betting phase still preserves $5,000 for everyone
    const bettingP = waitForRoom(guest, (r) => r.phase === 'betting', 'betting phase');
    host.emit('start_match');
    const bettingRoom = await bettingP;
    assert.equal(bettingRoom.startingBankroll, 5000);
    for (const p of bettingRoom.players) {
      assert.equal(p.score, 5000);
    }

    // Restart game -> everyone resets to room's $5,000 startingBankroll (not hardcoded $2,000)
    const restartedP = waitForRoom(
      host,
      (r) => r.phase === 'betting' && r.roundNumber === 1,
      'restarted room'
    );
    host.emit('restart_game');
    const restarted = await restartedP;
    assert.equal(restarted.startingBankroll, 5000);
    for (const p of restarted.players) {
      assert.equal(p.score, 5000);
    }
  } finally {
    host.disconnect();
    guest.disconnect();
    serverProc.kill('SIGTERM');
  }
});
