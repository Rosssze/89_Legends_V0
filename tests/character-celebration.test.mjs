import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rolldown } from 'rolldown';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const configEntry = path.resolve(
  __dirname,
  '../src/components/victory/characterCelebrationConfig.ts'
);

async function loadCharacterConfig() {
  const bundle = await rolldown({ input: configEntry });
  const { output } = await bundle.generate({ format: 'esm' });
  await bundle.close();
  const code = output[0].code;
  const dataUrl = `data:text/javascript;base64,${Buffer.from(code, 'utf8').toString('base64')}`;
  return import(dataUrl);
}

const card = (rank, suit) => ({
  id: `${rank}-${suit}-${Math.random().toString(36).slice(2, 6)}`,
  rank,
  suit,
  faceUp: true,
});

const makePlayer = (overrides) => ({
  id: 'p1',
  name: 'Player 1',
  role: 'player',
  isHuman: true,
  score: 2000,
  bet: 50,
  hand: [],
  revealed: true,
  turnDone: true,
  lastOutcome: null,
  lastRoundDelta: 0,
  lastResultNote: null,
  ...overrides,
});

test('buildMultiplierDramaEvent triggers 2x God of Wealth and 3x God of Gamblers for human wins', async () => {
  const { buildMultiplierDramaEvent, CHARACTER_CELEBRATION_DURATIONS } =
    await loadCharacterConfig();

  // 2x Same Suit human win -> God of Wealth
  const players2x = [
    makePlayer({
      id: 'human',
      name: 'Player 1',
      hand: [card('5', 'hearts'), card('4', 'hearts')], // 9 pts, 2x Suit
      lastOutcome: 'win',
      lastRoundDelta: 100,
    }),
    makePlayer({
      id: 'banker',
      name: 'Marcus',
      role: 'banker',
      isHuman: false,
      hand: [card('3', 'spades'), card('4', 'clubs')],
      lastOutcome: 'loss',
      lastRoundDelta: -100,
    }),
  ];

  const ev2x = buildMultiplierDramaEvent(players2x, 'human', 1, 'r1');
  assert.ok(ev2x);
  assert.equal(ev2x.kind, 'god_of_wealth');
  assert.equal(ev2x.multiplier, 2);
  assert.equal(ev2x.holdsSettlement, true);
  assert.equal(ev2x.durationMs, CHARACTER_CELEBRATION_DURATIONS.god_of_wealth);
  assert.equal(ev2x.delta, 100);

  // 3x Three of a Kind human win -> God of Gamblers
  const players3x = [
    makePlayer({
      id: 'human',
      name: 'Player 1',
      hand: [card('3', 'spades'), card('3', 'hearts'), card('3', 'clubs')], // 9 pts, 3x Trips
      lastOutcome: 'win',
      lastRoundDelta: 150,
    }),
    makePlayer({
      id: 'banker',
      name: 'Marcus',
      role: 'banker',
      isHuman: false,
      hand: [card('2', 'diamonds'), card('6', 'clubs')],
      lastOutcome: 'loss',
      lastRoundDelta: -150,
    }),
  ];

  const ev3x = buildMultiplierDramaEvent(players3x, 'human', 1, 'r2');
  assert.ok(ev3x);
  assert.equal(ev3x.kind, 'god_of_gamblers');
  assert.equal(ev3x.multiplier, 3);
  assert.equal(ev3x.holdsSettlement, true);
  assert.equal(ev3x.durationMs, CHARACTER_CELEBRATION_DURATIONS.god_of_gamblers);
  assert.equal(ev3x.delta, 150);
});

test('buildMultiplierDramaEvent shows dark vignette (no character) when human loses to banker 2x/3x', async () => {
  const { buildMultiplierDramaEvent } = await loadCharacterConfig();

  const players = [
    makePlayer({
      id: 'human',
      name: 'Player 1',
      role: 'player',
      hand: [card('2', 'clubs'), card('5', 'diamonds')], // 7 pts
      lastOutcome: 'loss',
      lastRoundDelta: -150,
    }),
    makePlayer({
      id: 'banker',
      name: 'Marcus',
      role: 'banker',
      isHuman: false,
      hand: [card('2', 'hearts'), card('3', 'hearts'), card('4', 'hearts')], // 9 pts, 3x Suit
      lastOutcome: 'win',
      lastRoundDelta: 150,
    }),
    makePlayer({
      id: 'ai-2',
      name: 'Chloe',
      role: 'player',
      isHuman: false,
      hand: [card('4', 'spades'), card('4', 'diamonds')],
      lastOutcome: 'loss',
      lastRoundDelta: -150,
    }),
  ];

  const ev = buildMultiplierDramaEvent(players, 'human', 1, 'r3');
  assert.ok(ev);
  assert.equal(ev.kind, 'banker_loss_vignette');
  assert.equal(ev.multiplier, 3);
  assert.equal(ev.holdsSettlement, false);
});

test('buildMultiplierDramaEvent shows compact mini character for AI/opponent 2x/3x wins and null for 1x hands', async () => {
  const { buildMultiplierDramaEvent } = await loadCharacterConfig();

  // Human won 1x, opponent Chloe won 3x -> mini_ai_3x (non-blocking)
  const playersAi3x = [
    makePlayer({
      id: 'human',
      name: 'Player 1',
      hand: [card('3', 'clubs'), card('5', 'diamonds')], // 8 pts, 1x
      lastOutcome: 'win',
      lastRoundDelta: 50,
    }),
    makePlayer({
      id: 'banker',
      name: 'Marcus',
      role: 'banker',
      isHuman: false,
      hand: [card('2', 'spades'), card('4', 'clubs')], // 6 pts
      lastOutcome: 'loss',
      lastRoundDelta: -200,
    }),
    makePlayer({
      id: 'ai-chloe',
      name: 'Chloe',
      isHuman: false,
      hand: [card('2', 'hearts'), card('3', 'hearts'), card('4', 'hearts')], // 3x Suit
      lastOutcome: 'win',
      lastRoundDelta: 150,
    }),
  ];

  const evMini = buildMultiplierDramaEvent(playersAi3x, 'human', 1, 'r4');
  assert.ok(evMini);
  assert.equal(evMini.kind, 'mini_ai_3x');
  assert.equal(evMini.winnerName, 'Chloe');
  assert.equal(evMini.holdsSettlement, false);

  // Everyone 1x -> null
  const players1x = [
    makePlayer({
      id: 'human',
      name: 'Player 1',
      hand: [card('3', 'clubs'), card('5', 'diamonds')],
      lastOutcome: 'win',
      lastRoundDelta: 50,
    }),
    makePlayer({
      id: 'banker',
      name: 'Marcus',
      role: 'banker',
      isHuman: false,
      hand: [card('2', 'spades'), card('4', 'clubs')],
      lastOutcome: 'loss',
      lastRoundDelta: -50,
    }),
  ];

  const evNone = buildMultiplierDramaEvent(players1x, 'human', 1, 'r5');
  assert.equal(evNone, null);
});
