import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateHand,
  compareBankerVsPlayer,
} from '../server/gameEngine.mjs';

const c = (rank, suit) => ({ id: `${rank}-${suit}`, rank, suit, faceUp: true });

test('evaluateHand pays 3x for 3 cards of the same suit', () => {
  const hand = [c('2', 'hearts'), c('3', 'hearts'), c('4', 'hearts')];
  const res = evaluateHand(hand);
  assert.equal(res.points, 9);
  assert.equal(res.multiplier, 3);
  assert.equal(res.multiplierBadge, '3× Suit');
  assert.equal(res.label, '9 pts · 3× Suit');
});

test('evaluateHand pays 2x for 2 cards of the same suit', () => {
  const hand = [c('5', 'diamonds'), c('4', 'diamonds')];
  const res = evaluateHand(hand);
  assert.equal(res.points, 9);
  assert.equal(res.multiplier, 2);
  assert.equal(res.multiplierBadge, '2× Suit');
});

test('evaluateHand pays 3x for three of a kind and 2x for 2-card pair only', () => {
  const trips = evaluateHand([c('3', 'spades'), c('3', 'hearts'), c('3', 'clubs')]);
  assert.equal(trips.multiplier, 3);
  assert.equal(trips.multiplierBadge, '3× Trips');

  const pair2 = evaluateHand([c('3', 'spades'), c('3', 'hearts')]);
  assert.equal(pair2.multiplier, 2);
  assert.equal(pair2.multiplierBadge, '2× Pair');

  const pairIn3 = evaluateHand([c('3', 'spades'), c('3', 'hearts'), c('2', 'clubs')]);
  assert.equal(pairIn3.multiplier, 1);
  assert.equal(pairIn3.multiplierBadge, null);
});

test('compareBankerVsPlayer applies 3x multiplier when winner has 3 same-suit cards', () => {
  const banker = [c('4', 'spades'), c('3', 'clubs')]; // 7 pts
  const player = [c('2', 'hearts'), c('3', 'hearts'), c('4', 'hearts')]; // 9 pts, 3x Suit

  const playerWins = compareBankerVsPlayer(banker, player);
  assert.equal(playerWins.winner, 'player');
  assert.equal(playerWins.multiplier, 3);
  assert.equal(playerWins.reason, 'Won 9 (3× Suit)');

  const bankerWins = compareBankerVsPlayer(player, banker);
  assert.equal(bankerWins.winner, 'banker');
  assert.equal(bankerWins.multiplier, 3);
  assert.equal(bankerWins.reason, 'Banker 9 (3× Suit)');
});
