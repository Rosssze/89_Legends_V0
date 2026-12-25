import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';

const TEST_PORT = 3202;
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

test('Borrow and repay loans lifecycle in multiplayer', async (t) => {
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
    clientId: 'loan-alice',
    rotateBanker: false,
  });
  assert.equal(createRes.ok, true);
  const roomCode = createRes.code;

  const joinRes = await emitAck(bob, 'join_room', {
    code: roomCode,
    playerName: 'Bob',
    clientId: 'loan-bob',
  });
  assert.equal(joinRes.ok, true);

  const startPromise = waitForRoomWhere(alice, (r) => r.phase === 'betting');
  alice.emit('start_match');
  let room = await startPromise;

  // 1. Borrowing while score >= 0 must be rejected
  const rejectBorrowRes = await emitAck(bob, 'borrow_money', {
    lenderId: 'loan-alice',
    amount: 100,
  });
  assert.equal(rejectBorrowRes.ok, false);
  assert.match(rejectBorrowRes.error, /negative/i);

  // 2. Play rounds with $500 bet until one player drops below $0
  let debtorSock = null;
  let lenderSock = null;
  let debtorId = null;
  let lenderId = null;

  for (let round = 0; round < 80; round++) {
    const negPlayer = room.players.find((p) => p.score < 0);
    if (negPlayer) {
      debtorId = negPlayer.id;
      lenderId = room.players.find((p) => p.id !== debtorId).id;
      debtorSock = debtorId === 'loan-alice' ? alice : bob;
      lenderSock = lenderId === 'loan-alice' ? alice : bob;
      break;
    }

    const bankerPlayer = room.players[room.bankerIndex];
    const nonBankerSock = bankerPlayer.id === 'loan-alice' ? bob : alice;
    const bankerSock = bankerPlayer.id === 'loan-alice' ? alice : bob;

    const lockPromise = waitForRoomWhere(
      nonBankerSock,
      (r) =>
        r.phase === 'betting' &&
        r.players.find((p) => p.role === 'player')?.betLocked === true
    );
    nonBankerSock.emit('lock_bet', { amount: 500 });
    await lockPromise;

    const dealPromise = waitForRoomWhere(
      alice,
      (r) => r.phase !== 'betting'
    );
    bankerSock.emit('deal_round');
    room = await dealPromise;

    while (room.phase !== 'showdown') {
      const activeSock = room.activePlayerId === 'loan-alice' ? alice : bob;
      const nextStatePromise = waitForRoomWhere(
        alice,
        (r) => r.phase === 'showdown' || r.activePlayerId !== room.activePlayerId
      );
      activeSock.emit('stand');
      room = await nextStatePromise;
    }

    const negAfterShowdown = room.players.find((p) => p.score < 0);
    if (negAfterShowdown) {
      debtorId = negAfterShowdown.id;
      lenderId = room.players.find((p) => p.id !== debtorId).id;
      debtorSock = debtorId === 'loan-alice' ? alice : bob;
      lenderSock = lenderId === 'loan-alice' ? alice : bob;
      break;
    }

    const nextRoundPromise = waitForRoomWhere(alice, (r) => r.phase === 'betting');
    alice.emit('next_round');
    room = await nextRoundPromise;
  }

  assert.ok(debtorSock && lenderSock, 'Expected one player to go negative within 80 rounds');

  const debtorBefore = room.players.find((p) => p.id === debtorId).score;
  const lenderBefore = room.players.find((p) => p.id === lenderId).score;
  assert.ok(debtorBefore < 0);

  // 3. Request $250 from lender -> creates pending request requiring lender consent
  const borrowAmount = 250;
  const reqPromise = waitForRoomWhere(
    lenderSock,
    (r) => Array.isArray(r.loanRequests) && r.loanRequests.length === 1
  );
  const borrowRes = await emitAck(debtorSock, 'borrow_money', {
    lenderId,
    amount: borrowAmount,
  });
  assert.equal(borrowRes.ok, true);
  assert.equal(borrowRes.pending, true);
  room = await reqPromise;
  assert.equal(room.loans.length, 0);
  assert.equal(room.players.find((p) => p.id === debtorId).score, debtorBefore);

  const reqId = room.loanRequests[0].id;

  // Non-lender (borrower) cannot approve own loan request
  const selfApprove = await emitAck(debtorSock, 'respond_loan_request', {
    requestId: reqId,
    approve: true,
  });
  assert.equal(selfApprove.ok, false);

  // Lender declines first request -> no loan created
  const declinePromise = waitForRoomWhere(
    debtorSock,
    (r) => Array.isArray(r.loanRequests) && r.loanRequests.length === 0
  );
  const declineRes = await emitAck(lenderSock, 'respond_loan_request', {
    requestId: reqId,
    approve: false,
  });
  assert.equal(declineRes.ok, true);
  assert.equal(declineRes.approved, false);
  room = await declinePromise;
  assert.equal(room.loans.length, 0);

  // Request again and lender approves
  const req2Promise = waitForRoomWhere(
    lenderSock,
    (r) => Array.isArray(r.loanRequests) && r.loanRequests.length === 1
  );
  const borrowRes2 = await emitAck(debtorSock, 'borrow_money', {
    lenderId,
    amount: borrowAmount,
  });
  assert.equal(borrowRes2.ok, true);
  room = await req2Promise;

  const approvePromise = waitForRoomWhere(
    alice,
    (r) => Array.isArray(r.loans) && r.loans.length === 1 && r.loanRequests.length === 0
  );
  const approveRes = await emitAck(lenderSock, 'respond_loan_request', {
    requestId: room.loanRequests[0].id,
    approve: true,
  });
  assert.equal(approveRes.ok, true);
  assert.equal(approveRes.approved, true);
  room = await approvePromise;

  const debtorAfterBorrow = room.players.find((p) => p.id === debtorId).score;
  const lenderAfterBorrow = room.players.find((p) => p.id === lenderId).score;
  assert.equal(debtorAfterBorrow, debtorBefore + borrowAmount);
  assert.equal(lenderAfterBorrow, lenderBefore - borrowAmount);
  assert.equal(room.loans[0].borrowerId, debtorId);
  assert.equal(room.loans[0].lenderId, lenderId);
  assert.equal(room.loans[0].remaining, borrowAmount);

  const loanId = room.loans[0].id;

  // 4. If debtor still doesn't have enough cash for full repayment, verify repay_loan rejects
  if (debtorAfterBorrow < borrowAmount) {
    const failRepayRes = await emitAck(debtorSock, 'repay_loan', {
      loanId,
      amount: borrowAmount,
    });
    assert.equal(failRepayRes.ok, false);
    assert.match(failRepayRes.error, /not enough cash/i);

    // Top up to get enough cash to repay
    const topUpPromise = waitForRoomWhere(
      debtorSock,
      (r) => r.players.find((p) => p.id === debtorId).score >= borrowAmount
    );
    debtorSock.emit('top_up');
    room = await topUpPromise;
  }

  const debtorBeforeRepay = room.players.find((p) => p.id === debtorId).score;
  const lenderBeforeRepay = room.players.find((p) => p.id === lenderId).score;

  // 5. Repay full loan
  const repayStatePromise = waitForRoomWhere(
    alice,
    (r) => Array.isArray(r.loans) && r.loans.length === 0
  );
  const repayRes = await emitAck(debtorSock, 'repay_loan', {
    loanId,
    amount: borrowAmount,
  });
  assert.equal(repayRes.ok, true);
  room = await repayStatePromise;

  assert.equal(
    room.players.find((p) => p.id === debtorId).score,
    debtorBeforeRepay - borrowAmount
  );
  assert.equal(
    room.players.find((p) => p.id === lenderId).score,
    lenderBeforeRepay + borrowAmount
  );
  assert.equal(room.loans.length, 0);
});
