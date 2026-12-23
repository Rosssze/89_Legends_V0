import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';

const TEST_PORT = 3199;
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
        // retry until ready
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

function waitForEvent(sock, eventName, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      sock.off(eventName, onEvent);
      reject(new Error(`Timed out waiting for ${eventName}`));
    }, timeoutMs);
    const onEvent = (data) => {
      clearTimeout(timer);
      resolve(data);
    };
    sock.once(eventName, onEvent);
  });
}

test('Interactive 3D Throw & React multiplayer validation, sync, and 5s cooldown', async (t) => {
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

  const aliceId = 'test-alice';
  const bobId = 'test-bob';

  // 1. Create room + join second player
  const created = await emitAck(alice, 'create_room', {
    playerName: 'Alice',
    clientId: aliceId,
  });
  assert.equal(created.ok, true);
  const code = created.code;

  const joined = await emitAck(bob, 'join_room', {
    code,
    playerName: 'Bob',
    clientId: bobId,
  });
  assert.equal(joined.ok, true);

  // 2. Throwing in lobby is rejected
  const lobbyThrow = await emitAck(alice, 'throw_reaction', {
    kind: 'banana',
    targetId: bobId,
  });
  assert.equal(lobbyThrow.ok, false);

  // 3. Start match -> enters betting phase
  const bettingPromise = waitForEvent(bob, 'room_state');
  alice.emit('start_match');
  const roomState = await bettingPromise;
  assert.equal(roomState.phase, 'betting');

  // 4. Invalid item / self-target / missing target rejected
  const badKind = await emitAck(alice, 'throw_reaction', {
    kind: 'tomato',
    targetId: bobId,
  });
  assert.equal(badKind.ok, false);

  const selfThrow = await emitAck(alice, 'throw_reaction', {
    kind: 'banana',
    targetId: aliceId,
  });
  assert.equal(selfThrow.ok, false);

  const missingTarget = await emitAck(alice, 'throw_reaction', {
    kind: 'banana',
    targetId: 'ghost-player',
  });
  assert.equal(missingTarget.ok, false);

  // 5. Alice throws Banana (1.8s) at Bob -> both players receive identical synchronized event
  const aliceRx1 = waitForEvent(alice, 'reaction_event');
  const bobRx1 = waitForEvent(bob, 'reaction_event');
  const bananaRes = await emitAck(alice, 'throw_reaction', {
    kind: 'banana',
    targetId: bobId,
  });
  assert.equal(bananaRes.ok, true);
  assert.equal(bananaRes.cooldownMs, 5000);

  const [evA1, evB1] = await Promise.all([aliceRx1, bobRx1]);
  assert.equal(evA1.id, evB1.id);
  assert.equal(evA1.kind, 'banana');
  assert.equal(evA1.fromId, aliceId);
  assert.equal(evA1.targetId, bobId);
  assert.equal(evA1.durationMs, 2500);

  // 6. Anti-spam: immediate second throw by Alice is blocked by 5-second cooldown
  const spamRes = await emitAck(alice, 'throw_reaction', {
    kind: 'cake',
    targetId: bobId,
  });
  assert.equal(spamRes.ok, false);
  assert.ok(spamRes.cooldownMs > 3000 && spamRes.cooldownMs <= 5000);

  // 7. Bob can independently throw Cake (3.0s) back at Alice while Alice is cooling down
  const aliceRx2 = waitForEvent(alice, 'reaction_event');
  const bobRx2 = waitForEvent(bob, 'reaction_event');
  const cakeRes = await emitAck(bob, 'throw_reaction', {
    kind: 'cake',
    targetId: aliceId,
  });
  assert.equal(cakeRes.ok, true);
  const [evA2, evB2] = await Promise.all([aliceRx2, bobRx2]);
  assert.equal(evA2.id, evB2.id);
  assert.equal(evA2.kind, 'cake');
  assert.equal(evA2.fromId, bobId);
  assert.equal(evA2.targetId, aliceId);
  assert.equal(evA2.durationMs, 3000);

  // 8. After 5s cooldown expires, Alice throws Poo (3.5s) at Bob successfully
  await new Promise((r) => setTimeout(r, 5100));
  const aliceRx3 = waitForEvent(alice, 'reaction_event');
  const bobRx3 = waitForEvent(bob, 'reaction_event');
  const poopRes = await emitAck(alice, 'throw_reaction', {
    kind: 'poop',
    targetId: bobId,
  });
  assert.equal(poopRes.ok, true);
  const [evA3, evB3] = await Promise.all([aliceRx3, bobRx3]);
  assert.equal(evA3.id, evB3.id);
  assert.equal(evA3.kind, 'poop');
  assert.equal(evA3.fromId, aliceId);
  assert.equal(evA3.targetId, bobId);
  assert.equal(evA3.durationMs, 3500);
});
