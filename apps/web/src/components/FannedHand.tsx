import { useState, type TouchEvent } from 'react';
import {
  Card,
  CardBackId,
  cardsEqual,
  getEffectiveSuit,
  getSameColorSuit,
  RANK_VALUE,
  Suit,
} from '@spades-night/shared';
import { CardBack, PlayingCard } from './PlayingCard';

const BASE_SUIT_ORDER: Suit[] = ['hearts', 'clubs', 'diamonds', 'spades'];

function getCardSortRank(card: Card, trumpSuit: Suit | null, isEuchre: boolean): number {
  if (isEuchre && trumpSuit) {
    if (card.rank === 'J' && card.suit === trumpSuit) return 100;
    if (card.rank === 'J' && card.suit === getSameColorSuit(trumpSuit)) return 99;
  }
  return RANK_VALUE[card.rank];
}

function sortHand(
  cards: Card[],
  trumpSuit: Suit | null,
  isEuchre: boolean
): Card[] {
  const nonTrumpSuits = trumpSuit
    ? BASE_SUIT_ORDER.filter((s) => s !== trumpSuit)
    : BASE_SUIT_ORDER;

  const getSuitGroupOrder = (card: Card): number => {
    const effSuit =
      isEuchre && trumpSuit ? getEffectiveSuit(card, trumpSuit) : card.suit;
    if (trumpSuit && effSuit === trumpSuit) return 99;
    return nonTrumpSuits.indexOf(effSuit);
  };

  return [...cards].sort((a, b) => {
    const groupDiff = getSuitGroupOrder(a) - getSuitGroupOrder(b);
    if (groupDiff !== 0) return groupDiff;
    return getCardSortRank(a, trumpSuit, isEuchre) - getCardSortRank(b, trumpSuit, isEuchre);
  });
}

