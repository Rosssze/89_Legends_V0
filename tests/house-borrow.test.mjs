import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';

const TEST_PORT = 3203;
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
    if (payload === undefined) {
      sock.emit(event, (res) => resolve(res));
    } else {
      sock.emit(event, payload, (res) => resolve(res));
    }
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

async function finishRoundToShowdown(alice, bob, initialRoom, onMidHand) {
  let room = initialRoom;
  if (room.phase === 'betting') {
    const nonBankerSock = room.players[room.bankerIndex].id === 'hb-alice' ? bob : alice;
    const bankerSock = room.players[room.bankerIndex].id === 'hb-alice' ? alice : bob;
    const lockPromise = waitForRoomWhere(
      nonBankerSock,
      (r) =>
        r.phase === 'betting' &&
        r.players.find((p) => p.role === 'player')?.betLocked === true
    );
    nonBankerSock.emit('lock_bet', { amount: 100 });
    await lockPromise;

    const dealPromise = waitForRoomWhere(alice, (r) => r.phase !== 'betting');
    bankerSock.emit('deal_round');
    room = await dealPromise;
  }

  if (onMidHand && room.phase !== 'showdown') {
    await onMidHand(room);
  }

  let guard = 0;
  while (room.phase !== 'showdown' && guard < 10) {
    guard++;
    const activeSock = room.activePlayerId === 'hb-alice' ? alice : bob;
    const nextPromise = waitForRoomWhere(
      alice,
      (r) => r.phase === 'showdown' || r.activePlayerId !== room.activePlayerId
    );
    activeSock.emit('stand');
    room = await nextPromise;
  }

  assert.equal(room.phase, 'showdown');
  return room;
}

