"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, RotateCcw, Shuffle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isDone, mark, move, reviewMissed, shuffled, startDeck, type Deck } from "@/features/ai-practice/deck";
import type { StudyCard } from "@/features/ai-practice/queries";
import { cn } from "cn";

/**
 * One card at a time: tap (or Space) to turn it over, then say whether you knew it. Cards you
 * did not know can be studied again at the end. Arrow keys move between cards.
 */
export function FlashcardDeck({ cards }: { cards: StudyCard[] }) {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const [deck, setDeck] = useState<Deck>(() => startDeck(cards.map((c) => c.id)));
  const [flipped, setFlipped] = useState(false);
  const done = isDone(deck);
  const card = done ? null : byId.get(deck.cards[deck.index]);

  const go = (next: Deck) => {
    setDeck(next);
    setFlipped(false);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      if (event.key === "ArrowLeft") go(move(deck, -1));
      if (event.key === "ArrowRight") go(move(deck, 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (done) {
    const total = deck.cards.length;
    return (
      <section className="space-y-5 rounded-3xl border bg-card p-6 text-center sm:p-10" data-testid="flashcards-summary">
        <p className="text-4xl font-semibold tracking-tight">{deck.known.length} of {total}</p>
        <p className="text-muted-foreground">
          {deck.again.length === 0 ? "You knew every card. Well done." : `You knew ${deck.known.length}. ${deck.again.length} to study again.`}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          {deck.again.length > 0 ? <Button type="button" onClick={() => go(reviewMissed(deck))}>Study the {deck.again.length} again</Button> : null}
          <Button type="button" variant="outline" onClick={() => go(startDeck(cards.map((c) => c.id)))}>
            <RotateCcw aria-hidden className="mr-2 size-4" /> Start over
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-4" aria-label="Flashcards">
      <div className="flex items-center justify-between gap-3 text-sm">
        <p className="font-medium" aria-live="polite" data-testid="flashcards-progress">Card {deck.index + 1} of {deck.cards.length}</p>
        <Button type="button" variant="ghost" size="sm" onClick={() => go(startDeck(shuffled(deck.cards)))}>
          <Shuffle aria-hidden className="mr-2 size-4" /> Shuffle
        </Button>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
        <div className="h-full rounded-full bg-primary transition-[width] motion-reduce:transition-none" style={{ width: `${(deck.index / deck.cards.length) * 100}%` }} />
      </div>

      {card ? (
        <button
          type="button"
          onClick={() => setFlipped((f) => !f)}
          aria-label={flipped ? "Show the question" : "Show the answer"}
          className="group block w-full [perspective:1600px] focus-visible:outline-none"
          data-testid="flashcard"
        >
          <div
            className={cn(
              "relative min-h-[18rem] w-full transition-transform duration-500 [transform-style:preserve-3d] motion-reduce:transition-none sm:min-h-[22rem]",
              flipped && "[transform:rotateY(180deg)]",
            )}
          >
            <Face side="front" hidden={flipped} label="Question" text={card.front} />
            <Face side="back" hidden={!flipped} label={`Answer (page ${card.source_page})`} text={card.back} />
          </div>
        </button>
      ) : null}

      <p className="text-center text-xs text-muted-foreground">Tap the card to turn it over. Arrow keys move between cards.</p>

      <div className="grid grid-cols-[auto_1fr_1fr_auto] items-center gap-2">
        <Button type="button" variant="ghost" size="icon" aria-label="Previous card" onClick={() => go(move(deck, -1))} disabled={deck.index === 0}>
          <ChevronLeft className="size-5" />
        </Button>
        <Button type="button" variant="outline" onClick={() => go(mark(deck, "again"))}>Study again</Button>
        <Button type="button" onClick={() => go(mark(deck, "known"))}>Got it</Button>
        <Button type="button" variant="ghost" size="icon" aria-label="Next card" onClick={() => go(move(deck, 1))} disabled={deck.index >= deck.cards.length - 1}>
          <ChevronRight className="size-5" />
        </Button>
      </div>
    </section>
  );
}

function Face({ side, hidden, label, text }: { side: "front" | "back"; hidden: boolean; label: string; text: string }) {
  return (
    <div
      aria-hidden={hidden}
      className={cn(
        "absolute inset-0 flex flex-col rounded-3xl border p-6 text-left shadow-sm [backface-visibility:hidden] group-focus-visible:ring-2 group-focus-visible:ring-ring sm:p-10",
        side === "front" ? "bg-card" : "bg-primary/[0.06] [transform:rotateY(180deg)]",
      )}
    >
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <p className="m-auto max-w-prose text-center text-lg leading-relaxed whitespace-pre-line sm:text-2xl">{text}</p>
    </div>
  );
}
