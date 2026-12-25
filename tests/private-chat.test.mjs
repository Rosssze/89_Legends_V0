import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';
import {
  PRIVATE_CHAT_QUICK_PHRASES,
  containsCardInfo,
  validatePrivateChatMessage,
} from '../server/privateChat.mjs';

const TEST_PORT = 3204;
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

function waitForPrivateChat(sock, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      sock.off('chat:private:receive', onMsg);
      reject(new Error('Timed out waiting for chat:private:receive'));
    }, timeoutMs);
    const onMsg = (payload) => {
      clearTimeout(timer);
      sock.off('chat:private:receive', onMsg);
      resolve(payload);
    };
    sock.on('chat:private:receive', onMsg);
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test('Anti-collusion validator blocks card patterns and enforces quick phrases during a hand', () => {
  for (const cardPattern of [
    '7♥',
    'K spade',
    'A♠',
    '10 diamond',
    'King of Hearts',
    'spade Q',
    '我有9♣',
    '紅心8',
    '黑桃K',
  ]) {
    assert.equal(containsCardInfo(cardPattern), true, `Expected card pattern blocked: ${cardPattern}`);
    const duringHand = validatePrivateChatMessage(cardPattern, 'player_turns');
    assert.equal(duringHand.ok, false);
    assert.equal(duringHand.code, 'CARD_INFO_BLOCKED');
  }

  for (const benign of ['Nice hand!', 'Good luck!', '加油呀', ...PRIVATE_CHAT_QUICK_PHRASES]) {
    assert.equal(containsCardInfo(benign), false, `Did not expect false positive: ${benign}`);
  }

  // Quick phrases allowed during a hand; free text blocked during a hand
  for (const phrase of PRIVATE_CHAT_QUICK_PHRASES) {
    assert.equal(validatePrivateChatMessage(phrase, 'player_turns').ok, true);
    assert.equal(validatePrivateChatMessage(phrase, 'dealing').ok, true);
    assert.equal(validatePrivateChatMessage(phrase, 'banker_turn').ok, true);
  }
  const freeDuringHand = validatePrivateChatMessage('hello friend', 'player_turns');
  assert.equal(freeDuringHand.ok, false);
  assert.equal(freeDuringHand.code, 'QUICK_PHRASE_ONLY');

  // Free text allowed between rounds
  assert.equal(validatePrivateChatMessage('hello friend', 'betting').ok, true);
  assert.equal(validatePrivateChatMessage('hello friend', 'showdown').ok, true);

  // Max 100 characters
  assert.equal(validatePrivateChatMessage('a'.repeat(100), 'betting').ok, true);
  const tooLong = validatePrivateChatMessage('a'.repeat(101), 'betting');
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.code, 'TOO_LONG');
});