test('House borrow (借錢), repay (還錢), privacy, cap, and non-auto-deduction', async (t) => {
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

  const createRes = await emitAck(alice, 'create_room', {
    playerName: 'Alice',
    clientId: 'hb-alice',
    rotateBanker: false,
  });
  assert.equal(createRes.ok, true);

  const joinRes = await emitAck(bob, 'join_room', {
    code: createRes.code,
    playerName: 'Bob',
    clientId: 'hb-bob',
  });
  assert.equal(joinRes.ok, true);

  const startPromise = waitForRoomWhere(alice, (r) => r.phase === 'betting');
  alice.emit('start_match');
  let room = await startPromise;

  // 1. Borrowing during betting phase must be rejected
  const betBorrowRes = await emitAck(bob, 'house_borrow', { amount: 500 });
  assert.equal(betBorrowRes.ok, false);
  assert.match(betBorrowRes.error, /between rounds/i);

  // 2. Play Round 1; also verify mid-hand borrowing is rejected if we enter player_turns/banker_turn
  let checkedMidHand = false;
  room = await finishRoundToShowdown(alice, bob, room, async () => {
    checkedMidHand = true;
    const midRes = await emitAck(bob, 'house_borrow', { amount: 500 });
    assert.equal(midRes.ok, false);
    assert.match(midRes.error, /between rounds/i);
  });

  // Ensure we verified mid-hand at least once if round 1 wasn't instant natural
  let retries = 0;
  while (!checkedMidHand && retries < 5) {
    retries++;
    const nextBetPromise = waitForRoomWhere(alice, (r) => r.phase === 'betting');
    alice.emit('next_round');
    room = await nextBetPromise;
    room = await finishRoundToShowdown(alice, bob, room, async () => {
      checkedMidHand = true;
      const midRes = await emitAck(bob, 'house_borrow', { amount: 500 });
      assert.equal(midRes.ok, false);
      assert.match(midRes.error, /between rounds/i);
    });
  }
  assert.equal(checkedMidHand, true, 'Should have verified mid-hand borrow rejection');

  // 3. In showdown: invalid steps rejected
  const invalidStepRes = await emitAck(bob, 'house_borrow', { amount: 250 });
  assert.equal(invalidStepRes.ok, false);

  const bobBefore = room.players.find((p) => p.id === 'hb-bob');
  const startCash = bobBefore.score;

  // 4. Borrow $1,000 then $2,500 => total debt $3,500
  const bobStatePromise1 = waitForRoomWhere(
    bob,
    (r) => r.players.find((p) => p.id === 'hb-bob')?.debt === 1000
  );
  const aliceStatePromise1 = waitForRoomWhere(
    alice,
    (r) => r.players.find((p) => p.id === 'hb-bob')?.hasDebt === true
  );
  const borrow1 = await emitAck(bob, 'house_borrow', { amount: 1000 });
  assert.equal(borrow1.ok, true);
  assert.equal(borrow1.cash, startCash + 1000);
  assert.equal(borrow1.debt, 1000);

  const bobView1 = await bobStatePromise1;
  const aliceView1 = await aliceStatePromise1;

  // Privacy check: Bob sees his exact debt; Alice only sees hasDebt: true and debt: 0
  assert.equal(bobView1.players.find((p) => p.id === 'hb-bob').debt, 1000);
  assert.equal(bobView1.players.find((p) => p.id === 'hb-bob').hasDebt, true);
  assert.equal(aliceView1.players.find((p) => p.id === 'hb-bob').debt, 0);
  assert.equal(aliceView1.players.find((p) => p.id === 'hb-bob').hasDebt, true);

  const borrow2 = await emitAck(bob, 'house_borrow', { amount: 2500 });
  assert.equal(borrow2.ok, true);
  assert.equal(borrow2.debt, 3500);

  // 5. Debt cap enforcement ($5,000 max)
  const overCap = await emitAck(bob, 'house_borrow', { amount: 2000 });
  assert.equal(overCap.ok, false);

  const toCap = await emitAck(bob, 'house_borrow', { amount: 1500 });
  assert.equal(toCap.ok, true);
  assert.equal(toCap.debt, 5000);

  const pastCap = await emitAck(bob, 'house_borrow', { amount: 500 });
  assert.equal(pastCap.ok, false);
  assert.match(pastCap.error, /cap/i);

  // 6. Bankrupt restart rejected while cash >= $5
  const notBankruptRes = await emitAck(bob, 'bankrupt_restart');
  assert.equal(notBankruptRes.ok, false);

  // 7. Repay $500 step (and verify non-$500 step rejected)
  const badRepay = await emitAck(bob, 'house_repay', { amount: 250 });
  assert.equal(badRepay.ok, false);

  const repay1 = await emitAck(bob, 'house_repay', { amount: 500 });
  assert.equal(repay1.ok, true);
  assert.equal(repay1.repaid, 500);
  assert.equal(repay1.debt, 4500);

  // 8. Play another round and verify winnings are NOT auto-deducted from debt
  const nextBetPromise = waitForRoomWhere(alice, (r) => r.phase === 'betting');
  alice.emit('next_round');
  room = await nextBetPromise;
  await finishRoundToShowdown(alice, bob, room);

  // Wait for Bob's showdown snapshot
  const bobAfterRound = await new Promise((resolve) => {
    const onState = (r) => {
      if (r.phase === 'showdown') {
        bob.off('room_state', onState);
        resolve(r);
      }
    };
    // Request a harmless repay check or inspect latest state after next_round completes
    // Better: borrow/repay response returns exact debt, let's check via repay all!
    bob.on('room_state', onState);
    setTimeout(() => {
      bob.off('room_state', onState);
      resolve(null);
    }, 300);
  });
  if (bobAfterRound) {
    assert.equal(bobAfterRound.players.find((p) => p.id === 'hb-bob').debt, 4500);
  }

  // 9. Repay All settles up to min(cash, debt) — debt before repay must still be 4500
  const repayAll = await emitAck(bob, 'house_repay', { all: true });
  assert.equal(repayAll.ok, true);
  assert.equal(repayAll.repaid + repayAll.debt, 4500, 'Debt must not have been auto-deducted during round');
});
