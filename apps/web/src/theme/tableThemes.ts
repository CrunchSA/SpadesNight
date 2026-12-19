import { CardBackId, FeltColor } from '@spades-night/shared';

export interface FeltTheme {
  id: FeltColor;
  label: string;
  swatchColor: string;
  tableClass: string;
}

export const FELT_THEMES: Record<FeltColor, FeltTheme> = {
  green: {
    id: 'green',
    label: 'Casino Green',
    swatchColor: '#065f46',
    tableClass:
      'border-amber-950/80 bg-[radial-gradient(ellipse_at_center,_rgba(6,95,70,0.68)_0%,_rgba(2,44,34,0.9)_62%,_rgba(2,24,18,0.98)_100%)] ring-amber-400/20',
  },
  blue: {
    id: 'blue',
    label: 'Tournament Blue',
    swatchColor: '#1e3a8a',
    tableClass:
      'border-slate-900/90 bg-[radial-gradient(ellipse_at_center,_rgba(30,58,138,0.72)_0%,_rgba(15,23,42,0.92)_62%,_rgba(2,6,23,0.98)_100%)] ring-sky-400/25',
  },
  burgundy: {
    id: 'burgundy',
    label: 'Poker Burgundy',
    swatchColor: '#7f1d1d',
    tableClass:
      'border-amber-950/80 bg-[radial-gradient(ellipse_at_center,_rgba(127,29,29,0.7)_0%,_rgba(69,10,10,0.92)_62%,_rgba(28,5,5,0.98)_100%)] ring-amber-400/20',
  },
  black: {
    id: 'black',
    label: 'Midnight Black',
    swatchColor: '#1e293b',
    tableClass:
      'border-slate-800/90 bg-[radial-gradient(ellipse_at_center,_rgba(51,65,85,0.6)_0%,_rgba(15,23,42,0.94)_62%,_rgba(2,6,23,0.99)_100%)] ring-slate-400/20',
  },
  brown: {
    id: 'brown',
    label: 'Classic Brown',
    swatchColor: '#78350f',
    tableClass:
      'border-stone-900/90 bg-[radial-gradient(ellipse_at_center,_rgba(120,53,15,0.68)_0%,_rgba(69,26,3,0.92)_62%,_rgba(28,12,2,0.98)_100%)] ring-amber-300/20',
  },
};

export interface CardBackStyle {
  id: Exclude<CardBackId, 'custom'>;
  label: string;
  bgClass: string;
  borderClass: string;
  patternColor: string;
  centerClass: string;
}

export const CARD_BACK_STYLES: Record<Exclude<CardBackId, 'custom'>, CardBackStyle> = {
  royal: {
    id: 'royal',
    label: 'Classic Royal',
    bgClass: 'bg-gradient-to-br from-indigo-900 via-blue-950 to-slate-950',
    borderClass: 'border-amber-400/50',
    patternColor: 'rgba(251,191,36,0.22)',
    centerClass: 'rotate-45 rounded-[2px] border border-amber-300/70 bg-amber-400/20',
  },
  crimson: {
    id: 'crimson',
    label: 'Crimson Lattice',
    bgClass: 'bg-gradient-to-br from-rose-900 via-red-950 to-stone-950',
    borderClass: 'border-amber-300/55',
    patternColor: 'rgba(253,224,71,0.24)',
    centerClass: 'rotate-45 rounded-full border border-amber-200/75 bg-rose-400/20',
  },
  emerald: {
    id: 'emerald',
    label: 'Emerald Filigree',
    bgClass: 'bg-gradient-to-br from-emerald-900 via-teal-950 to-slate-950',
    borderClass: 'border-emerald-300/50',
    patternColor: 'rgba(110,231,183,0.24)',
    centerClass: 'rounded-full border border-emerald-200/70 bg-emerald-400/20',
  },
  obsidian: {
    id: 'obsidian',
    label: 'Obsidian Gold',
    bgClass: 'bg-gradient-to-br from-zinc-800 via-neutral-900 to-black',
    borderClass: 'border-amber-400/60',
    patternColor: 'rgba(251,191,36,0.2)',
    centerClass: 'rotate-45 border-2 border-amber-400/80 bg-amber-500/15',
  },
  artdeco: {
    id: 'artdeco',
    label: 'Art Deco',
    bgClass: 'bg-gradient-to-br from-cyan-900 via-slate-900 to-indigo-950',
    borderClass: 'border-cyan-300/55',
    patternColor: 'rgba(103,232,249,0.24)',
    centerClass: 'rotate-45 rounded-sm border-2 border-amber-300/75 bg-cyan-400/20',
  },
};
