import type { CardData, Rank, Suit } from '../types/game';

export const SUITS: Suit[] = ['spades', 'hearts', 'diamonds', 'clubs'];

export const RANKS: Rank[] = [
  'A',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  'J',
  'Q',
  'K',
];

/**
 * Builds a fresh, standard 52-card playing deck (all cards face-down by default).
 */
export function createStandardDeck(): CardData[] {
  const deck: CardData[] = [];

  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({
        id: `${rank}-${suit}`,
        suit,
        rank,
        faceUp: false,
      });
    }
  }

  return deck;
}

/**
 * Fisher-Yates shuffle — produces an unbiased random shuffle without mutating the input.
 */
export function shuffleDeck(cards: CardData[]): CardData[] {
  const copy = cards.map((card) => ({ ...card }));

  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }

  return copy;
}

export function isRedSuit(suit: Suit): boolean {
  return suit === 'hearts' || suit === 'diamonds';
}

export function getSuitSymbol(suit: Suit): string {
  switch (suit) {
    case 'spades':
      return '♠';
    case 'hearts':
      return '♥';
    case 'diamonds':
      return '♦';
    case 'clubs':
      return '♣';
  }
}

export function getCardLabel(card: CardData): string {
  const suitName = card.suit.charAt(0).toUpperCase() + card.suit.slice(1);
  return `${card.rank} of ${suitName}`;
}
