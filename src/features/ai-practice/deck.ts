/** A flashcard study session as plain data, so it can be tested without a browser. */
export type Deck = { cards: string[]; index: number; known: string[]; again: string[] };

export function startDeck(cards: string[]): Deck {
  return { cards, index: 0, known: [], again: [] };
}

/** The session ends once the last card has been marked. */
export function isDone(deck: Deck): boolean {
  return deck.index >= deck.cards.length;
}

/** Records "I knew it" or "study again" for the current card, then moves on. */
export function mark(deck: Deck, verdict: "known" | "again"): Deck {
  const card = deck.cards[deck.index];
  if (card === undefined) return deck;
  const known = deck.known.filter((c) => c !== card);
  const again = deck.again.filter((c) => c !== card);
  (verdict === "known" ? known : again).push(card);
  return { ...deck, index: deck.index + 1, known, again };
}

/** Steps back or forward without marking, staying on a real card. */
export function move(deck: Deck, step: -1 | 1): Deck {
  const last = Math.max(0, deck.cards.length - 1);
  return { ...deck, index: Math.min(last, Math.max(0, Math.min(deck.index, last) + step)) };
}

/** A new session with only the cards marked "study again". */
export function reviewMissed(deck: Deck): Deck {
  return startDeck(deck.cards.filter((c) => deck.again.includes(c)));
}

/** Fisher–Yates; the random source is a parameter so tests can fix it. */
export function shuffled<T>(items: T[], random: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
