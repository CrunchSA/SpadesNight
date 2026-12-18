import { Card, Rank } from '@spades-night/shared';

interface PlayingCardProps {
  card?: Card;
  faceDown?: boolean;
  cardBackUrl?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  bowerBadge?: 'R' | 'L' | null;
  isTrump?: boolean;
  disabled?: boolean;
  playable?: boolean;
  onClick?: () => void;
  className?: string;
  style?: React.CSSProperties;
}

const SIZE_CLASSES: Record<NonNullable<PlayingCardProps['size']>, string> = {
  xs: 'w-[clamp(1.35rem,3.8vw,2.2rem)] aspect-[5/7] rounded',
  sm: 'w-[clamp(2rem,5.5vw,3.2rem)] aspect-[5/7] rounded-md',
  md: 'w-[clamp(2.8rem,8.5vw,5.6rem)] aspect-[5/7] rounded-xl',
  lg: 'w-[clamp(3.5rem,11vw,7rem)] aspect-[5/7] rounded-xl',
};

const RANK_FILE_NAME: Record<Rank, string> = {
  '2': '2',
  '3': '3',
  '4': '4',
  '5': '5',
  '6': '6',
  '7': '7',
  '8': '8',
  '9': '9',
  '10': '10',
  J: 'jack',
  Q: 'queen',
  K: 'king',
  A: 'ace',
};

export function getCardImageSrc(card: Card): string {
  return `/cards/${RANK_FILE_NAME[card.rank]}_of_${card.suit}.svg`;
}

let cardsPreloaded = false;

/** Preloads and decodes all 52 card SVGs into the browser cache to prevent blank-card flashes. */
export function preloadAllCardImages(): void {
  if (cardsPreloaded || typeof window === 'undefined') return;
  cardsPreloaded = true;
  const suits = ['spades', 'hearts', 'diamonds', 'clubs'] as const;
  for (const suit of suits) {
    for (const rankName of Object.values(RANK_FILE_NAME)) {
      const img = new Image();
      img.decoding = 'async';
      img.src = `/cards/${rankName}_of_${suit}.svg`;
      img.decode?.().catch(() => {});
    }
  }
}

export function CardBack({
  size = 'sm',
  cardBackUrl,
  className = '',
  style,
}: {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  cardBackUrl?: string | null;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <div
      style={style}
      className={`relative overflow-hidden border-2 border-white/90 bg-slate-900 shadow-[0_6px_16px_rgba(0,0,0,0.55)] select-none ${SIZE_CLASSES[size]} ${className}`}
    >
      {cardBackUrl ? (
        <img
          src={cardBackUrl}
          alt="Card back"
          className="h-full w-full object-cover"
          draggable={false}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-indigo-900 via-blue-950 to-slate-950 p-1">
          <div
            className="flex h-full w-full items-center justify-center rounded border border-amber-400/50"
            style={{
              backgroundImage:
                'radial-gradient(circle at 1px 1px, rgba(251,191,36,0.22) 1px, transparent 0)',
              backgroundSize: '6px 6px',
            }}
          >
            <div className="h-3 w-3 rotate-45 rounded-[2px] border border-amber-300/70 bg-amber-400/20" />
          </div>
        </div>
      )}
    </div>
  );
}

export function PlayingCard({
  card,
  faceDown = false,
  cardBackUrl,
  size = 'lg',
  bowerBadge = null,
  isTrump = false,
  disabled = false,
  playable = false,
  onClick,
  className = '',
  style,
}: PlayingCardProps) {
  if (faceDown || !card) {
    return (
      <CardBack
        size={size}
        cardBackUrl={cardBackUrl}
        className={className}
        style={style}
      />
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      style={style}
      className={`group relative overflow-hidden border bg-white shadow-[0_8px_20px_rgba(0,0,0,0.55)] transition-all duration-150 select-none ${
        SIZE_CLASSES[size]
      } ${
        disabled
          ? isTrump
            ? 'cursor-default border-amber-400 ring-2 ring-amber-400/50'
            : 'cursor-default border-stone-300'
          : playable
            ? 'cursor-pointer border-emerald-400 ring-2 ring-emerald-400/70 shadow-[0_8px_22px_rgba(16,185,129,0.28)] hover:-translate-y-4 hover:z-30 hover:shadow-[0_18px_34px_rgba(0,0,0,0.75)] active:translate-y-0'
            : isTrump
              ? 'cursor-pointer border-amber-400 ring-2 ring-amber-400/45 hover:-translate-y-3 hover:z-30 hover:shadow-[0_16px_30px_rgba(0,0,0,0.7)]'
              : 'cursor-pointer border-stone-300 hover:-translate-y-3 hover:z-30 hover:shadow-[0_16px_30px_rgba(0,0,0,0.7)]'
      } ${className}`}
    >
      <img
        src={getCardImageSrc(card)}
        alt={`${card.rank} of ${card.suit}`}
        className="h-full w-full object-contain bg-white"
        decoding="sync"
        draggable={false}
      />

      {isTrump && (
        <div className="pointer-events-none absolute inset-0 bg-amber-400/10" />
      )}

      {/* Optional Euchre Bower indicator */}
      {bowerBadge && (
        <span className="absolute top-1 right-1 rounded bg-amber-400 px-1 py-0.5 text-[9px] font-black text-slate-950 shadow">
          {bowerBadge}B
        </span>
      )}
    </button>
  );
}