test('Private chat (私聊): banker never sees messages, anti-collusion, rate limit, rotation, and room isolation', async (t) => {
  const serverProc = spawn('node', ['server/index.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(TEST_PORT) },
    stdio: 'pipe',
  });

  t.after(() => {
    serverProc.kill('SIGTERM');
  });

  await waitForHealth();

  const alice = await connectClient(); // Starts as Host & Banker
  const bob = await connectClient();   // Player 1
  const carol = await connectClient(); // Player 2
  const dave = await connectClient();  // Player 3
  const eve = await connectClient();   // Different room

  t.after(() => {
    alice.disconnect();
    bob.disconnect();
    carol.disconnect();
    dave.disconnect();
    eve.disconnect();
  });

  // Track every private message ever seen by each socket & any room_state leak
  const receivedBy = { alice: [], bob: [], carol: [], dave: [] };
  const roomStateSnapshots = [];
  alice.on('chat:private:receive', (m) => receivedBy.alice.push(m));
  bob.on('chat:private:receive', (m) => receivedBy.bob.push(m));
  carol.on('chat:private:receive', (m) => receivedBy.carol.push(m));
  dave.on('chat:private:receive', (m) => receivedBy.dave.push(m));
  alice.on('room_state', (r) => roomStateSnapshots.push(JSON.stringify(r)));

  const createRes = await emitAck(alice, 'create_room', {
    playerName: 'Alice',
    clientId: 'pc-alice',
    rotateBanker: true,
    bankerRoundsPerPlayer: 1,
  });
  assert.equal(createRes.ok, true);
  const roomCode = createRes.code;

  assert.equal(
    (await emitAck(bob, 'join_room', { code: roomCode, playerName: 'Bob', clientId: 'pc-bob' })).ok,
    true
  );
  assert.equal(
    (await emitAck(carol, 'join_room', { code: roomCode, playerName: 'Carol', clientId: 'pc-carol' })).ok,
    true
  );
  assert.equal(
    (await emitAck(dave, 'join_room', { code: roomCode, playerName: 'Dave', clientId: 'pc-dave' })).ok,
    true
  );

  // Eve creates a separate room
  const eveRoom = await emitAck(eve, 'create_room', {
    playerName: 'Eve',
    clientId: 'pc-eve',
  });
  assert.equal(eveRoom.ok, true);

  const startPromise = waitForRoomWhere(alice, (r) => r.phase === 'betting');
  alice.emit('start_match');
  let room = await startPromise;

  // 1. Current banker (Alice) cannot send or receive private messages
  const bankerSend = await emitAck(alice, 'chat:private:send', {
    toPlayerId: 'pc-bob',
    message: 'Hey Bob',
  });
  assert.equal(bankerSend.ok, false);
  assert.equal(bankerSend.code, 'BANKER_FORBIDDEN');

  const sendToBanker = await emitAck(bob, 'chat:private:send', {
    toPlayerId: 'pc-alice',
    message: 'Hey Banker',
  });
  assert.equal(sendToBanker.ok, false);
  assert.equal(sendToBanker.code, 'BANKER_FORBIDDEN');

  // 2. Cross-room target is rejected
  const crossRoom = await emitAck(bob, 'chat:private:send', {
    toPlayerId: 'pc-eve',
    message: 'Cross room hi',
  });
  assert.equal(crossRoom.ok, false);
  assert.equal(crossRoom.code, 'NOT_IN_ROOM');

  // 3. Bob sends private free-text message to Carol between rounds (betting)
  const secretMsg = 'SECRET_MSG_BOB_TO_CAROL_89';
  const carolRecvPromise = waitForPrivateChat(carol);
  const bobSend1 = await emitAck(bob, 'chat:private:send', {
    toPlayerId: 'pc-carol',
    message: secretMsg,
  });
  assert.equal(bobSend1.ok, true);
  const carolMsg1 = await carolRecvPromise;
  assert.equal(carolMsg1.fromPlayerId, 'pc-bob');
  assert.equal(carolMsg1.message, secretMsg);
  assert.equal(typeof carolMsg1.timestamp, 'number');

  // 4. Rate limit: immediate second message within 1s must be rejected
  const rateLimitedRes = await emitAck(bob, 'chat:private:send', {
    toPlayerId: 'pc-carol',
    message: 'Too fast!',
  });
  assert.equal(rateLimitedRes.ok, false);
  assert.equal(rateLimitedRes.code, 'RATE_LIMITED');

  // Wait > 1s for rate limit window to pass
  await sleep(1050);

  // 5. Verify banker (Alice) and 3rd player (Dave) NEVER received the message or saw it in room_state
  assert.equal(receivedBy.alice.length, 0, 'Banker must receive 0 private messages');
  assert.equal(receivedBy.dave.length, 0, 'Other players must receive 0 private messages');
  assert.equal(
    roomStateSnapshots.some((snap) => snap.includes(secretMsg) || snap.includes('privateChats')),
    false,
    'Private messages must never appear in room_state'
  );

  // 6. Deal a hand and verify anti-collusion during active hand
  const allLockedPromise = waitForRoomWhere(
    alice,
    (r) => r.players.filter((p) => p.role === 'player').every((p) => p.betLocked)
  );
  bob.emit('lock_bet', { amount: 50 });
  carol.emit('lock_bet', { amount: 50 });
  dave.emit('lock_bet', { amount: 50 });
  await allLockedPromise;

  const dealPromise = waitForRoomWhere(
    alice,
    (r) => r.phase === 'player_turns' || r.phase === 'banker_turn' || r.phase === 'showdown'
  );
  alice.emit('deal_round');
  room = await dealPromise;

  if (room.phase !== 'showdown') {
    // Card info blocked during hand
    const cardLeak1 = await emitAck(bob, 'chat:private:send', {
      toPlayerId: 'pc-carol',
      message: '7♥',
    });
    assert.equal(cardLeak1.ok, false);
    assert.equal(cardLeak1.code, 'CARD_INFO_BLOCKED');

    const cardLeak2 = await emitAck(bob, 'chat:private:send', {
      toPlayerId: 'pc-carol',
      message: 'K spade',
    });
    assert.equal(cardLeak2.ok, false);
    assert.equal(cardLeak2.code, 'CARD_INFO_BLOCKED');

    // Free text blocked during hand
    const freeHandRes = await emitAck(bob, 'chat:private:send', {
      toPlayerId: 'pc-carol',
      message: 'just stand now',
    });
    assert.equal(freeHandRes.ok, false);
    assert.equal(freeHandRes.code, 'QUICK_PHRASE_ONLY');

    // Quick phrase succeeds during hand
    const quickRecvPromise = waitForPrivateChat(carol);
    const quickRes = await emitAck(bob, 'chat:private:send', {
      toPlayerId: 'pc-carol',
      message: '好牌！',
    });
    assert.equal(quickRes.ok, true);
    const quickDelivered = await quickRecvPromise;
    assert.equal(quickDelivered.fromPlayerId, 'pc-bob');
    assert.equal(quickDelivered.message, '好牌！');
  }

  // Finish round 1 to trigger banker rotation (rotateBanker=true, roundsPerPlayer=1)
  const socksById = {
    'pc-alice': alice,
    'pc-bob': bob,
    'pc-carol': carol,
    'pc-dave': dave,
  };
  let guard = 0;
  while (room.phase !== 'showdown' && guard < 15) {
    guard++;
    const activeSock = socksById[room.activePlayerId];
    const nextP = waitForRoomWhere(
      alice,
      (r) => r.phase === 'showdown' || r.activePlayerId !== room.activePlayerId
    );
    activeSock.emit('stand');
    room = await nextP;
  }
  assert.equal(room.phase, 'showdown');

  // Advance to Round 2 -> Banker rotates from Alice to Bob!
  const nextRoundP = waitForRoomWhere(
    alice,
    (r) => r.phase === 'betting' && r.roundNumber === 2
  );
  alice.emit('next_round');
  room = await nextRoundP;

  const newBanker = room.players[room.bankerIndex];
  assert.equal(newBanker.id, 'pc-bob', 'Bob should now be the rotated banker');

  // Wait > 1s to ensure no rate limit interference
  await sleep(1050);

  // 7. After rotation: Bob (now banker) CANNOT chat; Alice (now player) CAN chat with Carol!
  const newBankerSend = await emitAck(bob, 'chat:private:send', {
    toPlayerId: 'pc-carol',
    message: 'I am banker now',
  });
  assert.equal(newBankerSend.ok, false);
  assert.equal(newBankerSend.code, 'BANKER_FORBIDDEN');

  const bobCountBefore = receivedBy.bob.length;
  const carolAfterRotPromise = waitForPrivateChat(carol);
  const aliceAsPlayerSend = await emitAck(alice, 'chat:private:send', {
    toPlayerId: 'pc-carol',
    message: 'Now I can chat with you!',
  });
  assert.equal(aliceAsPlayerSend.ok, true);
  const deliveredAfterRot = await carolAfterRotPromise;
  assert.equal(deliveredAfterRot.fromPlayerId, 'pc-alice');
  assert.equal(deliveredAfterRot.message, 'Now I can chat with you!');

  // New banker (Bob) and Dave still did not receive Alice's private message
  await sleep(150);
  assert.equal(receivedBy.bob.length, bobCountBefore, 'New banker Bob must not receive private messages');
  assert.equal(receivedBy.alice.length, 0, 'Alice never received private messages while she was banker');
  assert.equal(receivedBy.dave.length, 0, 'Dave never received private messages between others');
});