export function FannedPlayerHand({
  cards,
  legalCards,
  selectedCards = [],
  isMyTurn,
  handNumber,
  gameType,
  trumpSuit,
  cardSize = 'lg',
  onPlayCard,
}: {
  cards: Card[];
  legalCards: Card[];
  selectedCards?: Card[];
  isMyTurn: boolean;
  handNumber: number;
  gameType: 'spades' | 'euchre';
  trumpSuit?: Suit | null;
  cardSize?: 'lg' | 'reveal';
  onPlayCard: (card: Card) => void;
}) {
  const effectiveTrump = gameType === 'spades' ? 'spades' : (trumpSuit ?? null);
  const isEuchre = gameType === 'euchre';
  const sorted = sortHand(cards, effectiveTrump, isEuchre);
  const total = sorted.length;
  const mid = (total - 1) / 2;
  const [touchedIdx, setTouchedIdx] = useState<number | null>(null);

  const findCardIdxFromTouch = (e: TouchEvent<HTMLDivElement>): number | null => {
    const touch = e.touches[0] ?? e.changedTouches[0];
    if (!touch) return null;
    const el = document.elementFromPoint(touch.clientX, touch.clientY);
    const cardEl = el?.closest<HTMLElement>('[data-card-idx]');
    if (!cardEl) return null;
    const parsed = Number(cardEl.dataset.cardIdx);
    return Number.isInteger(parsed) ? parsed : null;
  };

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    setTouchedIdx(findCardIdxFromTouch(e));
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    setTouchedIdx(findCardIdxFromTouch(e));
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    const idx = findCardIdxFromTouch(e);
    setTouchedIdx(null);
    if (idx === null) return;
    const card = sorted[idx];
    if (!card) return;
    const isLegal = isMyTurn && legalCards.some((c) => cardsEqual(c, card));
    const isDisabled = !isMyTurn || (legalCards.length > 0 && !isLegal);
    if (!isDisabled) {
      e.preventDefault();
      onPlayCard(card);
    }
  };

  return (
    <div
      className="flex max-w-full touch-none items-end justify-center px-1 pt-1 pb-2 lg:px-0 lg:pb-0.5"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={() => setTouchedIdx(null)}
    >
      {sorted.map((card, idx) => {
        const offset = idx - mid;
        const angle = total > 1 ? offset * (total > 9 ? 1.7 : 2.3) : 0;
        const arcDrop = Math.abs(offset) * Math.abs(offset) * 0.35;

        const isLegal =
          isMyTurn && legalCards.some((c) => cardsEqual(c, card));
        const isSelected = selectedCards.some((c) => cardsEqual(c, card));

        const isTrumpCard =
          effectiveTrump !== null &&
          (isEuchre
            ? getEffectiveSuit(card, effectiveTrump) === effectiveTrump
            : card.suit === effectiveTrump);

        let bowerBadge: 'R' | 'L' | null = null;
        if (isEuchre && effectiveTrump && card.rank === 'J') {
          if (card.suit === effectiveTrump) bowerBadge = 'R';
          else if (card.suit === getSameColorSuit(effectiveTrump)) bowerBadge = 'L';
        }

        const overlapClass =
          cardSize === 'reveal'
            ? '-ml-[clamp(2rem,7vw,4.2rem)] lg:-ml-[4.2rem]'
            : total > 9
              ? '-ml-[clamp(2.45rem,8.8vw,6.25rem)] lg:-ml-[6.25rem]'
              : '-ml-[clamp(2.1rem,7.5vw,6.25rem)] lg:-ml-[6.25rem]';

        const isTouched = touchedIdx === idx;
        const isDisabled = !isMyTurn || (legalCards.length > 0 && !isLegal);

        return (
          <div
            key={`${handNumber}-${card.rank}-${card.suit}`}
            data-card-idx={idx}
            className={`transition-all duration-150 first:ml-0 ${overlapClass} hover:z-30`}
            style={{
              transform: `translateY(${arcDrop - (isSelected ? 18 : 0)}px) rotate(${angle}deg)`,
              transformOrigin: 'bottom center',
              zIndex: isTouched && !isDisabled ? 30 : idx + 1,
            }}
          >
            <div
              className="animate-deal-card"
              style={{ animationDelay: `${idx * 55}ms` }}
            >
              <PlayingCard
                card={card}
                size={cardSize}
                bowerBadge={bowerBadge}
                isTrump={isTrumpCard}
                playable={isLegal}
                highlighted={isTouched}
                disabled={isDisabled}
                onClick={() => onPlayCard(card)}
                className={
                  isSelected
                    ? 'ring-3 ring-amber-400 shadow-[0_0_20px_rgba(251,191,36,0.7)]'
                    : isMyTurn && legalCards.length > 0 && !isLegal
                      ? 'brightness-50 saturate-50'
                      : ''
                }
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function OpponentCardFan({
  count,
  orientation,
  cardBackUrl,
  cardBackDesign,
  revealedCards,
  gameType = 'spades',
  trumpSuit = null,
}: {
  count: number;
  orientation: 'top' | 'left' | 'right';
  cardBackUrl?: string | null;
  cardBackDesign?: CardBackId;
  revealedCards?: Card[];
  gameType?: 'spades' | 'euchre';
  trumpSuit?: Suit | null;
}) {
  const effectiveTrump = gameType === 'spades' ? 'spades' : trumpSuit;
  const sortedRevealed = revealedCards
    ? sortHand(revealedCards, effectiveTrump, gameType === 'euchre')
    : null;

  const visibleCount = sortedRevealed
    ? sortedRevealed.length
    : Math.min(count, 13);
  const mid = (visibleCount - 1) / 2;

  if (sortedRevealed) {
    const angleStep = visibleCount > 9 ? 1.7 : 2.3;
    const orientationRotate =
      orientation === 'top'
        ? 'rotate-180'
        : orientation === 'left'
          ? 'rotate-90'
          : '-rotate-90';
    const isSide = orientation === 'left' || orientation === 'right';
    const fan = (
      <div
        className={`flex w-max shrink-0 items-end justify-center pt-1 pb-1 ${orientationRotate}`}
      >
        {sortedRevealed.map((card, i) => {
          const offset = i - mid;
          const arcDrop = Math.abs(offset) * Math.abs(offset) * 0.4;
          const angle = visibleCount > 1 ? offset * angleStep : 0;
          const isTrumpCard =
            effectiveTrump !== null &&
            (gameType === 'euchre'
              ? getEffectiveSuit(card, effectiveTrump) === effectiveTrump
              : card.suit === effectiveTrump);
          return (
            <div
              key={`${card.rank}-${card.suit}`}
              className="first:ml-0 -ml-[clamp(2rem,7vw,4.2rem)] lg:-ml-[4.2rem]"
              style={{
                transform: `translateY(${arcDrop}px) rotate(${angle}deg)`,
                transformOrigin: 'bottom center',
                zIndex: i + 1,
              }}
            >
              <PlayingCard
                card={card}
                size="reveal"
                isTrump={isTrumpCard}
                disabled
              />
            </div>
          );
        })}
      </div>
    );

    if (isSide) {
      return (
        <div className="flex w-[clamp(4.8rem,14vw,8.5rem)] shrink-0 items-center justify-center lg:w-[8.5rem]">
          {fan}
        </div>
      );
    }

    return fan;
  }

  if (orientation === 'top') {
    const angleStep = visibleCount > 9 ? 1.7 : 2.3;
    return (
      <div className="flex items-start justify-center pt-5 pb-2">
        {Array.from({ length: visibleCount }, (_, i) => {
          const offset = i - mid;
          const arcLift = Math.abs(offset) * Math.abs(offset) * 0.55;
          const style: React.CSSProperties = {
            transform: `translateY(${-arcLift}px) rotate(${offset * -angleStep}deg)`,
            transformOrigin: 'top center',
            zIndex: i + 1,
          };
          return (
            <CardBack
              key={i}
              size="xs"
              cardBackUrl={cardBackUrl}
              cardBackDesign={cardBackDesign}
              className="first:ml-0 -ml-[clamp(0.55rem,1.8vw,1.25rem)]"
              style={style}
            />
          );
        })}
      </div>
    );
  }

  // Left (West) or Right (East) vertical fan
  const sideAngleStep = visibleCount > 9 ? 1.7 : 2.3;
  return (
    <div className="flex flex-col items-center justify-center px-2">
      {Array.from({ length: visibleCount }, (_, i) => {
        const offset = i - mid;
        const baseRot = orientation === 'left' ? 90 : -90;
        const fanRot = offset * (orientation === 'left' ? sideAngleStep : -sideAngleStep);
        const arcShift = Math.abs(offset) * Math.abs(offset) * 0.55;
        const translateX = orientation === 'left' ? -arcShift : arcShift;
        const style: React.CSSProperties = {
          transform: `translateX(${translateX}px) rotate(${baseRot + fanRot}deg)`,
          transformOrigin: orientation === 'left' ? 'left center' : 'right center',
          zIndex: i + 1,
        };
        return (
          <CardBack
            key={i}
            size="xs"
            cardBackUrl={cardBackUrl}
            cardBackDesign={cardBackDesign}
            className="first:mt-0 -mt-[clamp(1.1rem,3.4vh,2.2rem)]"
            style={style}
          />
        );
      })}
    </div>
  );
}
