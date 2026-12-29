import { playMediaClip } from './cardSounds';

export const SPONGEBOB_VIDEOS: string[] = [
  'spongebob/one_hour_later.mp4',
  'spongebob/vlipsy-spongebob-squarepants-2000-years-later-X1yBaiHF.mp4',
  'spongebob/vlipsy-spongebob-squarepants-6-months-later-muNPSZsw.mp4',
  'spongebob/vlipsy-spongebob-squarepants-75-years-later-832wlvF7.mp4',
  'spongebob/vlipsy-spongebob-squarepants-hours-later-3kmZe0Xk.mp4',
  'spongebob/vlipsy-spongebob-squarepants-many-unbearable-hours-later-1gtEQL9f.mp4',
  'spongebob/vlipsy-spongebob-squarepants-six-and-a-half-hours-later-2enw0Zlk.mp4',
  'spongebob/vlipsy-spongebob-squarepants-so-much-later-that-the-old-narrator-got-tired-of-waiting-BQEN9hx4.mp4',
  'spongebob/vlipsy-spongebob-squarepants-ten-hours-later-9fwEnlag.mp4',
  'spongebob/vlipsy-spongebobsquarepantsapproximately10hourslater-y89yTqiv.mp4',
  'spongebob/vlipsy-spongebobsquarepantsoneeternitylater-gyck95iN.mp4',
];

export interface SoundboardClip {
  id: string;
  label: string;
  filename: string;
  filenames?: string[];
  kind?: 'audio' | 'video';
}

export const SOUNDBOARD_CLIPS: SoundboardClip[] = [
  { id: 'boobs', label: 'Boobs', filename: 'boobs.wav' },
  { id: '84_years', label: '84 Years', filename: "it's-been-84-years.wav" },
  {
    id: 'one_hour_later',
    label: 'One Hour Later',
    filename: SPONGEBOB_VIDEOS[0],
    filenames: SPONGEBOB_VIDEOS,
    kind: 'video',
  },
  { id: 'applause', label: 'Applause', filename: 'applause.wav' },
  { id: 'chicken', label: 'Chicken', filename: 'chicken.mp4', kind: 'video' },
  { id: 'wisely', label: 'Wisely', filename: 'wisely.mp3' },
  { id: 'poorly', label: 'Poorly', filename: 'poorly.mp3' },
  { id: 'vibe', label: 'Vibe', filename: 'vibe.wav' },
  { id: 'no_soup', label: 'No Soup', filename: 'no_soup.wav' },
  { id: 'freak_out', label: 'Freak Out', filename: 'freak_out.wav' },
  { id: 'idea', label: 'Idea', filename: 'idea.wav' },
  { id: 'stick_it', label: 'Stick It', filename: 'stickin_it_2_me.wav' },
  { id: 'cant_get_one', label: "Can't Get One", filename: 'cant_get_one.wav' },
  { id: 'outrageous', label: 'Outrageous', filename: 'chiles_outrageous3.wav' },
  { id: 'she_said', label: 'She Said', filename: "That's what she said.mp3" },
  { id: 'keep_this_up', label: 'Keep This Up', filename: 'cant_keep.wav' },
  { id: 'stupid', label: 'Stupid', filename: 'stupid.mp4', kind: 'video' },
  {
    id: 'swiper',
    label: 'Swiper',
    filename: 'Voicy_Dora - Swiper no swiping.mp3',
  },
  { id: 'raa', label: 'Raa!', filename: 'RAAA.mov', kind: 'video' },
  { id: 'insanity', label: 'Insanity', filename: 'insanity.wav' },
  { id: 'wrong', label: 'Wrong', filename: 'wrong.mp3' },
];

export const EVENT_SOUNDBOARD_CLIPS: SoundboardClip[] = [
  {
    id: 'event_nudge',
    label: 'Nudge',
    filename: '468443__breviceps__squeaky-toy-1.wav',
  },
  {
    id: 'event_red_alert',
    label: 'Red Alert',
    filename: 'Red Alert-SoundBible.com-108009997.wav',
  },
  {
    id: 'event_bag_out',
    label: 'Bag Out (-100)',
    filename: 'mountain.mp3',
  },
  { id: 'event_fanfare', label: 'Fanfare', filename: 'Fanfare.ogg' },
  { id: 'event_boo', label: 'Boo!', filename: 'boo.ogg' },
  {
    id: 'event_sad_trombone',
    label: 'Sad Trombone',
    filename: '175409__kirbydx__wah-wah-sad-trombone.wav',
  },
  {
    id: 'event_break_time',
    label: 'Break Time',
    filename: 'LetsAllGoToTheLobby.mp4',
    kind: 'video',
  },
];

export function setSoundboardMasterVolume(_volume: number): void {
  // Volume is handled live via setMediaAlertVolume in cardSounds.ts
}

export function setSoundboardMasterMuted(_muted: boolean): void {
  // Mute is handled live via setMediaAlertMuted in cardSounds.ts
}

export function playSoundboardClip(
  clipId: string,
  _volume = 0.8,
  _muted = false,
  onEnded?: () => void
): void {
  const clip =
    SOUNDBOARD_CLIPS.find((c) => c.id === clipId) ??
    EVENT_SOUNDBOARD_CLIPS.find((c) => c.id === clipId);
  if (!clip || clip.kind === 'video') {
    onEnded?.();
    return;
  }
  playMediaClip(clip.filename, undefined, onEnded);
}
