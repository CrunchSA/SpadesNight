import { Card, CardBackId, Rank } from '@spades-night/shared';
import { CARD_BACK_STYLES } from '../theme/tableThemes';

interface PlayingCardProps {
  card?: Card;
  faceDown?: boolean;
  cardBackUrl?: string | null;
  cardBackDesign?: CardBackId;
  size?: 'xs' | 'sm' | 'md' | 'reveal' | 'lg';
  bowerBadge?: 'R' | 'L' | null;
  isTrump?: boolean;
  disabled?: boolean;
  playable?: boolean;
  highlighted?: boolean;
  onClick?: () => void;
  className?: string;
  style?: React.CSSProperties;
}

const SIZE_CLASSES: Record<NonNullable<PlayingCardProps['size']>, string> = {
  xs: 'w-[clamp(1.35rem,3.8vw,2.2rem)] aspect-[5/7] rounded',
  sm: 'w-[clamp(2rem,5.5vw,3.2rem)] aspect-[5/7] rounded-md',
  md: 'w-[clamp(2.8rem,8.5vw,5.6rem)] lg:w-[5.2rem] aspect-[5/7] rounded-xl',
  reveal: 'w-[clamp(3.15rem,9.9vw,6.3rem)] lg:w-[5.85rem] aspect-[5/7] rounded-lg',
  lg: 'w-[clamp(5.25rem,16.5vw,10.5rem)] lg:w-[9.75rem] aspect-[5/7] rounded-xl',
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

const SUIT_GLYPH: Record<Card['suit'], string> = {
  spades: '♠',
  hearts: '♥',
  diamonds: '♦',
  clubs: '♣',
};

const CORNER_SIZE_CLASSES: Record<
  NonNullable<PlayingCardProps['size']>,
  { rank: string; suit: string; tl: string; br: string; frame: string }
> = {
  xs: {
    rank: 'text-[10px]',
    suit: 'text-[8px]',
    tl: 'top-0.5 left-0.5',
    br: 'right-0.5 bottom-0.5',
    frame: 'inset-x-[24%] inset-y-[18%]',
  },
  sm: {
    rank: 'text-sm',
    suit: 'text-xs',
    tl: 'top-0.5 left-1',
    br: 'right-1 bottom-0.5',
    frame: 'inset-x-[25%] inset-y-[18%]',
  },
  md: {
    rank: 'text-sm sm:text-base lg:text-[1.3rem]',
    suit: 'text-[11px] sm:text-xs lg:text-[0.95rem]',
    tl: 'top-0.5 left-1',
    br: 'right-1 bottom-0.5',
    frame: 'inset-x-[26%] inset-y-[17%]',
  },
  reveal: {
    rank: 'text-base sm:text-lg lg:text-[1.45rem]',
    suit: 'text-xs sm:text-sm lg:text-[1.05rem]',
    tl: 'top-0.5 left-1',
    br: 'right-1 bottom-0.5',
    frame: 'inset-x-[26%] inset-y-[17%]',
  },
  lg: {
    rank: 'text-2xl sm:text-3xl lg:text-[2.45rem]',
    suit: 'text-lg sm:text-2xl lg:text-[1.75rem]',
    tl: 'top-1 left-1.5',
    br: 'right-1.5 bottom-1',
    frame: 'inset-x-[26%] inset-y-[17%]',
  },
};

export function CardBack({
  size = 'sm',
  cardBackUrl,
  cardBackDesign = 'royal',
  className = '',
  style,
}: {
  size?: 'xs' | 'sm' | 'md' | 'reveal' | 'lg';
  cardBackUrl?: string | null;
  cardBackDesign?: CardBackId;
  className?: string;
  style?: React.CSSProperties;
}) {
  const showCustom = cardBackDesign === 'custom' && Boolean(cardBackUrl);
  const designKey: Exclude<CardBackId, 'custom'> =
    cardBackDesign === 'custom' ? 'royal' : cardBackDesign;
  const design = CARD_BACK_STYLES[designKey] ?? CARD_BACK_STYLES.royal;

  return (
    <div
      style={style}
      className={`relative overflow-hidden border-2 border-white/90 bg-slate-900 shadow-[0_6px_16px_rgba(0,0,0,0.55)] select-none ${SIZE_CLASSES[size]} ${className}`}
    >
      {showCustom && cardBackUrl ? (
        <img
          src={cardBackUrl}
          alt="Card back"
          className="h-full w-full object-cover"
          draggable={false}
        />
      ) : (
        <div
          className={`flex h-full w-full items-center justify-center p-1 ${design.bgClass}`}
        >
          <div
            className={`flex h-full w-full items-center justify-center rounded border ${design.borderClass}`}
            style={{
              backgroundImage: `radial-gradient(circle at 1px 1px, ${design.patternColor} 1px, transparent 0)`,
              backgroundSize: '6px 6px',
            }}
          >
            <div className={`h-3 w-3 ${design.centerClass}`} />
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
  cardBackDesign,
  size = 'lg',
  bowerBadge = null,
  isTrump = false,
  disabled = false,
  playable = false,
  highlighted = false,
  onClick,
  className = '',
  style,
}: PlayingCardProps) {
  if (faceDown || !card) {
    return (
      <CardBack
        size={size}
        cardBackUrl={cardBackUrl}
        cardBackDesign={cardBackDesign}
        className={className}
        style={style}
      />
    );
  }

  const isRed = card.suit === 'hearts' || card.suit === 'diamonds';
  const cornerCls = CORNER_SIZE_CLASSES[size];
  const suitGlyph = SUIT_GLYPH[card.suit];

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      style={style}
      className={`group relative overflow-hidden border transition-all duration-150 select-none ${
        isTrump ? 'bg-[#cca818]' : 'bg-[#e6e6e8]'
      } shadow-[0_8px_20px_rgba(0,0,0,0.55)] ${
        SIZE_CLASSES[size]
      } ${
        disabled
          ? isTrump
            ? 'cursor-default border-amber-900/70'
            : 'cursor-default border-stone-700/70'
          : playable
            ? `cursor-pointer border-emerald-400 ring-2 ring-emerald-400/75 shadow-[0_8px_22px_rgba(16,185,129,0.3)] hover:-translate-y-4 hover:z-30 hover:shadow-[0_18px_34px_rgba(0,0,0,0.75)] ${
                highlighted
                  ? '-translate-y-4 z-30 shadow-[0_18px_34px_rgba(0,0,0,0.75)] ring-3 ring-emerald-300'
                  : ''
              }`
            : isTrump
              ? `cursor-pointer border-amber-900/70 hover:-translate-y-3 hover:z-30 hover:shadow-[0_16px_30px_rgba(0,0,0,0.7)] ${
                  highlighted
                    ? '-translate-y-3 z-30 shadow-[0_16px_30px_rgba(0,0,0,0.7)]'
                    : ''
                }`
              : `cursor-pointer border-stone-700/70 hover:-translate-y-3 hover:z-30 hover:shadow-[0_16px_30px_rgba(0,0,0,0.7)] ${
                  highlighted
                    ? '-translate-y-3 z-30 shadow-[0_16px_30px_rgba(0,0,0,0.7)]'
                    : ''
                }`
      } ${className}`}
    >
      {/* Framed inner center artwork box */}
      <div
        className={`pointer-events-none absolute ${cornerCls.frame} flex items-center justify-center overflow-hidden border bg-white ${
          isRed ? 'border-red-600/70' : 'border-slate-800/75'
        }`}
      >
        {card.rank === '10' ? (
          <div
            className={`relative h-full w-full ${
              isRed ? 'text-red-600' : 'text-black'
            }`}
          >
            {[
              { left: '28%', top: '14%', flip: false },
              { left: '72%', top: '14%', flip: false },
              { left: '50%', top: '28%', flip: false },
              { left: '28%', top: '38%', flip: false },
              { left: '72%', top: '38%', flip: false },
              { left: '28%', top: '62%', flip: true },
              { left: '72%', top: '62%', flip: true },
              { left: '50%', top: '72%', flip: true },
              { left: '28%', top: '86%', flip: true },
              { left: '72%', top: '86%', flip: true },
            ].map((pip, idx) => (
              <span
                key={idx}
                style={{ left: pip.left, top: pip.top }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 leading-none ${
                  pip.flip ? 'rotate-180' : ''
                } ${
                  size === 'xs'
                    ? 'text-[6px]'
                    : size === 'sm'
                      ? 'text-[8px]'
                      : size === 'md'
                        ? 'text-[8px] sm:text-[9px] lg:text-[10px]'
                        : size === 'reveal'
                          ? 'text-xs sm:text-sm'
                          : 'text-sm sm:text-base lg:text-lg'
                }`}
              >
                {suitGlyph}
              </span>
            ))}
          </div>
        ) : (
          <img
            src={getCardImageSrc(card)}
            alt={`${card.rank} of ${card.suit}`}
            className="h-full w-full scale-[1.32] bg-white object-contain"
            style={{ clipPath: 'inset(12% 18% 12% 18%)' }}
            decoding="sync"
            draggable={false}
          />
        )}
      </div>

      {/* Large top-left corner index */}
      <div
        className={`pointer-events-none absolute ${cornerCls.tl} flex flex-col items-center leading-[0.88] font-bold tracking-tighter ${
          isRed ? 'text-red-600' : 'text-black'
        }`}
      >
        <span className={cornerCls.rank}>{card.rank}</span>
        <span className={cornerCls.suit}>{suitGlyph}</span>
      </div>

      {/* Large bottom-right corner index (rotated 180deg) */}
      <div
        className={`pointer-events-none absolute ${cornerCls.br} flex rotate-180 flex-col items-center leading-[0.88] font-bold tracking-tighter ${
          isRed ? 'text-red-600' : 'text-black'
        }`}
      >
        <span className={cornerCls.rank}>{card.rank}</span>
        <span className={cornerCls.suit}>{suitGlyph}</span>
      </div>

      {/* Optional Euchre Bower indicator */}
      {bowerBadge && (
        <span className="absolute top-1 right-1 rounded bg-amber-400 px-1 py-0.5 text-[9px] font-black text-slate-950 shadow">
          {bowerBadge}B
        </span>
      )}
    </button>
  );
}
