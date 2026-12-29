import {
  ALL_SEATS,
  ALL_SUITS,
  canGoUnder,
  Card,
  cardsEqual,
  CompletedTrick,
  CardBackId,
  DEFAULT_EUCHRE_RULES,
  DEFAULT_PLAYER_PREFERENCES,
  DEFAULT_SPADES_RULES,
  EuchreRulesConfig,
  EuchreRulesSchema,
  GameRecord,
  getEffectiveSuit,
  getRelativePosition,
  SEAT_NAMES,
  SeatIndex,
  SpadesRulesConfig,
  SpadesRulesSchema,
  Suit,
} from '@spades-night/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  playCardDeal,
  playCardPlay,
  playCardShuffle,
  playMediaClip,
  playTrickSweep,
  playTurnBeep,
  playVaseSmash,
  setCardSoundsMuted,
  setMediaAlertMuted,
  setMediaAlertVolume,
} from './audio/cardSounds';
import {
  EVENT_SOUNDBOARD_CLIPS,
  playSoundboardClip,
  setSoundboardMasterMuted,
  setSoundboardMasterVolume,
  SOUNDBOARD_CLIPS,
} from './audio/soundboard';
import { FannedPlayerHand, OpponentCardFan } from './components/FannedHand';
import { GameStatsModal } from './components/GameStatsModal';
import {
  CardBack,
  PlayingCard,
  preloadAllCardImages,
} from './components/PlayingCard';
import { ProfileModal } from './components/ProfileModal';
import { VideoPod } from './components/VideoPod';
import { useWebRTC } from './hooks/useWebRTC';
import { useRoomStore } from './stores/useRoomStore';
import { FELT_THEMES } from './theme/tableThemes';

function TrickStack({
  count,
  cardBackUrl,
  cardBackDesign,
  onClick,
}: {
  count: number;
  cardBackUrl?: string | null;
  cardBackDesign?: CardBackId;
  onClick?: () => void;
}) {
  if (count <= 0) return null;
  const layers = Math.min(count, 4);
  return (
    <button
      type="button"
      onClick={onClick}
      className="relative flex h-12 w-9 cursor-pointer items-center justify-center transition hover:scale-105"
      title="Click to inspect the most recent completed trick"
    >
      {Array.from({ length: layers }, (_, i) => (
        <CardBack
          key={i}
          size="xs"
          cardBackUrl={cardBackUrl}
          cardBackDesign={cardBackDesign}
          className="absolute"
          style={{
            transform: `translate(${i * 2}px, ${-i * 2}px)`,
          }}
        />
      ))}
    </button>
  );
}

const SUIT_SYMBOL: Record<Suit, string> = {
  spades: '♠',
  hearts: '♥',
  diamonds: '♦',
  clubs: '♣',
};

function getTossTiltDeg(
  handNumber: number,
  seat: number,
  rank: string,
  suit: string
): number {
  const str = `${handNumber}-${seat}-${rank}-${suit}`;
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const norm = ((hash >>> 0) % 1401) / 100 - 7;
  return Math.round(norm * 10) / 10;
}

export function App() {
  const {
    session,
    roomState,
    connected,
    error,
    mediaStates,
    setSoundboardHandler,
    setNudgeHandler,
    setBreakTimeHandler,
    initSession,
    linkProfileCode,
    updateDisplayName,
    updatePreferences,
    uploadCustomCardBack,
    connectToRoom,
    leaveRoom,
    sendMessage,
    clearError,
  } = useRoomStore();

  const [displayName, setDisplayName] = useState(session?.displayName ?? '');

  useEffect(() => {
    if (session?.displayName) {
      setDisplayName(session.displayName);
    }
  }, [session?.displayName]);
  const [joinCode, setJoinCode] = useState('');
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [activeGameStats, setActiveGameStats] = useState<{
    id: string;
    record?: GameRecord | null;
  } | null>(null);
  const [openRooms, setOpenRooms] = useState<
    Array<{
      roomCode: string;
      gameType: 'spades' | 'euchre';
      status: 'LOBBY' | 'IN_GAME';
      seatedCount: number;
      openSeats: number;
      players: string[];
    }>
  >([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [gameType, setGameType] = useState<'spades' | 'euchre'>(() => {
    try {
      const saved = localStorage.getItem('spadesnight_game_type');
      return saved === 'euchre' ? 'euchre' : 'spades';
    } catch {
      return 'spades';
    }
  });
  const [rulesExpanded, setRulesExpanded] = useState(false);
  const [spadesRules, setSpadesRules] = useState<SpadesRulesConfig>(() => {
    try {
      const raw = localStorage.getItem('spadesnight_rules_spades');
      if (!raw) return DEFAULT_SPADES_RULES;
      const parsed = SpadesRulesSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : DEFAULT_SPADES_RULES;
    } catch {
      return DEFAULT_SPADES_RULES;
    }
  });
  const [euchreRules, setEuchreRules] = useState<EuchreRulesConfig>(() => {
    try {
      const raw = localStorage.getItem('spadesnight_rules_euchre');
      if (!raw) return DEFAULT_EUCHRE_RULES;
      const parsed = EuchreRulesSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : DEFAULT_EUCHRE_RULES;
    } catch {
      return DEFAULT_EUCHRE_RULES;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('spadesnight_game_type', gameType);
    } catch {
      // Ignore storage errors
    }
  }, [gameType]);

  useEffect(() => {
    try {
      localStorage.setItem(
        'spadesnight_rules_spades',
        JSON.stringify(spadesRules)
      );
    } catch {
      // Ignore storage errors
    }
  }, [spadesRules]);

  useEffect(() => {
    try {
      localStorage.setItem(
        'spadesnight_rules_euchre',
        JSON.stringify(euchreRules)
      );
    } catch {
      // Ignore storage errors
    }
  }, [euchreRules]);
  const [sfxMuted, setSfxMuted] = useState(false);
  const [showLastTrickModal, setShowLastTrickModal] = useState(false);
  const [showScoreSheetModal, setShowScoreSheetModal] = useState(false);
  const [camMenuOpen, setCamMenuOpen] = useState(false);
  const [micMenuOpen, setMicMenuOpen] = useState(false);
  const [soundboardVolume, setSoundboardVolume] = useState(0.8);
  const [soundboardMuted, setSoundboardMuted] = useState(false);

  useEffect(() => {
    setMediaAlertVolume(soundboardVolume);
    setSoundboardMasterVolume(soundboardVolume);
  }, [soundboardVolume]);

  useEffect(() => {
    setMediaAlertMuted(soundboardMuted);
    setSoundboardMasterMuted(soundboardMuted);
  }, [soundboardMuted]);
  const [lastSbEvent, setLastSbEvent] = useState<string | null>(null);
  const [nudgedSeat, setNudgedSeat] = useState<number | null>(null);
  const [fullScreenNudge, setFullScreenNudge] = useState(false);
  const nudgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [trainActive, setTrainActive] = useState(false);
  const bagTrainHandRef = useRef<number | null>(null);
  const trainTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [breakTimeActive, setBreakTimeActive] = useState(false);
  const [breakTimeBy, setBreakTimeBy] = useState<string | null>(null);
  const [breakVideoEnded, setBreakVideoEnded] = useState(false);
  const breakVideoRef = useRef<HTMLVideoElement | null>(null);
  const [activeVideoPopup, setActiveVideoPopup] = useState<string | null>(null);
  const videoPopupRef = useRef<HTMLVideoElement | null>(null);
  const [mobileTab, setMobileTab] = useState<'table' | 'soundboard'>('table');
  const [inPersonMode, setInPersonMode] = useState(false);
  const stageWrapperRef = useRef<HTMLDivElement | null>(null);
  const [stageLayout, setStageLayout] = useState<{
    width: number;
    height: number;
    scale: number;
  } | null>(null);
  const [dismissedDisconnectSeats, setDismissedDisconnectSeats] = useState<
    Record<number, string>
  >({});
  const [goUnderSelected, setGoUnderSelected] = useState<Card[]>([]);
  const [goAloneChecked, setGoAloneChecked] = useState(false);
  const [hoveredRevealSeat, setHoveredRevealSeat] = useState<SeatIndex | null>(
    null
  );
  const [claimAnim, setClaimAnim] = useState<{
    seat: SeatIndex;
    count: number;
  } | null>(null);
  const lastClaimHandRef = useRef<number | null>(null);
  const claimTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [boobsPopups, setBoobsPopups] = useState<
    {
      id: number;
      top: number;
      left: number;
      fontFamily: string;
      fontSize: string;
      rotate: number;
      color: string;
    }[]
  >([]);
  const boobsTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const triggerBoobsPopups = () => {
    for (const t of boobsTimersRef.current) clearTimeout(t);
    boobsTimersRef.current = [];
    setBoobsPopups([]);

    const timestamps = [150, 1350, 2450, 3400, 4750, 6250, 7500];
    const fonts = [
      'Georgia, serif',
      '"Comic Sans MS", cursive',
      'Impact, sans-serif',
      '"Courier New", monospace',
      'system-ui, sans-serif',
      '"Trebuchet MS", sans-serif',
    ];
    const sizes = ['text-2xl', 'text-3xl', 'text-4xl', 'text-5xl', 'text-6xl'];
    const colors = [
      'text-pink-400',
      'text-amber-300',
      'text-emerald-300',
      'text-sky-300',
      'text-rose-400',
      'text-fuchsia-300',
    ];

    for (const ms of timestamps) {
      const showTimer = setTimeout(() => {
        const id = Date.now() + Math.random();
        const popup = {
          id,
          top: 12 + Math.random() * 70,
          left: 10 + Math.random() * 72,
          fontFamily: fonts[Math.floor(Math.random() * fonts.length)],
          fontSize: sizes[Math.floor(Math.random() * sizes.length)],
          rotate: Math.round(Math.random() * 36 - 18),
          color: colors[Math.floor(Math.random() * colors.length)],
        };
        setBoobsPopups((prev) => [...prev, popup]);
      }, ms);
      boobsTimersRef.current.push(showTimer);
    }

    const fallbackTimer = setTimeout(() => {
      setBoobsPopups([]);
    }, 9000);
    boobsTimersRef.current.push(fallbackTimer);
  };

  useEffect(() => {
    setBreakTimeHandler((active, byDisplayName) => {
      setBreakTimeActive(active);
      setBreakTimeBy(active ? byDisplayName : null);
      if (active) setBreakVideoEnded(false);
    });
    return () => setBreakTimeHandler(null);
  }, [setBreakTimeHandler]);

  useEffect(() => {
    const vid = breakVideoRef.current;
    if (!vid) return;
    vid.volume = soundboardMuted ? 0 : soundboardVolume;
    vid.muted = soundboardMuted;
  }, [soundboardVolume, soundboardMuted, breakTimeActive]);

  useEffect(() => {
    const vid = videoPopupRef.current;
    if (!vid) return;
    vid.volume = soundboardMuted ? 0 : soundboardVolume;
    vid.muted = soundboardMuted;
  }, [soundboardVolume, soundboardMuted, activeVideoPopup]);

  useEffect(() => {
    setSoundboardHandler((clipId, _fromUserId, callerName) => {
      const [baseId, variantStr] = clipId.split(':');
      const clip = SOUNDBOARD_CLIPS.find((c) => c.id === baseId);
      if (clip?.kind === 'video') {
        const list = clip.filenames;
        const idx = variantStr !== undefined ? Number(variantStr) : 0;
        const chosen =
          list && list.length > 0
            ? list[((Number.isFinite(idx) ? idx : 0) % list.length + list.length) % list.length]
            : clip.filename;
        setActiveVideoPopup(
          `/media/${chosen.split('/').map(encodeURIComponent).join('/')}`
        );
      } else {
        if (baseId === 'boobs') {
          triggerBoobsPopups();
        }
        playSoundboardClip(
          baseId,
          soundboardVolume,
          soundboardMuted,
          baseId === 'boobs'
            ? () => {
                for (const t of boobsTimersRef.current) clearTimeout(t);
                boobsTimersRef.current = [];
                setBoobsPopups([]);
              }
            : undefined
        );
      }
      setLastSbEvent(`${callerName}: ${clip?.label ?? baseId}`);
    });
    return () => setSoundboardHandler(null);
  }, [setSoundboardHandler, soundboardVolume, soundboardMuted]);

  useEffect(() => {
    setNudgeHandler((targetSeat) => {
      playMediaClip('468443__breviceps__squeaky-toy-1.wav');
      if (nudgeTimerRef.current) clearTimeout(nudgeTimerRef.current);

      if (targetSeat === roomState?.mySeat) {
        setFullScreenNudge(true);
        setNudgedSeat(null);
      } else {
        setFullScreenNudge(false);
        setNudgedSeat(targetSeat);
      }

      nudgeTimerRef.current = setTimeout(() => {
        setFullScreenNudge(false);
        setNudgedSeat(null);
        nudgeTimerRef.current = null;
      }, 1000);
    });
    return () => setNudgeHandler(null);
  }, [setNudgeHandler, roomState?.mySeat]);

  useEffect(() => {
    return () => {
      if (nudgeTimerRef.current) clearTimeout(nudgeTimerRef.current);
      if (trainTimerRef.current) clearTimeout(trainTimerRef.current);
      if (claimTimerRef.current) clearTimeout(claimTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const el = stageWrapperRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (window.innerWidth < 1024 || w === 0 || h === 0) {
        setStageLayout(null);
      } else {
        const STAGE_W = 1440;
        const STAGE_H = 1040;
        const scale = Math.min(w / STAGE_W, h / STAGE_H);
        setStageLayout({
          width: Math.ceil(w / scale),
          height: Math.ceil(h / scale),
          scale,
        });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener('resize', update);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [roomState?.status]);

  const game = roomState?.gameState ?? null;

  useEffect(() => {
    if (!roomState) {
      setDismissedDisconnectSeats({});
      return;
    }
    setDismissedDisconnectSeats((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const s of roomState.seats) {
        if (next[s.seat] && (s.connected || s.isBot || !s.userId)) {
          delete next[s.seat];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [roomState]);
  const nsTeamName = `${roomState?.seats[0]?.displayName ?? 'Player 1'} & ${roomState?.seats[2]?.displayName ?? 'Player 3'}`;
  const ewTeamName = `${roomState?.seats[1]?.displayName ?? 'Player 2'} & ${roomState?.seats[3]?.displayName ?? 'Player 4'}`;
  const isMyTurn = game ? game.currentTurn === roomState?.mySeat : false;
  const {
    localStream,
    remoteStreams,
    camEnabled,
    micEnabled,
    mediaError,
    videoDevices,
    audioDevices,
    selectedVideoDeviceId,
    selectedAudioDeviceId,
    toggleCam,
    toggleMic,
    selectVideoDevice,
    selectAudioDevice,
    refreshDevices,
  } = useWebRTC(roomState, session?.userId ?? null);

  const [displayedTrick, setDisplayedTrick] = useState<CompletedTrick | null>(null);
  const [isSweeping, setIsSweeping] = useState(false);
  const lastSeenTrickKeyRef = useRef<string | null>(null);
  const lastHandNumberRef = useRef<number | null>(null);
  const lastTrickCountRef = useRef<number>(0);
  const trumpSmashHandRef = useRef<number | null>(null);
  const bidSoundHandRef = useRef<number | null>(null);
  const prevBidsRef = useRef<(number | null)[]>([null, null, null, null]);
  const prevTeam10Ref = useRef<{ NS: boolean; EW: boolean }>({
    NS: false,
    EW: false,
  });
  const prevBidsHandRef = useRef<number | null>(null);
  const prevIsMyTurnRef = useRef<boolean>(false);
  const [redAlertActive, setRedAlertActive] = useState(false);
  const redAlertTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [postBidPause, setPostBidPause] = useState(false);
  const prevPhaseRef = useRef<string | null>(null);
  const [pickingUpCard, setPickingUpCard] = useState<{
    card: Card;
    dealerPos: 'south' | 'west' | 'north' | 'east';
  } | null>(null);
  const pickupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const prev = prevPhaseRef.current;
    const curr = game?.phase ?? null;
    prevPhaseRef.current = curr;

    if (
      game?.gameType === 'euchre' &&
      prev === 'CALL_TRUMP_R1' &&
      curr === 'DEALER_DISCARD'
    ) {
      const vSeat = roomState?.mySeat ?? 2;
      setPickingUpCard({
        card: game.turnedUpCard,
        dealerPos: getRelativePosition(vSeat, game.dealer),
      });
      if (pickupTimerRef.current) clearTimeout(pickupTimerRef.current);
      pickupTimerRef.current = setTimeout(() => {
        setPickingUpCard(null);
        pickupTimerRef.current = null;
      }, 520);
    }

    if (
      curr === 'PLAYING' &&
      prev !== null &&
      prev !== 'PLAYING'
    ) {
      setPostBidPause(true);
      const t = setTimeout(() => setPostBidPause(false), 1000);
      return () => clearTimeout(t);
    }
    if (curr !== 'PLAYING') {
      setPostBidPause(false);
    }
    if (curr !== 'GO_UNDER_DISCARD') {
      setGoUnderSelected([]);
    }
    if (curr !== 'CALL_TRUMP_R1' && curr !== 'CALL_TRUMP_R2') {
      setGoAloneChecked(false);
    }
  }, [game?.phase]);

  useEffect(() => {
    return () => {
      if (redAlertTimerRef.current) clearTimeout(redAlertTimerRef.current);
    };
  }, []);

  // Small beep when it becomes the player's turn
  useEffect(() => {
    const activePhase =
      game &&
      game.phase !== 'HAND_COMPLETE' &&
      game.phase !== 'GAME_OVER';
    const nowMyTurn = Boolean(activePhase && isMyTurn);
    if (nowMyTurn && !prevIsMyTurnRef.current) {
      playTurnBeep();
    }
    prevIsMyTurnRef.current = nowMyTurn;
  }, [game?.phase, isMyTurn]);

  // Red alert sound + screen flash when any player bids Nil or a team totals 10
  useEffect(() => {
    if (!game || game.gameType !== 'spades') {
      prevBidsHandRef.current = null;
      prevBidsRef.current = [null, null, null, null];
      prevTeam10Ref.current = { NS: false, EW: false };
      return;
    }
    if (prevBidsHandRef.current !== game.handNumber) {
      prevBidsHandRef.current = game.handNumber;
      prevBidsRef.current = [null, null, null, null];
      prevTeam10Ref.current = { NS: false, EW: false };
    }

    const someoneJustBidNil = game.bids.some(
      (b, idx) => b === 0 && prevBidsRef.current[idx] !== 0
    );
    prevBidsRef.current = [...game.bids];

    const nsBoth =
      game.bids[0] !== null &&
      game.bids[2] !== null &&
      game.bids[0] > 0 &&
      game.bids[2] > 0 &&
      game.bids[0] + game.bids[2] === 10;
    const ewBoth =
      game.bids[1] !== null &&
      game.bids[3] !== null &&
      game.bids[1] > 0 &&
      game.bids[3] > 0 &&
      game.bids[1] + game.bids[3] === 10;

    const teamJustHit10 =
      (nsBoth && !prevTeam10Ref.current.NS) ||
      (ewBoth && !prevTeam10Ref.current.EW);
    prevTeam10Ref.current = { NS: nsBoth, EW: ewBoth };

    if (someoneJustBidNil || teamJustHit10) {
      setRedAlertActive(true);
      if (redAlertTimerRef.current) clearTimeout(redAlertTimerRef.current);
      // Safety fallback in case audio event doesn't fire, otherwise cleared on audio 'ended'
      redAlertTimerRef.current = setTimeout(() => {
        setRedAlertActive(false);
        redAlertTimerRef.current = null;
      }, 6000);
      playMediaClip('Red Alert-SoundBible.com-108009997.wav', undefined, () => {
        if (redAlertTimerRef.current) {
          clearTimeout(redAlertTimerRef.current);
          redAlertTimerRef.current = null;
        }
        setRedAlertActive(false);
      });
    }
  }, [game]);

  useEffect(() => {
    if (!game?.revealedStartingHands) {
      setHoveredRevealSeat(null);
    }
  }, [game?.revealedStartingHands]);

  const triggerBagTrain = () => {
    setTrainActive(true);
    if (trainTimerRef.current) clearTimeout(trainTimerRef.current);
    trainTimerRef.current = setTimeout(() => {
      setTrainActive(false);
      trainTimerRef.current = null;
    }, 10500);
    playMediaClip('mountain.mp3', undefined, () => {
      if (trainTimerRef.current) {
        clearTimeout(trainTimerRef.current);
        trainTimerRef.current = null;
      }
      setTrainActive(false);
    });
  };

  useEffect(() => {
    if (!game?.lastClaim) {
      if (!game) lastClaimHandRef.current = null;
      return;
    }
    if (lastClaimHandRef.current === game.handNumber) return;
    lastClaimHandRef.current = game.handNumber;

    playTrickSweep();
    setClaimAnim(game.lastClaim);
    if (claimTimerRef.current) clearTimeout(claimTimerRef.current);
    claimTimerRef.current = setTimeout(() => {
      setClaimAnim(null);
      claimTimerRef.current = null;
    }, 900);
  }, [game]);

  useEffect(() => {
    if (!game?.revealedStartingHands) {
      setHoveredRevealSeat(null);
    }
  }, [game?.revealedStartingHands]);

  // Bag-out event: play mountain.mp3 + train traversing screen when a team hits 10+ bags
  useEffect(() => {
    if (!game || game.gameType !== 'spades') {
      bagTrainHandRef.current = null;
      return;
    }
    const summary = game.lastHandSummary;
    if (!summary) return;
    if (bagTrainHandRef.current === summary.handNumber) return;

    if (summary.bagPenaltyTriggered.NS || summary.bagPenaltyTriggered.EW) {
      bagTrainHandRef.current = summary.handNumber;
      triggerBagTrain();
    }
  }, [game]);

  useEffect(() => {
    if (!game?.revealedStartingHands) {
      setHoveredRevealSeat(null);
    }
  }, [game?.revealedStartingHands]);

  // Play Boo (11), Sad Trombone (12), or Fanfare (13) when all Spades bids are placed
  useEffect(() => {
    if (!game || game.gameType !== 'spades') {
      bidSoundHandRef.current = null;
      return;
    }
    if (bidSoundHandRef.current === game.handNumber) return;
    if (!game.bids.every((b) => b !== null)) return;

    bidSoundHandRef.current = game.handNumber;
    const totalBid = game.bids.reduce<number>((sum, b) => sum + (b ?? 0), 0);
    if (totalBid === 11) {
      playMediaClip('boo.ogg');
    } else if (totalBid === 12) {
      playMediaClip('175409__kirbydx__wah-wah-sad-trombone.wav');
    } else if (totalBid === 13) {
      playMediaClip('Fanfare.ogg');
    }
  }, [game]);

  useEffect(() => {
    if (!game?.revealedStartingHands) {
      setHoveredRevealSeat(null);
    }
  }, [game?.revealedStartingHands]);

  // Play VaseSmash the first time a trump card is played in a hand
  useEffect(() => {
    if (!game) {
      trumpSmashHandRef.current = null;
      return;
    }
    if (trumpSmashHandRef.current === game.handNumber) return;

    if (game.gameType === 'spades') {
      if (game.spadesBroken) {
        trumpSmashHandRef.current = game.handNumber;
        playVaseSmash();
      }
    } else if (game.trumpSuit) {
      const cardsInPlay =
        game.currentTrick.length > 0
          ? game.currentTrick
          : (game.lastCompletedTrick?.cards ?? []);
      const hasTrump = cardsInPlay.some(
        (p) => getEffectiveSuit(p.card, game.trumpSuit!) === game.trumpSuit
      );
      if (hasTrump) {
        trumpSmashHandRef.current = game.handNumber;
        playVaseSmash();
      }
    }
  }, [game]);

  useEffect(() => {
    if (!game?.revealedStartingHands) {
      setHoveredRevealSeat(null);
    }
  }, [game?.revealedStartingHands]);

  // Shuffle & deal sound when a new hand begins
  useEffect(() => {
    if (!game) {
      lastHandNumberRef.current = null;
      lastTrickCountRef.current = 0;
      return;
    }
    if (lastHandNumberRef.current !== game.handNumber) {
      lastHandNumberRef.current = game.handNumber;
      lastTrickCountRef.current = 0;
      playCardShuffle();
      playCardDeal(game.myHand.length, 0.35);
    }
  }, [game?.handNumber, game?.myHand.length]);

  // Card play sound whenever a card is added to the trick
  useEffect(() => {
    if (!game) return;
    const count = game.currentTrick.length;
    if (count > lastTrickCountRef.current) {
      playCardPlay();
    }
    lastTrickCountRef.current = count;
  }, [game?.currentTrick.length]);

  useEffect(() => {
    if (!game) {
      setDisplayedTrick(null);
      setIsSweeping(false);
      lastSeenTrickKeyRef.current = null;
      return;
    }

    if (game.currentTrick.length > 0) {
      setDisplayedTrick(null);
      setIsSweeping(false);
      return;
    }

    const completed = game.lastCompletedTrick;
    if (!completed) return;

    const key = `${game.handNumber}-${completed.trickNumber}`;
    if (lastSeenTrickKeyRef.current === key) return;
    lastSeenTrickKeyRef.current = key;

    playCardPlay();
    setDisplayedTrick(completed);
    setIsSweeping(false);

    const pauseTimer = setTimeout(() => {
      setIsSweeping(true);
      playTrickSweep();
    }, 850);

    const clearTimer = setTimeout(() => {
      setDisplayedTrick(null);
      setIsSweeping(false);
    }, 1350);

    return () => {
      clearTimeout(pauseTimer);
      clearTimeout(clearTimer);
    };
  }, [game]);

  useEffect(() => {
    if (!game?.revealedStartingHands) {
      setHoveredRevealSeat(null);
    }
  }, [game?.revealedStartingHands]);

  const legalCards = useMemo<Card[]>(() => {
    if (!game || !isMyTurn) return [];
    if (game.gameType === 'spades') {
      if (game.phase !== 'PLAYING') return [];
      if (game.currentTrick.length === 0) {
        if (game.rules.canLeadSpadesAnytime || game.spadesBroken) {
          return game.myHand;
        }
        const nonSpades = game.myHand.filter((c) => c.suit !== 'spades');
        return nonSpades.length > 0 ? nonSpades : game.myHand;
      }
      const leadSuit = game.currentTrick[0].card.suit;
      const matching = game.myHand.filter((c) => c.suit === leadSuit);
      return matching.length > 0 ? matching : game.myHand;
    }
    if (game.phase === 'DEALER_DISCARD' || game.phase === 'GO_UNDER_DISCARD') {
      return game.myHand;
    }
    if (game.phase !== 'PLAYING' || (!game.trumpSuit && !game.isNoTrump)) {
      return [];
    }
    if (game.currentTrick.length === 0) return game.myHand;
    const leadSuit = game.isNoTrump
      ? game.currentTrick[0].card.suit
      : getEffectiveSuit(game.currentTrick[0].card, game.trumpSuit!);
    const matching = game.myHand.filter((c) =>
      game.isNoTrump
        ? c.suit === leadSuit
        : getEffectiveSuit(c, game.trumpSuit!) === leadSuit
    );
    return matching.length > 0 ? matching : game.myHand;
  }, [game, isMyTurn]);

  useEffect(() => {
    preloadAllCardImages();
    const match = window.location.pathname.match(/^\/room\/([A-Za-z0-9]+)$/);
    if (match) {
      const code = match[1].toUpperCase();
      setJoinCode(code);
      if (
        session &&
        localStorage.getItem(`spadesnight_reconnect_${code}`)
      ) {
        connectToRoom(code, session);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCreateRoom = async () => {
    const name = displayName.trim() || 'Player';
    const user =
      session && session.displayName === name
        ? session
        : await initSession(name);
    const rules = gameType === 'spades' ? spadesRules : euchreRules;
    const res = await fetch('/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hostUserId: user.userId, gameType, rules }),
    });
    const data = (await res.json()) as { roomCode: string };
    window.history.pushState({}, '', `/room/${data.roomCode}`);
    connectToRoom(data.roomCode, user);
  };

  const refreshOpenRooms = useCallback(async () => {
    setLoadingRooms(true);
    try {
      const res = await fetch('/api/rooms');
      if (!res.ok) return;
      const data = (await res.json()) as {
        rooms?: Array<{
          roomCode: string;
          gameType: 'spades' | 'euchre';
          status: 'LOBBY' | 'IN_GAME';
          seatedCount: number;
          openSeats: number;
          players: string[];
        }>;
      };
      if (Array.isArray(data.rooms)) {
        setOpenRooms(data.rooms);
      }
    } catch {
      // Ignore transient network errors while polling lobbies
    } finally {
      setLoadingRooms(false);
    }
  }, []);

  useEffect(() => {
    if (roomState) return;
    void refreshOpenRooms();
    const timer = window.setInterval(() => {
      void refreshOpenRooms();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [roomState, refreshOpenRooms]);

  const joinRoomByCode = async (rawCode: string) => {
    const code = rawCode.trim().toUpperCase();
    if (!code) return;
    const name = displayName.trim() || 'Player';
    const user =
      session && session.displayName === name
        ? session
        : await initSession(name);
    window.history.pushState({}, '', `/room/${code}`);
    connectToRoom(code, user);
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    await joinRoomByCode(joinCode);
  };

  if (!roomState && inPersonMode) {
    const playLocalSoundboardClip = (clip: (typeof SOUNDBOARD_CLIPS)[number]) => {
      if (clip.id === 'event_nudge') {
        playMediaClip('468443__breviceps__squeaky-toy-1.wav');
        setFullScreenNudge(true);
        if (nudgeTimerRef.current) clearTimeout(nudgeTimerRef.current);
        nudgeTimerRef.current = setTimeout(() => {
          setFullScreenNudge(false);
        }, 1000);
        return;
      }
      if (clip.id === 'event_red_alert') {
        setRedAlertActive(true);
        if (redAlertTimerRef.current) clearTimeout(redAlertTimerRef.current);
        redAlertTimerRef.current = setTimeout(() => {
          setRedAlertActive(false);
          redAlertTimerRef.current = null;
        }, 6000);
        playMediaClip('Red Alert-SoundBible.com-108009997.wav', undefined, () => {
          if (redAlertTimerRef.current) {
            clearTimeout(redAlertTimerRef.current);
            redAlertTimerRef.current = null;
          }
          setRedAlertActive(false);
        });
        return;
      }
      if (clip.id === 'event_bag_out') {
        triggerBagTrain();
        return;
      }
      if (clip.id === 'event_break_time') {
        setBreakVideoEnded(false);
        setBreakTimeBy('In-Person');
        setBreakTimeActive(true);
        return;
      }

      if (clip.kind === 'video') {
        const chosen =
          clip.filenames && clip.filenames.length > 0
            ? clip.filenames[Math.floor(Math.random() * clip.filenames.length)]
            : clip.filename;
        setActiveVideoPopup(
          `/media/${chosen.split('/').map(encodeURIComponent).join('/')}`
        );
        return;
      }

      if (clip.id === 'boobs') {
        triggerBoobsPopups();
      }
      playSoundboardClip(
        clip.id,
        soundboardVolume,
        soundboardMuted,
        clip.id === 'boobs' ? () => setBoobsPopups([]) : undefined
      );
    };

    return (
      <div className="relative flex min-h-dvh flex-col bg-[radial-gradient(ellipse_at_center,_rgba(6,95,70,0.35)_0%,_rgba(2,44,34,0.28)_40%,_rgba(2,6,23,1)_85%)] p-3 text-slate-100 sm:p-6">
        {activeVideoPopup && (
          <div
            onClick={() => setActiveVideoPopup(null)}
            className="fixed inset-0 z-40 flex cursor-pointer items-center justify-center bg-black/50 p-4"
            title="Tap to dismiss"
          >
            <video
              key={activeVideoPopup}
              ref={videoPopupRef}
              src={activeVideoPopup}
              autoPlay
              playsInline
              onEnded={() => setActiveVideoPopup(null)}
              onError={() => setActiveVideoPopup(null)}
              className="max-h-[70vh] w-full max-w-xl rounded-2xl border-2 border-amber-400/70 bg-black shadow-[0_24px_70px_rgba(0,0,0,0.85)]"
            />
          </div>
        )}
        {redAlertActive && (
          <div className="animate-red-alert pointer-events-none fixed inset-0 z-30" />
        )}
        {fullScreenNudge && (
          <div className="pointer-events-none fixed inset-0 z-30 flex items-center justify-center bg-black/70">
            <img
              src="/media/HaHe.png"
              alt="Nudge!"
              className="h-screen w-screen object-contain"
            />
          </div>
        )}
        {trainActive && (
          <div className="pointer-events-none fixed inset-x-0 top-1/2 z-30 -translate-y-1/2 overflow-hidden">
            <div className="animate-train-traverse flex w-max flex-col items-center gap-2">
              <div className="rounded-xl border-2 border-amber-400/80 bg-slate-950/90 px-5 py-1.5 text-xl font-black tracking-widest text-amber-300 shadow-2xl sm:text-3xl">
                BAG OUT! -100
              </div>
            </div>
          </div>
        )}
        {boobsPopups.length > 0 && (
          <div className="pointer-events-none fixed inset-0 z-30 overflow-hidden">
            {boobsPopups.map((p) => (
              <span
                key={p.id}
                className={`absolute font-black drop-shadow-[0_6px_16px_rgba(0,0,0,0.9)] select-none ${p.fontSize} ${p.color}`}
                style={{
                  top: `${p.top}%`,
                  left: `${p.left}%`,
                  fontFamily: p.fontFamily,
                  transform: `rotate(${p.rotate}deg)`,
                }}
              >
                Boobs!
              </span>
            ))}
          </div>
        )}
        {breakTimeActive && (
          <div className="fixed inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-slate-950/90 p-4 backdrop-blur-sm">
            {!breakVideoEnded ? (
              <>
                <div className="text-sm font-bold text-amber-300">
                  Break Time
                </div>
                <video
                  ref={breakVideoRef}
                  src="/media/LetsAllGoToTheLobby.mp4"
                  autoPlay
                  playsInline
                  onEnded={() => setBreakVideoEnded(true)}
                  onError={() => setBreakVideoEnded(true)}
                  className="max-h-[70vh] w-full max-w-2xl rounded-2xl border-2 border-amber-400/60 bg-black shadow-2xl"
                />
              </>
            ) : (
              <div className="rounded-2xl border border-amber-400/40 bg-slate-900/90 px-8 py-6 text-center shadow-2xl">
                <div className="text-xl font-bold text-amber-300">
                  Break Time
                </div>
                <div className="mt-1 text-xs text-slate-400">
                  Table paused for a quick break
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                setBreakTimeActive(false);
                setBreakVideoEnded(false);
              }}
              className="cursor-pointer rounded-xl bg-amber-500 px-5 py-2 text-sm font-bold text-slate-950 shadow hover:bg-amber-400"
            >
              End Break
            </button>
          </div>
        )}

        <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-4 rounded-3xl border border-slate-700/80 bg-slate-900/90 p-4 shadow-[0_24px_60px_rgba(0,0,0,0.75)] ring-1 ring-white/10 backdrop-blur-md sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
            <div>
              <h1 className="text-xl font-bold text-emerald-400">
                In-Person Soundboard
              </h1>
              <p className="text-xs text-slate-400">
                Play table soundboard &amp; automated event clips locally at your physical table
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSoundboardMuted((m) => !m)}
                className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  soundboardMuted
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {soundboardMuted ? 'Muted' : 'Mute'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveVideoPopup(null);
                  setRedAlertActive(false);
                  setFullScreenNudge(false);
                  setTrainActive(false);
                  setBoobsPopups([]);
                  setBreakTimeActive(false);
                  setInPersonMode(false);
                }}
                className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-emerald-400/50 hover:bg-slate-700"
              >
                Main Lobby
              </button>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5">
            <span className="text-xs font-semibold text-slate-400">Volume</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={soundboardVolume}
              onChange={(e) => setSoundboardVolume(Number(e.target.value))}
              className="flex-1 accent-emerald-500"
            />
            <span className="w-9 text-right font-mono text-xs text-slate-300">
              {Math.round(soundboardVolume * 100)}%
            </span>
          </div>

          <div>
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-amber-300">
              Automated Event Sounds
            </h2>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {EVENT_SOUNDBOARD_CLIPS.map((clip) => (
                <button
                  key={clip.id}
                  type="button"
                  onClick={() => playLocalSoundboardClip(clip)}
                  className="cursor-pointer rounded-xl border border-amber-500/35 bg-amber-950/30 px-3 py-3 text-center text-xs font-bold text-amber-200 shadow transition hover:border-amber-400 hover:bg-amber-900/40 active:scale-95"
                >
                  {clip.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-emerald-400">
              Soundboard Clips
            </h2>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {SOUNDBOARD_CLIPS.map((clip) => (
                <button
                  key={clip.id}
                  type="button"
                  onClick={() => playLocalSoundboardClip(clip)}
                  className="cursor-pointer rounded-xl border border-slate-700/80 bg-slate-800/90 px-3 py-3 text-center text-xs font-semibold text-slate-100 shadow transition hover:border-emerald-400/60 hover:bg-slate-700 active:scale-95"
                >
                  {clip.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!roomState) {
    return (
      <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[radial-gradient(ellipse_at_center,_rgba(6,95,70,0.42)_0%,_rgba(2,44,34,0.35)_40%,_rgba(2,6,23,1)_80%)] p-4">
        {/* Subtle background suit watermark */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-[0.035] select-none">
          <span className="text-[28rem] leading-none text-amber-200">♠</span>
        </div>

        <div className="relative w-full max-w-md rounded-3xl border border-amber-400/20 bg-slate-900/90 p-7 shadow-[0_28px_70px_rgba(0,0,0,0.8)] ring-1 ring-white/10 backdrop-blur-md">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-2xl text-emerald-400 shadow-[0_0_20px_rgba(52,211,153,0.3)] ring-1 ring-emerald-400/35">
                ♠
              </span>
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-emerald-400">
                  SpadesNight
                </h1>
                <p className="text-xs text-slate-400">
                  Private 4-player Spades &amp; Euchre tables
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setInPersonMode(true)}
                className="cursor-pointer rounded-xl border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-300 shadow transition hover:border-amber-400 hover:bg-amber-500/25"
              >
                In-Person Soundboard
              </button>
              <button
                type="button"
                onClick={() => setShowProfileModal(true)}
                className="cursor-pointer rounded-xl border border-slate-700 bg-slate-800/90 px-3 py-1.5 text-xs font-semibold text-emerald-300 shadow transition hover:border-emerald-400/60 hover:bg-slate-700"
              >
                Profile &amp; Stats
              </button>
            </div>
          </div>

          {mediaError && (
        <div className="mt-2 rounded-lg bg-amber-950/70 px-3 py-1.5 text-xs text-amber-200">
          {mediaError}
        </div>
      )}

      {error && (
            <div className="mt-4 flex items-center justify-between rounded-lg bg-rose-950/70 px-3 py-2 text-sm text-rose-200">
              <span>{error}</span>
              <button onClick={clearError} className="text-xs underline">
                Dismiss
              </button>
            </div>
          )}

          <div className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Your Name
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Enter nickname"
                className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-slate-950/90 px-3.5 py-2.5 text-sm shadow-inner outline-none transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/20"
              />
            </div>

            <div className="rounded-2xl border border-slate-700/70 bg-slate-950/75 p-4 shadow-[0_10px_24px_rgba(0,0,0,0.45)]">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Create Private Room
              </div>
              <div className="mt-2.5 flex gap-2">
                {(['spades', 'euchre'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGameType(g)}
                    className={`flex-1 cursor-pointer rounded-xl py-2 text-sm font-semibold capitalize transition ${
                      gameType === g
                        ? 'bg-emerald-600 text-white shadow-[0_4px_14px_rgba(16,185,129,0.35)] ring-1 ring-emerald-400/40'
                        : 'bg-slate-800/90 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setRulesExpanded((e) => !e)}
                className="mt-3 flex w-full cursor-pointer items-center justify-between rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:border-slate-700 hover:text-emerald-300"
              >
                <span>House Rules ({gameType === 'spades' ? 'Spades' : 'Euchre'})</span>
                <span>{rulesExpanded ? '▴' : '▾'}</span>
              </button>

              {rulesExpanded && gameType === 'spades' && (
                <div className="mt-2.5 space-y-2.5 rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs text-slate-200">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-slate-400">Target Score</span>
                      <select
                        value={spadesRules.targetScore}
                        onChange={(e) =>
                          setSpadesRules({
                            ...spadesRules,
                            targetScore: Number(e.target.value),
                          })
                        }
                        className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs outline-none focus:border-emerald-500"
                      >
                        <option value={300}>300</option>
                        <option value={500}>500</option>
                        <option value={750}>750</option>
                        <option value={1000}>1000</option>
                      </select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-slate-400">Variant</span>
                      <select
                        value={spadesRules.variant}
                        onChange={(e) =>
                          setSpadesRules({
                            ...spadesRules,
                            variant: e.target.value as SpadesRulesConfig['variant'],
                          })
                        }
                        className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs outline-none focus:border-emerald-500"
                      >
                        <option value="standard">Standard</option>
                        <option value="suicide">Suicide</option>
                        <option value="mirror">Mirror</option>
                        <option value="whiz">Whiz</option>
                      </select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-slate-400">Nil Points</span>
                      <select
                        value={spadesRules.nilPoints}
                        onChange={(e) =>
                          setSpadesRules({
                            ...spadesRules,
                            nilPoints: Number(e.target.value),
                          })
                        }
                        className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs outline-none focus:border-emerald-500"
                      >
                        <option value={50}>50</option>
                        <option value={100}>100</option>
                        <option value={200}>200</option>
                      </select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-slate-400">Bag Limit / Penalty</span>
                      <select
                        value={`${spadesRules.bagLimit}-${spadesRules.bagPenalty}`}
                        onChange={(e) => {
                          const [lim, pen] = e.target.value.split('-').map(Number);
                          setSpadesRules({
                            ...spadesRules,
                            bagLimit: lim,
                            bagPenalty: pen,
                          });
                        }}
                        className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs outline-none focus:border-emerald-500"
                      >
                        <option value="10-100">10 bags (-100)</option>
                        <option value="5-50">5 bags (-50)</option>
                        <option value="10-50">10 bags (-50)</option>
                      </select>
                    </label>
                  </div>

                  <label className="flex items-center justify-between gap-2">
                    <span>Blind Nil (+{spadesRules.blindNilPoints})</span>
                    <select
                      value={spadesRules.allowBlindNil}
                      onChange={(e) =>
                        setSpadesRules({
                          ...spadesRules,
                          allowBlindNil: e.target
                            .value as SpadesRulesConfig['allowBlindNil'],
                        })
                      }
                      className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs outline-none focus:border-emerald-500"
                    >
                      <option value="anytime">Anytime</option>
                      <option value="behind200">Losing by 200+</option>
                      <option value="never">Disabled</option>
                    </select>
                  </label>
                  <label className="flex cursor-pointer items-center justify-between">
                    <span>Can Lead Spades Anytime</span>
                    <input
                      type="checkbox"
                      checked={spadesRules.canLeadSpadesAnytime}
                      onChange={(e) =>
                        setSpadesRules({
                          ...spadesRules,
                          canLeadSpadesAnytime: e.target.checked,
                        })
                      }
                      className="accent-emerald-500"
                    />
                  </label>
                </div>
              )}

              {rulesExpanded && gameType === 'euchre' && (
                <div className="mt-2.5 space-y-2.5 rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs text-slate-200">
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-slate-400">Target Score</span>
                    <select
                      value={euchreRules.targetScore}
                      onChange={(e) =>
                        setEuchreRules({
                          ...euchreRules,
                          targetScore: Number(e.target.value),
                        })
                      }
                      className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs outline-none focus:border-emerald-500"
                    >
                      <option value={5}>5</option>
                      <option value={10}>10</option>
                      <option value={15}>15</option>
                    </select>
                  </label>

                  <label className="flex cursor-pointer items-center justify-between">
                    <span>Stick the Dealer</span>
                    <input
                      type="checkbox"
                      checked={euchreRules.stickTheDealer}
                      onChange={(e) =>
                        setEuchreRules({
                          ...euchreRules,
                          stickTheDealer: e.target.checked,
                        })
                      }
                      className="accent-emerald-500"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between">
                    <span>Allow Going Alone</span>
                    <input
                      type="checkbox"
                      checked={euchreRules.allowGoingAlone}
                      onChange={(e) =>
                        setEuchreRules({
                          ...euchreRules,
                          allowGoingAlone: e.target.checked,
                        })
                      }
                      className="accent-emerald-500"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between">
                    <span>Allow Going Under (3+ 9s/10s)</span>
                    <input
                      type="checkbox"
                      checked={euchreRules.allowGoingUnder}
                      onChange={(e) =>
                        setEuchreRules({
                          ...euchreRules,
                          allowGoingUnder: e.target.checked,
                        })
                      }
                      className="accent-emerald-500"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between">
                    <span>Allow No Trump (Round 2)</span>
                    <input
                      type="checkbox"
                      checked={euchreRules.allowNoTrump}
                      onChange={(e) =>
                        setEuchreRules({
                          ...euchreRules,
                          allowNoTrump: e.target.checked,
                        })
                      }
                      className="accent-emerald-500"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between">
                    <span>Canadian Loner</span>
                    <input
                      type="checkbox"
                      checked={euchreRules.canadianLoner}
                      onChange={(e) =>
                        setEuchreRules({
                          ...euchreRules,
                          canadianLoner: e.target.checked,
                        })
                      }
                      className="accent-emerald-500"
                    />
                  </label>
                </div>
              )}

              <button
                type="button"
                onClick={handleCreateRoom}
                className="mt-3 w-full cursor-pointer rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 py-2.5 text-sm font-bold text-slate-950 shadow-[0_8px_22px_rgba(16,185,129,0.35)] transition hover:brightness-110 active:scale-[0.99]"
              >
                Create Room
              </button>
            </div>

            <form
              onSubmit={handleJoinRoom}
              className="rounded-2xl border border-slate-700/70 bg-slate-950/75 p-4 shadow-[0_10px_24px_rgba(0,0,0,0.45)]"
            >
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Join by Room Code
              </div>
              <div className="mt-2.5 flex gap-2">
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="ABC123"
                  maxLength={6}
                  className="flex-1 rounded-xl border border-slate-700/80 bg-slate-950/90 px-3.5 py-2 text-sm uppercase tracking-widest shadow-inner outline-none transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/20"
                />
                <button
                  type="submit"
                  className="cursor-pointer rounded-xl bg-slate-700 px-5 py-2 text-sm font-semibold shadow transition hover:bg-slate-600 active:scale-95"
                >
                  Join
                </button>
              </div>
            </form>

            <div className="rounded-2xl border border-slate-700/70 bg-slate-950/75 p-4 shadow-[0_10px_24px_rgba(0,0,0,0.45)]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Open Lobbies
                </span>
                <button
                  type="button"
                  onClick={() => void refreshOpenRooms()}
                  disabled={loadingRooms}
                  className="cursor-pointer text-[11px] font-medium text-emerald-400 hover:text-emerald-300 disabled:opacity-50"
                >
                  {loadingRooms ? 'Refreshing...' : 'Refresh'}
                </button>
              </div>
              {openRooms.length === 0 ? (
                <p className="mt-2.5 text-xs text-slate-500">
                  No active lobbies right now. Create one above!
                </p>
              ) : (
                <div className="mt-2.5 max-h-48 space-y-2 overflow-y-auto pr-1">
                  {openRooms.map((room) => (
                    <div
                      key={room.roomCode}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold tracking-wider text-emerald-300">
                            {room.roomCode}
                          </span>
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-300">
                            {room.gameType}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            {room.seatedCount}/4
                            {room.status === 'IN_GAME' ? ' • In Game' : ''}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-slate-400">
                          {room.players.length > 0
                            ? room.players.join(', ')
                            : 'Empty table'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void joinRoomByCode(room.roomCode)}
                        className="shrink-0 cursor-pointer rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow transition hover:bg-emerald-500 active:scale-95"
                      >
                        Join
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {showProfileModal && (
          <ProfileModal
            session={session}
            displayNameInput={displayName}
            onEnsureSession={() =>
              initSession(displayName.trim() || 'Player')
            }
            onLinkProfileCode={linkProfileCode}
            onUpdateDisplayName={updateDisplayName}
            onUpdatePreferences={updatePreferences}
            onUploadCustomCardBack={uploadCustomCardBack}
            onOpenGameStats={(g) =>
              setActiveGameStats({ id: g.id, record: g })
            }
            onClose={() => setShowProfileModal(false)}
          />
        )}
        {activeGameStats && (
          <GameStatsModal
            gameId={activeGameStats.id}
            initialGame={activeGameStats.record}
            onClose={() => setActiveGameStats(null)}
          />
        )}
      </div>
    );
  }

  const isHost = session?.userId === roomState.hostUserId;
  const viewerSeat: SeatIndex = roomState.mySeat ?? 2;
  const inviteUrl = `${window.location.origin}/room/${roomState.roomCode}`;

  const seatByRelative = (pos: 'south' | 'west' | 'north' | 'east') => {
    return roomState.seats.find(
      (s) => getRelativePosition(viewerSeat, s.seat) === pos
    )!;
  };

  const trainBannerContent = (
    <div className="animate-train-traverse flex w-max flex-col items-center gap-2">
      <div className="rounded-xl border-2 border-amber-400/80 bg-slate-950/90 px-5 py-1.5 text-xl font-black tracking-widest text-amber-300 shadow-2xl sm:text-3xl">
        BAG OUT! -100
      </div>
      {/* Old Steam Locomotive + Coal Tender SVG */}
      <svg
        viewBox="0 0 460 150"
        className="h-36 w-[30rem] drop-shadow-[0_16px_28px_rgba(0,0,0,0.85)] sm:h-48 sm:w-[40rem]"
      >
        {/* Steam puffs */}
        <circle cx="345" cy="18" r="11" fill="#e2e8f0" opacity="0.75" />
        <circle cx="322" cy="14" r="14" fill="#cbd5e1" opacity="0.6" />
        <circle cx="294" cy="12" r="16" fill="#94a3b8" opacity="0.45" />

        {/* Coal Tender (left, trailing behind locomotive) */}
        <rect x="20" y="55" width="120" height="55" rx="6" fill="#1e293b" stroke="#f59e0b" strokeWidth="2.5" />
        <path d="M26 55 Q45 35 70 42 Q95 30 134 55 Z" fill="#0f172a" />
        <rect x="16" y="108" width="128" height="10" rx="3" fill="#475569" />
        {/* Tender wheels */}
        <circle cx="48" cy="126" r="14" fill="#334155" stroke="#f59e0b" strokeWidth="3" />
        <circle cx="48" cy="126" r="4" fill="#fbbf24" />
        <circle cx="112" cy="126" r="14" fill="#334155" stroke="#f59e0b" strokeWidth="3" />
        <circle cx="112" cy="126" r="4" fill="#fbbf24" />

        {/* Coupling bar */}
        <rect x="140" y="96" width="22" height="8" fill="#64748b" />

        {/* Locomotive Cab */}
        <rect x="162" y="34" width="68" height="76" rx="4" fill="#7f1d1d" stroke="#f59e0b" strokeWidth="2.5" />
        <path d="M156 34 L236 34 L230 24 L162 24 Z" fill="#0f172a" stroke="#f59e0b" strokeWidth="2" />
        <rect x="176" y="46" width="38" height="24" rx="3" fill="#bae6fd" stroke="#f59e0b" strokeWidth="2" />

        {/* Boiler */}
        <rect x="230" y="48" width="145" height="58" rx="8" fill="#1e293b" stroke="#f59e0b" strokeWidth="2.5" />
        {/* Brass boiler bands */}
        <rect x="265" y="48" width="5" height="58" fill="#fbbf24" />
        <rect x="315" y="48" width="5" height="58" fill="#fbbf24" />
        {/* Steam dome */}
        <path d="M278 48 Q290 26 302 48 Z" fill="#b45309" stroke="#fbbf24" strokeWidth="2" />
        {/* Smokestack */}
        <path d="M342 48 L336 22 L364 22 L358 48 Z" fill="#0f172a" stroke="#fbbf24" strokeWidth="2" />
        {/* Brass Headlamp */}
        <rect x="375" y="54" width="14" height="16" rx="2" fill="#fbbf24" />
        <polygon points="389,54 445,38 445,86 389,70" fill="#fef08a" opacity="0.22" />

        {/* Chassis & Cowcatcher */}
        <rect x="160" y="106" width="224" height="12" rx="3" fill="#0f172a" />
        <polygon points="384,118 424,118 384,96" fill="#991b1b" stroke="#f59e0b" strokeWidth="2" />

        {/* Large Driving Wheels + Coupling Rod */}
        <circle cx="195" cy="122" r="20" fill="#334155" stroke="#f59e0b" strokeWidth="3.5" />
        <circle cx="195" cy="122" r="5" fill="#fbbf24" />
        <circle cx="250" cy="122" r="20" fill="#334155" stroke="#f59e0b" strokeWidth="3.5" />
        <circle cx="250" cy="122" r="5" fill="#fbbf24" />
        <circle cx="305" cy="122" r="20" fill="#334155" stroke="#f59e0b" strokeWidth="3.5" />
        <circle cx="305" cy="122" r="5" fill="#fbbf24" />
        <rect x="195" y="119" width="110" height="6" rx="3" fill="#e2e8f0" />

        {/* Leading pilot wheel */}
        <circle cx="362" cy="128" r="12" fill="#334155" stroke="#f59e0b" strokeWidth="2.5" />
        <circle cx="362" cy="128" r="3.5" fill="#fbbf24" />
      </svg>
    </div>
  );

  return (
    <div
      className={`flex flex-col bg-slate-950 ${
        roomState.status === 'IN_GAME'
          ? 'h-dvh overflow-hidden p-1.5 sm:p-3'
          : 'min-h-dvh p-3 sm:p-6'
      }`}
    >
      {activeVideoPopup && roomState?.status !== 'IN_GAME' && (
        <div className="pointer-events-none fixed inset-0 z-30 flex items-center justify-center p-4">
          <video
            key={activeVideoPopup}
            ref={videoPopupRef}
            src={activeVideoPopup}
            autoPlay
            playsInline
            onEnded={() => setActiveVideoPopup(null)}
            onError={() => setActiveVideoPopup(null)}
            className="max-h-[65vh] w-full max-w-xl rounded-2xl border-2 border-amber-400/70 bg-black shadow-[0_24px_70px_rgba(0,0,0,0.85)]"
          />
        </div>
      )}
      {redAlertActive && roomState?.status !== 'IN_GAME' && (
        <div className="animate-red-alert pointer-events-none fixed inset-0 z-30" />
      )}
      {fullScreenNudge && roomState?.status !== 'IN_GAME' && (
        <div className="pointer-events-none fixed inset-0 z-30 flex items-center justify-center bg-black/70">
          <img
            src="/media/HaHe.png"
            alt="Nudge!"
            className="h-screen w-screen object-contain"
          />
        </div>
      )}
      {trainActive && roomState?.status !== 'IN_GAME' && (
        <div className="pointer-events-none fixed inset-x-0 top-1/2 z-30 -translate-y-1/2 overflow-hidden">
          {trainBannerContent}
        </div>
      )}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div>
          <span className="text-lg font-bold text-emerald-400">SpadesNight</span>
          <span className="ml-3 rounded bg-slate-800 px-2 py-0.5 font-mono text-xs">
            Room: {roomState.roomCode}
          </span>
          <span className="ml-2 text-xs text-slate-400 capitalize">
            ({roomState.rules.gameType})
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Camera Split Button + Device Dropdown */}
          <div className="relative flex items-center">
            <button
              type="button"
              onClick={() => void toggleCam()}
              className={`rounded-l-lg px-3 py-1.5 text-xs font-medium ${
                camEnabled
                  ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {camEnabled ? 'Cam: On' : 'Cam: Off'}
            </button>
            <button
              type="button"
              onClick={() => {
                void refreshDevices();
                setMicMenuOpen(false);
                setCamMenuOpen((o) => !o);
              }}
              className={`rounded-r-lg border-l border-slate-950/40 px-2 py-1.5 text-xs ${
                camEnabled
                  ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
              title="Select camera"
            >
              ▾
            </button>
            {camMenuOpen && (
              <div className="absolute top-full right-0 z-50 mt-1 w-56 rounded-xl border border-slate-700 bg-slate-900 p-1.5 shadow-2xl">
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Camera Input
                </div>
                {videoDevices.length === 0 ? (
                  <div className="px-2 py-1.5 text-xs text-slate-400">
                    No cameras detected (enable Cam to grant permission)
                  </div>
                ) : (
                  videoDevices.map((d, idx) => {
                    const active = d.deviceId === selectedVideoDeviceId;
                    return (
                      <button
                        key={d.deviceId || idx}
                        type="button"
                        onClick={() => {
                          void selectVideoDevice(d.deviceId);
                          setCamMenuOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs ${
                          active
                            ? 'bg-emerald-600/20 text-emerald-300'
                            : 'text-slate-200 hover:bg-slate-800'
                        }`}
                      >
                        <span className="truncate">
                          {d.label || `Camera ${idx + 1}`}
                        </span>
                        {active && <span className="ml-2">✓</span>}
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* Microphone Split Button + Device Dropdown */}
          <div className="relative flex items-center">
            <button
              type="button"
              onClick={() => void toggleMic()}
              className={`rounded-l-lg px-3 py-1.5 text-xs font-medium ${
                micEnabled
                  ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {micEnabled ? 'Mic: On' : 'Mic: Muted'}
            </button>
            <button
              type="button"
              onClick={() => {
                void refreshDevices();
                setCamMenuOpen(false);
                setMicMenuOpen((o) => !o);
              }}
              className={`rounded-r-lg border-l border-slate-950/40 px-2 py-1.5 text-xs ${
                micEnabled
                  ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
              title="Select microphone"
            >
              ▾
            </button>
            {micMenuOpen && (
              <div className="absolute top-full right-0 z-50 mt-1 w-56 rounded-xl border border-slate-700 bg-slate-900 p-1.5 shadow-2xl">
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Microphone Input
                </div>
                {audioDevices.length === 0 ? (
                  <div className="px-2 py-1.5 text-xs text-slate-400">
                    No microphones detected (enable Mic to grant permission)
                  </div>
                ) : (
                  audioDevices.map((d, idx) => {
                    const active = d.deviceId === selectedAudioDeviceId;
                    return (
                      <button
                        key={d.deviceId || idx}
                        type="button"
                        onClick={() => {
                          void selectAudioDevice(d.deviceId);
                          setMicMenuOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs ${
                          active
                            ? 'bg-emerald-600/20 text-emerald-300'
                            : 'text-slate-200 hover:bg-slate-800'
                        }`}
                      >
                        <span className="truncate">
                          {d.label || `Microphone ${idx + 1}`}
                        </span>
                        {active && <span className="ml-2">✓</span>}
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() =>
              sendMessage({ type: 'BREAK_TIME', active: !breakTimeActive })
            }
            className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold ${
              breakTimeActive
                ? 'bg-rose-600 text-white hover:bg-rose-500'
                : 'bg-indigo-600/85 text-white hover:bg-indigo-500'
            }`}
          >
            {breakTimeActive ? 'End Break' : 'Break Time'}
          </button>
          <button
            type="button"
            onClick={() => {
              const next = !sfxMuted;
              setSfxMuted(next);
              setCardSoundsMuted(next);
            }}
            className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs hover:bg-slate-700"
          >
            {sfxMuted ? 'Sound: Off' : 'Sound: On'}
          </button>
          <button
            type="button"
            onClick={() => setShowProfileModal(true)}
            className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:border-emerald-400/60 hover:bg-slate-700"
          >
            Profile
          </button>
          <button
            type="button"
            onClick={() => navigator.clipboard.writeText(inviteUrl)}
            className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs hover:bg-slate-700"
          >
            Copy Invite Link
          </button>
          <button
            type="button"
            onClick={() => {
              window.history.pushState({}, '', '/');
              leaveRoom();
            }}
            className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-slate-500 hover:bg-slate-700"
            title="Return to the main lobby & game list"
          >
            Main Lobby
          </button>
          {!connected && session && (
            <button
              type="button"
              onClick={() => connectToRoom(roomState.roomCode, session)}
              className="cursor-pointer rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 shadow hover:bg-amber-400"
            >
              Rejoin Seat
            </button>
          )}
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              connected ? 'bg-emerald-400' : 'bg-rose-500'
            }`}
          />
        </div>
      </header>

      {mediaError && (
        <div className="mt-2 rounded-lg bg-amber-950/70 px-3 py-1.5 text-xs text-amber-200">
          {mediaError}
        </div>
      )}

      {error && (
        <div className="mt-3 flex items-center justify-between rounded-lg bg-rose-950/70 px-3 py-2 text-sm text-rose-200">
          <span>{error}</span>
          <button onClick={clearError} className="text-xs underline">
            Dismiss
          </button>
        </div>
      )}

      {roomState.seats
        .filter(
          (s) =>
            Boolean(s.userId) &&
            !s.isBot &&
            !s.connected &&
            s.userId !== session?.userId &&
            dismissedDisconnectSeats[s.seat] !== s.userId
        )
        .map((s) => (
          <div
            key={`dc-${s.seat}`}
            className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/40 bg-amber-950/80 px-3.5 py-2 text-xs text-amber-100 shadow-lg"
          >
            <div>
              <span className="font-bold text-amber-300">{s.displayName}</span>{' '}
              disconnected.{' '}
              <span className="text-amber-200/80">
                {isHost
                  ? 'Wait for them to rejoin or replace them with a bot?'
                  : 'Waiting for them to rejoin (or for the host to replace with a bot).'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {isHost && (
                <button
                  type="button"
                  onClick={() =>
                    sendMessage({
                      type: 'TOGGLE_BOT',
                      seat: s.seat,
                      enabled: true,
                    })
                  }
                  className="cursor-pointer rounded-lg bg-rose-600 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-500"
                >
                  Replace with Bot
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  setDismissedDisconnectSeats((prev) => ({
                    ...prev,
                    [s.seat]: s.userId!,
                  }))
                }
                className="cursor-pointer rounded-lg bg-slate-800 px-3 py-1 text-xs font-semibold text-slate-200 hover:bg-slate-700"
              >
                Wait
              </button>
            </div>
          </div>
        ))}

      {roomState.status === 'LOBBY' && (
        <div className="mx-auto mt-6 w-full max-w-4xl rounded-3xl border border-amber-400/20 bg-slate-900/90 p-6 shadow-[0_24px_60px_rgba(0,0,0,0.75)] ring-1 ring-white/10 backdrop-blur-md">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Pre-Game Lobby</h2>
            {isHost && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    sendMessage({
                      type: 'UPDATE_RULES',
                      rules: DEFAULT_SPADES_RULES,
                    })
                  }
                  className={`rounded px-3 py-1 text-xs font-medium ${
                    roomState.rules.gameType === 'spades'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  Spades
                </button>
                <button
                  type="button"
                  onClick={() =>
                    sendMessage({
                      type: 'UPDATE_RULES',
                      rules: DEFAULT_EUCHRE_RULES,
                    })
                  }
                  className={`rounded px-3 py-1 text-xs font-medium ${
                    roomState.rules.gameType === 'euchre'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  Euchre
                </button>
              </div>
            )}
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {ALL_SEATS.map((s) => {
              const occ = roomState.seats[s];
              const isMe = roomState.mySeat === s;
              return (
                <div
                  key={s}
                  className={`flex flex-col items-center justify-between gap-3 rounded-2xl border p-4 shadow-[0_6px_18px_rgba(0,0,0,0.4)] transition ${
                    isMe
                      ? 'border-emerald-400/80 bg-emerald-950/40 shadow-[0_0_20px_rgba(52,211,153,0.18)]'
                      : 'border-slate-700/70 bg-slate-950/65'
                  }`}
                >
                  <VideoPod
                    displayName={occ.displayName}
                    isSelf={isMe}
                    isBot={occ.isBot || !occ.userId}
                    nudged={!isMe && nudgedSeat === s}
                    stream={
                      isMe
                        ? localStream
                        : occ.userId
                          ? (remoteStreams[occ.userId] ?? null)
                          : null
                    }
                    camEnabled={
                      isMe
                        ? camEnabled
                        : occ.userId
                          ? (mediaStates[occ.userId]?.camEnabled ?? false)
                          : false
                    }
                    micEnabled={
                      isMe
                        ? micEnabled
                        : occ.userId
                          ? (mediaStates[occ.userId]?.micEnabled ?? false)
                          : false
                    }
                  />
                  <div className="flex w-full items-center justify-between gap-2">
                    <div>
                      <div className="text-xs text-slate-400">
                        {SEAT_NAMES[s]} ({s === 0 || s === 2 ? 'N/S' : 'E/W'})
                      </div>
                      <div className="font-medium">
                        {occ.displayName}
                        {occ.isBot && (
                          <span className="ml-2 rounded bg-amber-900/60 px-1.5 py-0.5 text-[10px] text-amber-300">
                            BOT
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex gap-1.5">
                      {!isMe && occ.userId && (
                        <button
                          type="button"
                          onClick={() =>
                            sendMessage({ type: 'NUDGE_PLAYER', targetSeat: s })
                          }
                          className="cursor-pointer rounded bg-amber-600/80 px-2.5 py-1 text-xs font-semibold text-white hover:bg-amber-500"
                          title={`Nudge ${occ.displayName}`}
                        >
                          Nudge
                        </button>
                      )}
                      {!isMe && (!occ.userId || occ.isBot) && (
                        <button
                          type="button"
                          onClick={() => sendMessage({ type: 'CLAIM_SEAT', seat: s })}
                          className="rounded bg-slate-800 px-2.5 py-1 text-xs hover:bg-slate-700"
                        >
                          Sit
                        </button>
                      )}
                      {isHost && !isMe && occ.userId && !occ.isBot && (
                        <button
                          type="button"
                          onClick={() =>
                            occ.connected
                              ? sendMessage({ type: 'KICK_TO_BOT', seat: s })
                              : sendMessage({
                                  type: 'TOGGLE_BOT',
                                  seat: s,
                                  enabled: true,
                                })
                          }
                          className="cursor-pointer rounded bg-rose-700/80 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-600"
                          title={
                            occ.connected
                              ? `Kick ${occ.displayName} and replace with a bot`
                              : `Replace disconnected ${occ.displayName} with a bot`
                          }
                        >
                          {occ.connected ? 'Kick → Bot' : 'Replace w/ Bot'}
                        </button>
                      )}
                      {isHost && (!occ.userId || occ.isBot) && (
                        <button
                          type="button"
                          onClick={() =>
                            sendMessage({
                              type: 'TOGGLE_BOT',
                              seat: s,
                              enabled: !occ.isBot,
                            })
                          }
                          className="rounded bg-slate-800 px-2.5 py-1 text-xs hover:bg-slate-700"
                        >
                          {occ.isBot ? 'Remove Bot' : 'Add Bot'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {(() => {
            const filledCount = roomState.seats.filter(
              (s) => Boolean(s.userId) || s.isBot
            ).length;
            const allSeatsFilled = filledCount === 4;

            if (!isHost) {
              return (
                <div className="mt-6 rounded-xl border border-slate-800 bg-slate-950/60 py-3 text-center text-sm text-slate-300">
                  {allSeatsFilled
                    ? 'All 4 seats filled — waiting for host to start the game...'
                    : `Waiting for players to join (${filledCount}/4 seats filled)...`}
                </div>
              );
            }

            return (
              <div className="mt-6 flex flex-col gap-2 sm:flex-row">
                {!allSeatsFilled && (
                  <button
                    type="button"
                    onClick={() => {
                      for (const s of ALL_SEATS) {
                        const occ = roomState.seats[s];
                        if (!occ.userId && !occ.isBot) {
                          sendMessage({
                            type: 'TOGGLE_BOT',
                            seat: s,
                            enabled: true,
                          });
                        }
                      }
                    }}
                    className="cursor-pointer rounded-xl border border-slate-700 bg-slate-800 px-4 py-3 text-sm font-semibold text-slate-200 shadow transition hover:bg-slate-700"
                  >
                    Fill Empty Seats with Bots ({4 - filledCount})
                  </button>
                )}
                <button
                  type="button"
                  disabled={!allSeatsFilled}
                  onClick={() => sendMessage({ type: 'START_GAME' })}
                  className={`flex-1 rounded-xl py-3 text-sm font-bold transition ${
                    allSeatsFilled
                      ? 'cursor-pointer bg-gradient-to-r from-emerald-500 to-teal-400 text-slate-950 shadow-[0_8px_24px_rgba(16,185,129,0.35)] hover:brightness-110 active:scale-[0.99]'
                      : 'cursor-not-allowed bg-slate-800 text-slate-500'
                  }`}
                >
                  {allSeatsFilled
                    ? 'Start Game'
                    : `Waiting for Players (${filledCount}/4 Seated)`}
                </button>
              </div>
            );
          })()}
        </div>
      )}

      {roomState.status === 'IN_GAME' && game && (
        <div
          ref={stageWrapperRef}
          className="relative mt-2 flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden"
        >
          <div
            style={
              stageLayout !== null
                ? {
                    position: 'absolute',
                    width: stageLayout.width,
                    height: stageLayout.height,
                    transform: `scale(${stageLayout.scale})`,
                    transformOrigin: 'center center',
                    flexShrink: 0,
                  }
                : undefined
            }
            className={`flex min-h-0 gap-2 ${
              stageLayout !== null
                ? 'flex-row'
                : 'h-full w-full max-w-7xl flex-col lg:flex-row'
            }`}
          >
          {/* Mobile Tab Bar (< lg, hidden when stageLayout is active) */}
          <div
            className={
              stageLayout !== null
                ? 'hidden'
                : 'grid grid-cols-2 gap-1.5 rounded-xl border border-slate-800 bg-slate-900/90 p-1 lg:hidden'
            }
          >
            <button
              type="button"
              onClick={() => setMobileTab('table')}
              className={`cursor-pointer rounded-lg py-1.5 text-xs font-bold transition ${
                mobileTab === 'table'
                  ? 'bg-emerald-500 text-slate-950 shadow'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              Gameplay
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('soundboard')}
              className={`cursor-pointer rounded-lg py-1.5 text-xs font-bold transition ${
                mobileTab === 'soundboard'
                  ? 'bg-emerald-500 text-slate-950 shadow'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              Soundboard
            </button>
          </div>

          <div
            className={`min-h-0 min-w-0 flex-1 flex-col justify-between gap-2 ${
              stageLayout !== null || mobileTab === 'table'
                ? 'flex'
                : 'hidden lg:flex'
            }`}
          >
          {/* Scoreboard (click for full game scoring history) */}
          <button
            type="button"
            onClick={() => setShowScoreSheetModal(true)}
            className="flex w-full cursor-pointer flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-700/80 bg-slate-900/90 px-4 py-2.5 text-left text-sm shadow-[0_10px_28px_rgba(0,0,0,0.5)] ring-1 ring-white/5 backdrop-blur-md transition hover:border-emerald-500/60 hover:bg-slate-800/90"
            title="Click to view complete game scoring history"
          >
            <div>
              <span className="font-semibold text-emerald-400">
                {nsTeamName}:
              </span>{' '}
              {game.scores.NS}
              {game.gameType === 'spades' && ` (${game.bags.NS} bags)`}
            </div>
            <div className="text-xs text-slate-400">
              Hand #{game.handNumber} • Phase: {game.phase}
              {game.gameType === 'euchre' &&
                (game.isNoTrump
                  ? ' • No Trump'
                  : game.trumpSuit
                    ? ` • Trump: ${SUIT_SYMBOL[game.trumpSuit]}`
                    : '')}
              <span className="ml-2 text-emerald-400/80 underline">
                Score Sheet
              </span>
            </div>
            <div>
              <span className="font-semibold text-sky-400">
                {ewTeamName}:
              </span>{' '}
              {game.scores.EW}
              {game.gameType === 'spades' && ` (${game.bags.EW} bags)`}
            </div>
          </button>

          {/* Mobile Remote Webcams + 4-Seat Table */}
          <div className="flex min-h-0 flex-1 flex-col gap-1.5 landscape:flex-row lg:flex-col">
            {/* Mobile Remote Webcams Strip: 3 equal viewers across top (portrait) or right side (landscape) */}
            <div className="grid shrink-0 grid-cols-3 gap-1.5 portrait:w-full landscape:order-last landscape:w-40 landscape:grid-cols-1 landscape:grid-rows-3 sm:landscape:w-48 lg:hidden">
              {(['west', 'north', 'east'] as const).map((pos) => {
                const seat = seatByRelative(pos);
                return (
                  <VideoPod
                    key={`mobile-cam-${pos}-${seat.seat}`}
                    displayName={seat.displayName}
                    isBot={seat.isBot}
                    nudged={nudgedSeat === seat.seat}
                    showNameBadge
                    className="h-full w-full aspect-video"
                    stream={
                      seat.userId ? (remoteStreams[seat.userId] ?? null) : null
                    }
                    camEnabled={
                      seat.userId
                        ? (mediaStates[seat.userId]?.camEnabled ?? false)
                        : false
                    }
                    micEnabled={
                      seat.userId
                        ? (mediaStates[seat.userId]?.micEnabled ?? false)
                        : false
                    }
                  />
                );
              })}
            </div>

          {/* 4-Seat Table */}
          <div
            className={`relative flex min-h-0 flex-1 flex-col items-center justify-between overflow-hidden rounded-[2rem] border-4 p-2 shadow-[0_24px_64px_rgba(0,0,0,0.8),inset_0_0_80px_rgba(0,0,0,0.5)] ring-1 sm:p-4 ${
              FELT_THEMES[
                session?.preferences?.feltColor ??
                  DEFAULT_PLAYER_PREFERENCES.feltColor
              ].tableClass
            }`}
          >
            {activeVideoPopup && (
              <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center p-4">
                <video
                  key={activeVideoPopup}
                  ref={videoPopupRef}
                  src={activeVideoPopup}
                  autoPlay
                  playsInline
                  onEnded={() => setActiveVideoPopup(null)}
                  onError={() => setActiveVideoPopup(null)}
                  className="max-h-[75%] w-full max-w-xl rounded-2xl border-2 border-amber-400/70 bg-black shadow-[0_24px_70px_rgba(0,0,0,0.85)]"
                />
              </div>
            )}
            {redAlertActive && (
              <div className="animate-red-alert pointer-events-none absolute inset-0 z-30" />
            )}
            {fullScreenNudge && (
              <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-black/70">
                <img
                  src="/media/HaHe.png"
                  alt="Nudge!"
                  className="h-full w-full object-contain"
                />
              </div>
            )}
            {trainActive && (
              <div className="pointer-events-none absolute inset-x-0 top-1/2 z-30 -translate-y-1/2 overflow-hidden">
                {trainBannerContent}
              </div>
            )}
            {/* Floating Action / Bidding / Hand-Complete Overlays (draw over table without shifting seats) */}
            <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center p-4">
              {game.gameType === 'spades' &&
                game.phase === 'BIDDING' &&
                isMyTurn && (
                  <div className="pointer-events-auto relative flex w-full max-w-xl flex-col items-center gap-1.5 rounded-2xl border-2 border-emerald-400/70 bg-slate-800 p-2.5 shadow-2xl ring-4 ring-slate-950/60 sm:p-5">
                    {(() => {
                      const partnerSeat = ((viewerSeat + 2) % 4) as SeatIndex;
                      const partnerBid = game.bids[partnerSeat];
                      const partnerLabel =
                        partnerBid === null
                          ? 'Not yet'
                          : partnerBid === 0
                            ? game.blindNil[partnerSeat]
                              ? 'Blind Nil'
                              : 'Nil'
                            : String(partnerBid);
                      const totalSoFar = game.bids.reduce<number>(
                        (sum, b) => sum + (b ?? 0),
                        0
                      );
                      return (
                        <div className="flex w-full flex-col items-center gap-0.5 sm:gap-1">
                          <span className="text-sm font-bold text-emerald-400 sm:text-xl">
                            Your Bid:
                          </span>
                          <div className="flex flex-wrap items-center justify-center gap-2 rounded-lg bg-slate-900/80 px-2.5 py-0.5 text-[11px] font-semibold text-slate-200 sm:gap-3 sm:px-3 sm:py-1 sm:text-xs">
                            <span>
                              Partner:{' '}
                              <strong className="text-emerald-300">
                                {partnerLabel}
                              </strong>
                            </span>
                            <span className="text-slate-600">•</span>
                            <span>
                              Total:{' '}
                              <strong className="text-amber-300">
                                {totalSoFar}
                              </strong>
                            </span>
                          </div>
                        </div>
                      );
                    })()}
                    {!game.handRevealed[viewerSeat] ? (
                      <div className="flex flex-col items-center gap-2.5 py-1 text-center">
                        <p className="text-xs text-amber-200/90 sm:text-sm">
                          Your cards are hidden. Bid{' '}
                          <strong>Blind Nil (+{game.rules.blindNilPoints})</strong>{' '}
                          before looking, or reveal your hand to bid normally.
                        </p>
                        <div className="flex flex-wrap items-center justify-center gap-3">
                          <button
                            type="button"
                            onClick={() =>
                              sendMessage({
                                type: 'GAME_ACTION',
                                action: {
                                  type: 'PLACE_BID',
                                  seat: viewerSeat,
                                  bid: 0,
                                  blind: true,
                                },
                              })
                            }
                            className="cursor-pointer rounded-xl bg-amber-500 px-4 py-2 text-xs font-black text-slate-950 shadow-lg transition hover:bg-amber-400 active:scale-95 sm:px-5 sm:py-2.5 sm:text-base"
                          >
                            Bid Blind Nil (+{game.rules.blindNilPoints})
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              sendMessage({
                                type: 'GAME_ACTION',
                                action: {
                                  type: 'LOOK_AT_HAND',
                                  seat: viewerSeat,
                                },
                              })
                            }
                            className="cursor-pointer rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-lg transition hover:bg-emerald-500 active:scale-95 sm:px-5 sm:py-2.5 sm:text-base"
                          >
                            Look at Cards
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="grid w-full grid-cols-7 gap-1 sm:flex sm:flex-wrap sm:justify-center sm:gap-2.5">
                        {(() => {
                          const partnerSeat = ((viewerSeat + 2) % 4) as SeatIndex;
                          const partnerBid = game.bids[partnerSeat];
                          const tenFor200Target =
                            partnerBid === null
                              ? 10
                              : partnerBid > 0 && partnerBid < 10
                                ? 10 - partnerBid
                                : null;

                          return Array.from({ length: 14 }, (_, b) => {
                            const isTenFor200 =
                              tenFor200Target !== null && b === tenFor200Target;
                            return (
                              <button
                                key={b}
                                type="button"
                                onClick={() =>
                                  sendMessage({
                                    type: 'GAME_ACTION',
                                    action: {
                                      type: 'PLACE_BID',
                                      seat: viewerSeat,
                                      bid: b,
                                    },
                                  })
                                }
                                title={
                                  isTenFor200
                                    ? 'Makes a 10-for-200 team bid!'
                                    : undefined
                                }
                                className={`relative cursor-pointer rounded-lg px-1.5 py-1.5 text-xs font-bold shadow transition active:scale-95 sm:min-w-12 sm:px-4 sm:py-2.5 sm:text-lg ${
                                  isTenFor200
                                    ? 'bg-amber-400 text-slate-950 ring-2 ring-amber-200 shadow-[0_0_18px_rgba(251,191,36,0.75)] hover:bg-amber-300'
                                    : 'bg-slate-700 text-slate-100 hover:bg-emerald-600'
                                }`}
                              >
                                {b === 0 ? 'Nil' : b}
                                {isTenFor200 && (
                                  <span className="hidden sm:ml-1 sm:inline sm:rounded sm:bg-slate-950/20 sm:px-1 sm:text-[10px] sm:font-black">
                                    200
                                  </span>
                                )}
                              </button>
                            );
                          });
                        })()}
                      </div>
                    )}
                  </div>
                )}

              {game.gameType === 'euchre' &&
                game.phase === 'DEALER_DISCARD' && (
                  <div className="pointer-events-auto rounded-xl border border-amber-400/50 bg-slate-900/95 px-4 py-2.5 text-center text-xs font-semibold text-amber-200 shadow-xl">
                    {isMyTurn
                      ? `You picked up ${game.turnedUpCard.rank}${SUIT_SYMBOL[game.turnedUpCard.suit]} — click a card in your hand to discard`
                      : `Waiting for ${roomState.seats[game.dealer].displayName} to discard...`}
                  </div>
                )}

              {game.gameType === 'euchre' &&
                game.phase === 'GO_UNDER_DISCARD' && (
                  <div className="pointer-events-auto flex flex-col items-center gap-2 rounded-xl border border-amber-400/50 bg-slate-900/95 p-3 shadow-xl">
                    {isMyTurn ? (
                      <>
                        <div className="text-xs font-semibold text-amber-300">
                          You drew 3 cards — select 3 cards in your hand to discard ({goUnderSelected.length}/3)
                        </div>
                        <button
                          type="button"
                          disabled={goUnderSelected.length !== 3}
                          onClick={() => {
                            sendMessage({
                              type: 'GAME_ACTION',
                              action: {
                                type: 'GO_UNDER_DISCARD',
                                seat: viewerSeat,
                                cards: goUnderSelected,
                              },
                            });
                            setGoUnderSelected([]);
                          }}
                          className={`rounded-lg px-4 py-1.5 text-xs font-bold ${
                            goUnderSelected.length === 3
                              ? 'cursor-pointer bg-amber-500 text-slate-950 hover:bg-amber-400'
                              : 'cursor-not-allowed bg-slate-700 text-slate-400'
                          }`}
                        >
                          Confirm Discard
                        </button>
                      </>
                    ) : (
                      <div className="text-xs font-semibold text-amber-200">
                        Waiting for {roomState.seats[game.currentTurn].displayName} to discard 3 cards...
                      </div>
                    )}
                  </div>
                )}

              {game.gameType === 'euchre' &&
                game.phase === 'CALL_TRUMP_R1' &&
                isMyTurn && (
                  <div className="pointer-events-auto flex flex-col items-center gap-2 rounded-xl border border-emerald-400/40 bg-slate-900/95 p-3 shadow-xl">
                    {game.rules.allowGoingAlone && (
                      <label className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-amber-300">
                        <input
                          type="checkbox"
                          checked={goAloneChecked}
                          onChange={(e) => setGoAloneChecked(e.target.checked)}
                          className="accent-amber-400"
                        />
                        <span>Go Alone</span>
                      </label>
                    )}
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          sendMessage({
                            type: 'GAME_ACTION',
                            action: {
                              type: 'ORDER_UP',
                              seat: viewerSeat,
                              alone: goAloneChecked,
                            },
                          })
                        }
                        className="cursor-pointer rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold hover:bg-emerald-500"
                      >
                        Order Up
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          sendMessage({
                            type: 'GAME_ACTION',
                            action: { type: 'PASS_TRUMP', seat: viewerSeat },
                          })
                        }
                        className="cursor-pointer rounded-lg bg-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-600"
                      >
                        Pass
                      </button>
                      {game.rules.allowGoingUnder &&
                        !game.wentUnderUsed &&
                        canGoUnder(game.myHand) && (
                          <button
                            type="button"
                            onClick={() =>
                              sendMessage({
                                type: 'GAME_ACTION',
                                action: {
                                  type: 'GO_UNDER',
                                  seat: viewerSeat,
                                },
                              })
                            }
                            className="cursor-pointer rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
                            title="3+ 9s/10s: draw 3 kitty cards, then choose 3 to discard"
                          >
                            Go Under
                          </button>
                        )}
                    </div>
                  </div>
                )}

              {game.gameType === 'euchre' &&
                game.phase === 'CALL_TRUMP_R2' &&
                isMyTurn && (
                  <div className="pointer-events-auto flex flex-col items-center gap-2 rounded-xl border border-emerald-400/40 bg-slate-900/95 p-3 shadow-xl">
                    {game.rules.allowGoingAlone && (
                      <label className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-amber-300">
                        <input
                          type="checkbox"
                          checked={goAloneChecked}
                          onChange={(e) => setGoAloneChecked(e.target.checked)}
                          className="accent-amber-400"
                        />
                        <span>Go Alone</span>
                      </label>
                    )}
                    <div className="flex flex-wrap items-center justify-center gap-2.5">
                      {ALL_SUITS.filter((s) => s !== game.turnedDownSuit).map(
                        (s) => {
                          const isRed = s === 'hearts' || s === 'diamonds';
                          return (
                            <button
                              key={s}
                              type="button"
                              onClick={() =>
                                sendMessage({
                                  type: 'GAME_ACTION',
                                  action: {
                                    type: 'CALL_TRUMP',
                                    seat: viewerSeat,
                                    suit: s,
                                    alone: goAloneChecked,
                                  },
                                })
                              }
                              className={`flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-slate-100 px-4 py-2.5 font-bold capitalize shadow-md transition-transform hover:scale-105 hover:bg-white ${
                                isRed ? 'text-red-600' : 'text-slate-900'
                              }`}
                            >
                              <span className="text-2xl leading-none">
                                {SUIT_SYMBOL[s]}
                              </span>
                              <span className="text-base">{s}</span>
                            </button>
                          );
                        }
                      )}
                      {game.rules.allowNoTrump && (
                        <button
                          type="button"
                          onClick={() =>
                            sendMessage({
                              type: 'GAME_ACTION',
                              action: {
                                type: 'CALL_TRUMP',
                                seat: viewerSeat,
                                noTrump: true,
                                alone: goAloneChecked,
                              },
                            })
                          }
                          className="cursor-pointer rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md hover:bg-indigo-500"
                        >
                          No Trump
                        </button>
                      )}
                      {!(
                        game.rules.stickTheDealer &&
                        viewerSeat === game.dealer
                      ) && (
                        <button
                          type="button"
                          onClick={() =>
                            sendMessage({
                              type: 'GAME_ACTION',
                              action: { type: 'PASS_TRUMP', seat: viewerSeat },
                            })
                          }
                          className="cursor-pointer rounded-xl bg-slate-700 px-4 py-2.5 text-sm font-semibold text-white shadow-md hover:bg-slate-600"
                        >
                          Pass
                        </button>
                      )}
                    </div>
                  </div>
                )}

              {game.revealedStartingHands && hoveredRevealSeat !== null && (
                <div className="pointer-events-none absolute inset-0 z-40 flex flex-col items-center justify-center gap-2">
                  <div className="rounded-full border border-emerald-400/50 bg-slate-950/90 px-3 py-1 text-xs font-bold text-emerald-300 shadow-lg">
                    {roomState.seats[hoveredRevealSeat].displayName}&apos;s Starting Hand
                  </div>
                  <div className="rounded-2xl bg-slate-950/55 px-6 py-4 shadow-[0_24px_60px_rgba(0,0,0,0.8)] backdrop-blur-[2px]">
                    <FannedPlayerHand
                      cards={game.revealedStartingHands[hoveredRevealSeat]}
                      legalCards={[]}
                      selectedCards={[]}
                      isMyTurn={false}
                      handNumber={game.handNumber}
                      gameType={game.gameType}
                      trumpSuit={
                        game.gameType === 'euchre'
                          ? (game.trumpSuit ?? null)
                          : null
                      }
                      cardSize="lg"
                      onPlayCard={() => {}}
                    />
                  </div>
                </div>
              )}

              {(game.phase === 'HAND_COMPLETE' ||
                game.phase === 'GAME_OVER') && (
                <div className="pointer-events-auto rounded-xl border border-slate-700/80 bg-slate-900/95 p-4 text-center shadow-2xl">
                  <div className="text-sm font-bold text-emerald-400">
                    {game.phase === 'GAME_OVER'
                      ? `Game Over — ${game.winner} Wins!`
                      : `Hand #${game.handNumber} Complete — Original Hands Revealed`}
                  </div>
                  {game.lastClaim && (
                    <div className="mt-1 text-xs font-semibold text-amber-300">
                      {roomState.seats[game.lastClaim.seat].displayName} claimed
                      the remaining {game.lastClaim.count} trick
                      {game.lastClaim.count === 1 ? '' : 's'}!
                    </div>
                  )}
                  {game.phase === 'GAME_OVER' && roomState.lastCompletedGameId && (
                    <div className="mt-3 flex justify-center">
                      <button
                        type="button"
                        onClick={() =>
                          setActiveGameStats({
                            id: roomState.lastCompletedGameId!,
                          })
                        }
                        className="cursor-pointer rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-bold text-slate-950 shadow hover:bg-emerald-400"
                      >
                        Game Stats
                      </button>
                    </div>
                  )}
                  {game.phase === 'HAND_COMPLETE' &&
                    roomState.mySeat !== null && (() => {
                      const readyFlags = roomState.readyForNextHand ?? [
                        false,
                        false,
                        false,
                        false,
                      ];
                      const myReady = readyFlags[roomState.mySeat];
                      const pendingHumans = roomState.seats.filter(
                        (s) =>
                          !s.isBot &&
                          s.userId &&
                          s.connected &&
                          !readyFlags[s.seat]
                      );
                      return (
                        <div className="mt-2 flex flex-col items-center gap-1.5">
                          <button
                            type="button"
                            disabled={myReady}
                            onClick={() => sendMessage({ type: 'NEXT_HAND' })}
                            className={`rounded-lg px-4 py-1.5 text-xs font-bold transition ${
                              myReady
                                ? 'cursor-default bg-slate-700 text-slate-300'
                                : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                            }`}
                          >
                            {myReady
                              ? 'Ready for Next Hand ✓'
                              : 'Continue to Next Hand'}
                          </button>
                          {pendingHumans.length > 0 && (
                            <div className="text-[11px] text-slate-400">
                              Waiting for:{' '}
                              {pendingHumans.map((p) => p.displayName).join(', ')}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                </div>
              )}
            </div>
            {boobsPopups.length > 0 && (
              <div className="pointer-events-none absolute inset-0 z-30 overflow-hidden">
                {boobsPopups.map((p) => (
                  <span
                    key={p.id}
                    className={`absolute font-black drop-shadow-[0_6px_16px_rgba(0,0,0,0.9)] select-none ${p.fontSize} ${p.color}`}
                    style={{
                      top: `${p.top}%`,
                      left: `${p.left}%`,
                      fontFamily: p.fontFamily,
                      transform: `rotate(${p.rotate}deg)`,
                    }}
                  >
                    Boobs!
                  </span>
                ))}
              </div>
            )}
            {breakTimeActive ? (
              <div className="z-40 flex h-full w-full flex-col items-center justify-center gap-4 p-4">
                {!breakVideoEnded ? (
                  <>
                    <div className="text-sm font-bold text-amber-300">
                      Break Time {breakTimeBy ? `— called by ${breakTimeBy}` : ''}
                    </div>
                    <video
                      ref={breakVideoRef}
                      src="/media/LetsAllGoToTheLobby.mp4"
                      autoPlay
                      playsInline
                      onEnded={() => setBreakVideoEnded(true)}
                      className="max-h-[62vh] w-full max-w-2xl rounded-2xl border-2 border-amber-400/50 bg-black shadow-2xl"
                    />
                  </>
                ) : (
                  <div className="flex flex-col items-center gap-3 rounded-3xl border border-amber-400/30 bg-slate-900/90 px-10 py-8 text-center shadow-2xl ring-1 ring-white/10 backdrop-blur-md">
                    <span className="text-5xl">🍿☕</span>
                    <h2 className="text-2xl font-black tracking-wide text-amber-300 sm:text-3xl">
                      Break Time
                    </h2>
                    <p className="text-sm text-slate-300">
                      {breakTimeBy
                        ? `${breakTimeBy} called a break — cards are hidden until everyone is ready.`
                        : 'Cards are hidden until everyone is ready.'}
                    </p>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() =>
                    sendMessage({ type: 'BREAK_TIME', active: false })
                  }
                  className="cursor-pointer rounded-xl bg-emerald-500 px-5 py-2 text-xs font-bold text-slate-950 shadow-lg hover:bg-emerald-400"
                >
                  Resume Game
                </button>
              </div>
            ) : (
              <>
            {/* Subtle inner felt trim & center watermark */}
            <div className="pointer-events-none absolute inset-3 rounded-[1.5rem] border border-amber-300/10" />
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-[0.045] select-none">
              <span className="text-[12rem] leading-none text-amber-200">♠</span>
            </div>
            {/* North (Partner) */}
            {(() => {
              const northSeat = seatByRelative('north');
              const won =
                game.gameType === 'spades'
                  ? (game.tricksTaken?.[northSeat.seat] ?? 0)
                  : (game.tricksTakenBySeat?.[northSeat.seat] ?? 0);
              const bidText =
                game.gameType === 'spades'
                  ? game.bids[northSeat.seat] === null
                    ? 'Bid: —'
                    : game.bids[northSeat.seat] === 0
                      ? game.blindNil[northSeat.seat]
                        ? 'Blind Nil'
                        : 'Nil'
                      : `Bid: ${game.bids[northSeat.seat]}`
                  : game.callingSeat === northSeat.seat
                    ? game.goingAlone
                      ? 'Alone'
                      : 'Maker'
                    : (game.phase === 'CALL_TRUMP_R1' ||
                        game.phase === 'CALL_TRUMP_R2')
                      ? [
                          game.wentUnderSeats?.[northSeat.seat]
                            ? 'Went Under'
                            : null,
                          game.passedSeats?.[northSeat.seat] ? 'Passed' : null,
                        ]
                          .filter(Boolean)
                          .join(' • ') || null
                      : null;

              return (
                <div className="flex items-center gap-3">
                  <div className="hidden lg:block">
                    <VideoPod
                      displayName={northSeat.displayName}
                      isBot={northSeat.isBot}
                      nudged={nudgedSeat === northSeat.seat}
                      stream={
                        northSeat.userId
                          ? (remoteStreams[northSeat.userId] ?? null)
                          : null
                      }
                      camEnabled={
                        northSeat.userId
                          ? (mediaStates[northSeat.userId]?.camEnabled ?? false)
                          : false
                      }
                      micEnabled={
                        northSeat.userId
                          ? (mediaStates[northSeat.userId]?.micEnabled ?? false)
                          : false
                      }
                    />
                  </div>
                  <div className="flex flex-col items-center gap-1.5">
                    <div
                      className={`rounded-xl bg-slate-900/90 px-3 py-1.5 text-center text-xs shadow-[0_8px_20px_rgba(0,0,0,0.55)] backdrop-blur-sm transition ${
                        game.currentTurn === northSeat.seat &&
                        game.phase !== 'HAND_COMPLETE' &&
                        game.phase !== 'GAME_OVER'
                          ? 'ring-2 ring-emerald-400 shadow-[0_0_20px_rgba(52,211,153,0.45)]'
                          : 'ring-1 ring-white/10'
                      }`}
                    >
                      <span className="font-semibold">
                        {northSeat.displayName}
                      </span>
                      {game.dealer === northSeat.seat && (
                        <span
                          className="ml-1.5 rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-slate-950"
                          title="Dealer for this hand"
                        >
                          D
                        </span>
                      )}
                      <span className="ml-2 text-emerald-300">
                        {bidText ? `${bidText} • ` : ''}Won: {won}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          sendMessage({
                            type: 'NUDGE_PLAYER',
                            targetSeat: northSeat.seat,
                          })
                        }
                        className="ml-2 cursor-pointer rounded bg-amber-600/80 px-1.5 py-0.5 text-[10px] font-bold text-white hover:bg-amber-500"
                        title={`Nudge ${northSeat.displayName}`}
                      >
                        Nudge
                      </button>
                      {isHost && northSeat.userId && !northSeat.isBot && (
                        <button
                          type="button"
                          onClick={() =>
                            northSeat.connected
                              ? sendMessage({
                                  type: 'KICK_TO_BOT',
                                  seat: northSeat.seat,
                                })
                              : sendMessage({
                                  type: 'TOGGLE_BOT',
                                  seat: northSeat.seat,
                                  enabled: true,
                                })
                          }
                          className="ml-1 cursor-pointer rounded bg-rose-700/85 px-1.5 py-0.5 text-[10px] font-bold text-white hover:bg-rose-600"
                          title={
                            northSeat.connected
                              ? `Kick ${northSeat.displayName} and replace with a bot`
                              : `Replace disconnected ${northSeat.displayName} with a bot`
                          }
                        >
                          {northSeat.connected ? 'Kick' : '→ Bot'}
                        </button>
                      )}
                    </div>
                    <div
                      className={
                        game.revealedStartingHands ? 'cursor-zoom-in' : ''
                      }
                      onMouseEnter={() =>
                        game.revealedStartingHands &&
                        setHoveredRevealSeat(northSeat.seat)
                      }
                      onMouseLeave={() =>
                        setHoveredRevealSeat((prev) =>
                          prev === northSeat.seat ? null : prev
                        )
                      }
                    >
                      <OpponentCardFan
                        count={game.handCounts[northSeat.seat]}
                        orientation="top"
                        cardBackDesign={session?.preferences?.cardBack}
                        cardBackUrl={session?.preferences?.customCardBackUrl}
                        revealedCards={
                          game.revealedStartingHands?.[northSeat.seat]
                        }
                        gameType={game.gameType}
                        trumpSuit={
                          game.gameType === 'euchre'
                            ? (game.trumpSuit ??
                              (game.phase === 'CALL_TRUMP_R1'
                                ? game.turnedUpCard.suit
                                : null))
                            : null
                        }
                      />
                    </div>
                  </div>
                  <TrickStack
                    count={won}
                    onClick={() =>
                      game.lastCompletedTrick && setShowLastTrickModal(true)
                    }
                  />
                </div>
              );
            })()}

            {/* Middle Row: West, Trick Center, East */}
            <div className="my-2 flex w-full items-center justify-between gap-2">
              {(() => {
                const westSeat = seatByRelative('west');
                const won =
                  game.gameType === 'spades'
                    ? (game.tricksTaken?.[westSeat.seat] ?? 0)
                    : (game.tricksTakenBySeat?.[westSeat.seat] ?? 0);
                const bidText =
                  game.gameType === 'spades'
                    ? game.bids[westSeat.seat] === null
                      ? 'Bid: —'
                      : game.bids[westSeat.seat] === 0
                        ? game.blindNil[westSeat.seat]
                          ? 'Blind Nil'
                          : 'Nil'
                        : `Bid: ${game.bids[westSeat.seat]}`
                    : game.callingSeat === westSeat.seat
                      ? game.goingAlone
                        ? 'Alone'
                        : 'Maker'
                      : (game.phase === 'CALL_TRUMP_R1' ||
                          game.phase === 'CALL_TRUMP_R2')
                        ? [
                            game.wentUnderSeats?.[westSeat.seat]
                              ? 'Went Under'
                              : null,
                            game.passedSeats?.[westSeat.seat]
                              ? 'Passed'
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' • ') || null
                        : null;

                return (
                  <div className="flex items-center gap-2">
                    <div className="flex flex-col items-center gap-1.5">
                      <div className="hidden lg:block">
                        <VideoPod
                          displayName={westSeat.displayName}
                          isBot={westSeat.isBot}
                          nudged={nudgedSeat === westSeat.seat}
                          stream={
                            westSeat.userId
                              ? (remoteStreams[westSeat.userId] ?? null)
                              : null
                          }
                          camEnabled={
                            westSeat.userId
                              ? (mediaStates[westSeat.userId]?.camEnabled ?? false)
                              : false
                          }
                          micEnabled={
                            westSeat.userId
                              ? (mediaStates[westSeat.userId]?.micEnabled ?? false)
                              : false
                          }
                        />
                      </div>
                      <div
                        className={`rounded-xl bg-slate-900/90 px-2.5 py-1.5 text-center text-xs shadow-[0_8px_20px_rgba(0,0,0,0.55)] backdrop-blur-sm transition ${
                          game.currentTurn === westSeat.seat &&
                          game.phase !== 'HAND_COMPLETE' &&
                          game.phase !== 'GAME_OVER'
                            ? 'ring-2 ring-emerald-400 shadow-[0_0_20px_rgba(52,211,153,0.45)]'
                            : 'ring-1 ring-white/10'
                        }`}
                      >
                        <div className="font-semibold">
                          {westSeat.displayName}
                          {game.dealer === westSeat.seat && (
                            <span
                              className="ml-1.5 rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-slate-950"
                              title="Dealer for this hand"
                            >
                              D
                            </span>
                          )}
                        </div>
                        <div className="text-emerald-300">
                          {bidText ? `${bidText} • ` : ''}Won: {won}
                        </div>
                        <div className="mt-1 flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              sendMessage({
                                type: 'NUDGE_PLAYER',
                                targetSeat: westSeat.seat,
                              })
                            }
                            className="cursor-pointer rounded bg-amber-600/80 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-amber-500"
                            title={`Nudge ${westSeat.displayName}`}
                          >
                            Nudge
                          </button>
                          {isHost && westSeat.userId && !westSeat.isBot && (
                            <button
                              type="button"
                              onClick={() =>
                                westSeat.connected
                                  ? sendMessage({
                                      type: 'KICK_TO_BOT',
                                      seat: westSeat.seat,
                                    })
                                  : sendMessage({
                                      type: 'TOGGLE_BOT',
                                      seat: westSeat.seat,
                                      enabled: true,
                                    })
                              }
                              className="cursor-pointer rounded bg-rose-700/85 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-rose-600"
                              title={
                                westSeat.connected
                                  ? `Kick ${westSeat.displayName} and replace with a bot`
                                  : `Replace disconnected ${westSeat.displayName} with a bot`
                              }
                            >
                              {westSeat.connected ? 'Kick' : '→ Bot'}
                            </button>
                          )}
                        </div>
                      </div>
                      <TrickStack
                        count={won}
                        cardBackDesign={session?.preferences?.cardBack}
                        cardBackUrl={session?.preferences?.customCardBackUrl}
                        onClick={() =>
                          game.lastCompletedTrick && setShowLastTrickModal(true)
                        }
                      />
                    </div>
                    <div
                      className={
                        game.revealedStartingHands ? 'cursor-zoom-in' : ''
                      }
                      onMouseEnter={() =>
                        game.revealedStartingHands &&
                        setHoveredRevealSeat(westSeat.seat)
                      }
                      onMouseLeave={() =>
                        setHoveredRevealSeat((prev) =>
                          prev === westSeat.seat ? null : prev
                        )
                      }
                    >
                      <OpponentCardFan
                        count={game.handCounts[westSeat.seat]}
                        orientation="left"
                        cardBackDesign={session?.preferences?.cardBack}
                        cardBackUrl={session?.preferences?.customCardBackUrl}
                        revealedCards={
                          game.revealedStartingHands?.[westSeat.seat]
                        }
                        gameType={game.gameType}
                        trumpSuit={
                          game.gameType === 'euchre'
                            ? (game.trumpSuit ??
                              (game.phase === 'CALL_TRUMP_R1'
                                ? game.turnedUpCard.suit
                                : null))
                            : null
                        }
                      />
                    </div>
                  </div>
                );
              })()}

              {/* Center Trick Area (fixed size so seats never shift) */}
              <div className="flex min-w-0 flex-1 flex-col items-center justify-center">
                <div className="grid h-[clamp(6.5rem,14vh,10rem)] w-[clamp(12rem,42vw,29rem)] grid-cols-3 grid-rows-3 items-center justify-items-center gap-1 lg:h-[21rem] lg:w-[29rem] lg:gap-1.5">
                    {(['north', 'west', 'east', 'south'] as const).map((pos) => {
                      const activeCards =
                        game.currentTrick.length > 0
                          ? game.currentTrick
                          : displayedTrick?.cards ?? [];
                      const play = activeCards.find(
                        (p) => getRelativePosition(viewerSeat, p.seat) === pos
                      );
                      const showTurnedUpHere =
                        game.gameType === 'euchre' &&
                        game.phase === 'CALL_TRUMP_R1' &&
                        getRelativePosition(viewerSeat, game.dealer) === pos;
                      const sweepWinnerPos =
                        displayedTrick && isSweeping
                          ? getRelativePosition(viewerSeat, displayedTrick.winner)
                          : null;

                      const gridPos =
                        pos === 'north'
                          ? 'col-start-2 row-start-1'
                          : pos === 'west'
                            ? 'col-start-1 row-start-2'
                            : pos === 'east'
                              ? 'col-start-3 row-start-2'
                              : 'col-start-2 row-start-3';

                      const baseAngle =
                        pos === 'west' ? 90 : pos === 'east' ? -90 : 0;
                      const tossAngle = play
                        ? baseAngle +
                          getTossTiltDeg(
                            game.handNumber,
                            play.seat,
                            play.card.rank,
                            play.card.suit
                          )
                        : baseAngle;

                      return (
                        <div key={pos} className={gridPos}>
                          {play && (
                            <div
                              key={`${play.seat}-${play.card.rank}-${play.card.suit}`}
                              className={
                                sweepWinnerPos
                                  ? `animate-sweep-${sweepWinnerPos}`
                                  : `animate-play-${pos}`
                              }
                            >
                              <PlayingCard
                                card={play.card}
                                size="lg"
                                style={{ transform: `rotate(${tossAngle}deg)` }}
                                isTrump={
                                  game.gameType === 'spades'
                                    ? play.card.suit === 'spades'
                                    : !game.isNoTrump &&
                                      game.trumpSuit !== null &&
                                      getEffectiveSuit(
                                        play.card,
                                        game.trumpSuit
                                      ) === game.trumpSuit
                                }
                                disabled
                              />
                            </div>
                          )}
                          {!play && showTurnedUpHere && (
                            <div className="flex flex-col items-center gap-1">
                              <PlayingCard
                                card={game.turnedUpCard}
                                size="lg"
                                playable
                                disabled
                              />
                              <span className="rounded bg-amber-400/90 px-1.5 py-0.5 text-[10px] font-black text-slate-950 shadow">
                                Turned Up
                              </span>
                            </div>
                          )}
                          {!play &&
                            !showTurnedUpHere &&
                            pickingUpCard &&
                            pickingUpCard.dealerPos === pos && (
                              <div
                                className={`animate-sweep-${pickingUpCard.dealerPos}`}
                              >
                                <PlayingCard
                                  card={pickingUpCard.card}
                                  size="lg"
                                  disabled
                                />
                              </div>
                            )}
                          {!play &&
                            !showTurnedUpHere &&
                            claimAnim &&
                            pos === 'south' && (
                              <div
                                className={`animate-sweep-${getRelativePosition(viewerSeat, claimAnim.seat)} flex items-center justify-center`}
                              >
                                {Array.from(
                                  { length: Math.min(claimAnim.count, 5) },
                                  (_, idx) => (
                                    <div
                                      key={idx}
                                      className={idx === 0 ? '' : '-ml-8'}
                                    >
                                      <CardBack
                                        size="lg"
                                        cardBackDesign={session?.preferences?.cardBack}
                                        cardBackUrl={session?.preferences?.customCardBackUrl}
                                      />
                                    </div>
                                  )
                                )}
                              </div>
                            )}
                        </div>
                      );
                    })}
                </div>
              </div>

              {(() => {
                const eastSeat = seatByRelative('east');
                const won =
                  game.gameType === 'spades'
                    ? (game.tricksTaken?.[eastSeat.seat] ?? 0)
                    : (game.tricksTakenBySeat?.[eastSeat.seat] ?? 0);
                const bidText =
                  game.gameType === 'spades'
                    ? game.bids[eastSeat.seat] === null
                      ? 'Bid: —'
                      : game.bids[eastSeat.seat] === 0
                        ? game.blindNil[eastSeat.seat]
                          ? 'Blind Nil'
                          : 'Nil'
                        : `Bid: ${game.bids[eastSeat.seat]}`
                    : game.callingSeat === eastSeat.seat
                      ? game.goingAlone
                        ? 'Alone'
                        : 'Maker'
                      : (game.phase === 'CALL_TRUMP_R1' ||
                          game.phase === 'CALL_TRUMP_R2')
                        ? [
                            game.wentUnderSeats?.[eastSeat.seat]
                              ? 'Went Under'
                              : null,
                            game.passedSeats?.[eastSeat.seat]
                              ? 'Passed'
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' • ') || null
                        : null;

                return (
                  <div className="flex items-center gap-2">
                    <div
                      className={
                        game.revealedStartingHands ? 'cursor-zoom-in' : ''
                      }
                      onMouseEnter={() =>
                        game.revealedStartingHands &&
                        setHoveredRevealSeat(eastSeat.seat)
                      }
                      onMouseLeave={() =>
                        setHoveredRevealSeat((prev) =>
                          prev === eastSeat.seat ? null : prev
                        )
                      }
                    >
                      <OpponentCardFan
                        count={game.handCounts[eastSeat.seat]}
                        orientation="right"
                        cardBackDesign={session?.preferences?.cardBack}
                        cardBackUrl={session?.preferences?.customCardBackUrl}
                        revealedCards={
                          game.revealedStartingHands?.[eastSeat.seat]
                        }
                        gameType={game.gameType}
                        trumpSuit={
                          game.gameType === 'euchre'
                            ? (game.trumpSuit ??
                              (game.phase === 'CALL_TRUMP_R1'
                                ? game.turnedUpCard.suit
                                : null))
                            : null
                        }
                      />
                    </div>
                    <div className="flex flex-col items-center gap-1.5">
                      <div className="hidden lg:block">
                        <VideoPod
                          displayName={eastSeat.displayName}
                          isBot={eastSeat.isBot}
                          nudged={nudgedSeat === eastSeat.seat}
                          stream={
                            eastSeat.userId
                              ? (remoteStreams[eastSeat.userId] ?? null)
                              : null
                          }
                          camEnabled={
                            eastSeat.userId
                              ? (mediaStates[eastSeat.userId]?.camEnabled ?? false)
                              : false
                          }
                          micEnabled={
                            eastSeat.userId
                              ? (mediaStates[eastSeat.userId]?.micEnabled ?? false)
                              : false
                          }
                        />
                      </div>
                      <div
                        className={`rounded-xl bg-slate-900/90 px-2.5 py-1.5 text-center text-xs shadow-[0_8px_20px_rgba(0,0,0,0.55)] backdrop-blur-sm transition ${
                          game.currentTurn === eastSeat.seat &&
                          game.phase !== 'HAND_COMPLETE' &&
                          game.phase !== 'GAME_OVER'
                            ? 'ring-2 ring-emerald-400 shadow-[0_0_20px_rgba(52,211,153,0.45)]'
                            : 'ring-1 ring-white/10'
                        }`}
                      >
                        <div className="font-semibold">
                          {eastSeat.displayName}
                          {game.dealer === eastSeat.seat && (
                            <span
                              className="ml-1.5 rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-slate-950"
                              title="Dealer for this hand"
                            >
                              D
                            </span>
                          )}
                        </div>
                        <div className="text-emerald-300">
                          {bidText ? `${bidText} • ` : ''}Won: {won}
                        </div>
                        <div className="mt-1 flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              sendMessage({
                                type: 'NUDGE_PLAYER',
                                targetSeat: eastSeat.seat,
                              })
                            }
                            className="cursor-pointer rounded bg-amber-600/80 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-amber-500"
                            title={`Nudge ${eastSeat.displayName}`}
                          >
                            Nudge
                          </button>
                          {isHost && eastSeat.userId && !eastSeat.isBot && (
                            <button
                              type="button"
                              onClick={() =>
                                eastSeat.connected
                                  ? sendMessage({
                                      type: 'KICK_TO_BOT',
                                      seat: eastSeat.seat,
                                    })
                                  : sendMessage({
                                      type: 'TOGGLE_BOT',
                                      seat: eastSeat.seat,
                                      enabled: true,
                                    })
                              }
                              className="cursor-pointer rounded bg-rose-700/85 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-rose-600"
                              title={
                                eastSeat.connected
                                  ? `Kick ${eastSeat.displayName} and replace with a bot`
                                  : `Replace disconnected ${eastSeat.displayName} with a bot`
                              }
                            >
                              {eastSeat.connected ? 'Kick' : '→ Bot'}
                            </button>
                          )}
                        </div>
                      </div>
                      <TrickStack
                        count={won}
                        onClick={() =>
                          game.lastCompletedTrick && setShowLastTrickModal(true)
                        }
                      />
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* South (Viewer) Fanned Hand */}
            {(() => {
              const southSeat = seatByRelative('south');
              const won =
                game.gameType === 'spades'
                  ? (game.tricksTaken?.[southSeat.seat] ?? 0)
                  : (game.tricksTakenBySeat?.[southSeat.seat] ?? 0);
              const bidText =
                game.gameType === 'spades'
                  ? game.bids[southSeat.seat] === null
                    ? 'Bid: —'
                    : game.bids[southSeat.seat] === 0
                      ? game.blindNil[southSeat.seat]
                        ? 'Blind Nil'
                        : 'Nil'
                      : `Bid: ${game.bids[southSeat.seat]}`
                  : game.callingSeat === southSeat.seat
                    ? game.goingAlone
                      ? 'Alone'
                      : 'Maker'
                    : (game.phase === 'CALL_TRUMP_R1' ||
                        game.phase === 'CALL_TRUMP_R2')
                      ? [
                          game.wentUnderSeats?.[southSeat.seat]
                            ? 'Went Under'
                            : null,
                          game.passedSeats?.[southSeat.seat] ? 'Passed' : null,
                        ]
                          .filter(Boolean)
                          .join(' • ') || null
                      : null;

              const allSpadesBidsMade =
                game.gameType === 'spades' &&
                game.bids.every((b) => b !== null);
              const totalSpadesBid = allSpadesBidsMade
                ? game.bids.reduce<number>((sum, b) => sum + (b ?? 0), 0)
                : 0;
              const bagsLeft = 13 - totalSpadesBid;

              return (
                <div className="flex w-full flex-col items-center gap-1 pb-1 lg:pb-0">
                  <div className="flex items-center gap-3">
                    <VideoPod
                      displayName={southSeat.displayName}
                      isSelf
                      stream={localStream}
                      camEnabled={camEnabled}
                      micEnabled={micEnabled}
                    />
                    <div
                      className={`rounded-xl bg-slate-900/90 px-3 py-1.5 text-xs font-semibold text-emerald-300 shadow-[0_8px_20px_rgba(0,0,0,0.55)] backdrop-blur-sm transition ${
                        isMyTurn &&
                        game.phase !== 'HAND_COMPLETE' &&
                        game.phase !== 'GAME_OVER'
                          ? 'ring-2 ring-emerald-400 shadow-[0_0_20px_rgba(52,211,153,0.45)]'
                          : 'ring-1 ring-white/10'
                      }`}
                    >
                      {southSeat.displayName} (You)
                      {game.dealer === southSeat.seat && (
                        <span
                          className="ml-1.5 rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-slate-950"
                          title="Dealer for this hand"
                        >
                          D
                        </span>
                      )}{' '}
                      •{' '}
                      {bidText ? `${bidText} • ` : ''}Won: {won}
                      {allSpadesBidsMade && (
                        <span className="ml-2 text-amber-300">
                          • Total Bid: {totalSpadesBid} •{' '}
                          {bagsLeft >= 0
                            ? `Bags Left: ${bagsLeft}`
                            : `Overbid: ${Math.abs(bagsLeft)}`}
                        </span>
                      )}
                      {isMyTurn && ' — Your Turn'}
                    </div>
                    <TrickStack
                      count={won}
                      cardBackDesign={session?.preferences?.cardBack}
                      cardBackUrl={session?.preferences?.customCardBackUrl}
                      onClick={() =>
                        game.lastCompletedTrick && setShowLastTrickModal(true)
                      }
                    />
                    {game.canClaim && !postBidPause && (
                      <button
                        type="button"
                        onClick={() =>
                          sendMessage({
                            type: 'GAME_ACTION',
                            action: {
                              type: 'CLAIM_REMAINING',
                              seat: viewerSeat,
                            },
                          })
                        }
                        className="cursor-pointer rounded-xl bg-gradient-to-r from-amber-400 to-yellow-300 px-3 py-1.5 text-xs font-black text-slate-950 shadow-[0_0_16px_rgba(251,191,36,0.5)] transition hover:brightness-110 active:scale-95"
                        title="All remaining cards in your hand are guaranteed winners"
                      >
                        Claim Remaining Tricks
                      </button>
                    )}
                  </div>
                  {game.gameType === 'spades' &&
                  game.phase === 'BIDDING' &&
                  !game.handRevealed[viewerSeat] ? (
                    <div className="flex flex-col items-center gap-2 pt-1 pb-0.5">
                      {!isMyTurn && (
                        <button
                          type="button"
                          onClick={() =>
                            sendMessage({
                              type: 'GAME_ACTION',
                              action: {
                                type: 'LOOK_AT_HAND',
                                seat: viewerSeat,
                              },
                            })
                          }
                          className="cursor-pointer rounded-lg border border-amber-400/50 bg-slate-900/90 px-3 py-1 text-xs font-semibold text-amber-200 shadow hover:bg-slate-800"
                        >
                          Look at Cards (Forfeit Blind Nil)
                        </button>
                      )}
                      <div className="flex items-end justify-center pt-1 pb-0.5">
                        {Array.from(
                          { length: game.handCounts[southSeat.seat] },
                          (_, idx) => {
                            const total = game.handCounts[southSeat.seat];
                            const mid = (total - 1) / 2;
                            const offset = idx - mid;
                            const angle =
                              total > 1 ? offset * (total > 9 ? 1.7 : 2.3) : 0;
                            const arcDrop =
                              Math.abs(offset) * Math.abs(offset) * 0.55;
                            return (
                              <div
                                key={idx}
                                className="first:ml-0 -ml-[clamp(2.45rem,8.8vw,6.25rem)] lg:-ml-[6.25rem]"
                                style={{
                                  transform: `translateY(${arcDrop}px) rotate(${angle}deg)`,
                                  transformOrigin: 'bottom center',
                                  zIndex: idx + 1,
                                }}
                              >
                                <CardBack
                                  size="lg"
                                  cardBackDesign={session?.preferences?.cardBack}
                                  cardBackUrl={
                                    session?.preferences?.customCardBackUrl
                                  }
                                />
                              </div>
                            );
                          }
                        )}
                      </div>
                    </div>
                  ) : (
                    <div
                      className={
                        game.revealedStartingHands ? 'cursor-zoom-in' : ''
                      }
                      onMouseEnter={() =>
                        game.revealedStartingHands &&
                        setHoveredRevealSeat(southSeat.seat)
                      }
                      onMouseLeave={() =>
                        setHoveredRevealSeat((prev) =>
                          prev === southSeat.seat ? null : prev
                        )
                      }
                    >
                      <FannedPlayerHand
                        cards={
                          game.revealedStartingHands
                            ? game.revealedStartingHands[southSeat.seat]
                            : game.myHand
                        }
                    legalCards={
                      game.revealedStartingHands || postBidPause
                        ? []
                        : legalCards
                    }
                    selectedCards={
                      game.gameType === 'euchre' &&
                      game.phase === 'GO_UNDER_DISCARD'
                        ? goUnderSelected
                        : []
                    }
                    isMyTurn={
                      game.revealedStartingHands || postBidPause
                        ? false
                        : isMyTurn
                    }
                    handNumber={game.handNumber}
                    gameType={game.gameType}
                    cardSize={game.revealedStartingHands ? 'reveal' : 'lg'}
                    trumpSuit={
                      game.gameType === 'euchre'
                        ? (game.trumpSuit ??
                          (game.phase === 'CALL_TRUMP_R1' ||
                          game.phase === 'GO_UNDER_DISCARD'
                            ? game.turnedUpCard.suit
                            : null))
                        : null
                    }
                    onPlayCard={(card) => {
                      if (game.revealedStartingHands) return;
                      if (
                        game.gameType === 'euchre' &&
                        game.phase === 'GO_UNDER_DISCARD'
                      ) {
                        setGoUnderSelected((prev) => {
                          if (prev.some((c) => cardsEqual(c, card))) {
                            return prev.filter((c) => !cardsEqual(c, card));
                          }
                          if (prev.length >= 3) return prev;
                          return [...prev, card];
                        });
                        return;
                      }
                      if (
                        game.gameType === 'euchre' &&
                        game.phase === 'DEALER_DISCARD'
                      ) {
                        sendMessage({
                          type: 'GAME_ACTION',
                          action: {
                            type: 'DEALER_DISCARD',
                            seat: viewerSeat,
                            card,
                          },
                        });
                      } else {
                        sendMessage({
                          type: 'GAME_ACTION',
                          action: {
                            type: 'PLAY_CARD',
                            seat: viewerSeat,
                            card,
                          },
                        });
                      }
                    }}
                  />
                    </div>
                  )}
                </div>
              );
            })()}
              </>
            )}
          </div>
          </div>
          </div>

          {/* Side Rail Soundboard (tabbed on mobile, side rail on desktop) */}
          <aside
            className={`min-h-0 shrink-0 flex-col gap-2.5 rounded-2xl border border-slate-700/80 bg-slate-900/90 p-3.5 shadow-[0_18px_40px_rgba(0,0,0,0.6)] ring-1 ring-white/5 backdrop-blur-md ${
              stageLayout !== null
                ? 'flex w-64'
                : `w-full lg:w-64 ${mobileTab === 'soundboard' ? 'flex flex-1 lg:flex-none' : 'hidden lg:flex'}`
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                Soundboard
              </h3>
              <button
                type="button"
                onClick={() => setSoundboardMuted((m) => !m)}
                className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                  soundboardMuted
                    ? 'bg-rose-900/80 text-rose-200'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {soundboardMuted ? 'Muted' : 'Mute'}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[11px] text-slate-400">Vol</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={soundboardVolume}
                onChange={(e) => setSoundboardVolume(Number(e.target.value))}
                className="w-full accent-emerald-500"
              />
            </div>

            <div
              className={`grid min-h-0 flex-1 gap-1.5 overflow-y-auto pr-0.5 ${
                stageLayout !== null ? 'grid-cols-2' : 'grid-cols-3 lg:grid-cols-2'
              }`}
            >
              {SOUNDBOARD_CLIPS.map((clip) => (
                <button
                  key={clip.id}
                  type="button"
                  onClick={() => {
                    const payloadId =
                      clip.filenames && clip.filenames.length > 0
                        ? `${clip.id}:${Math.floor(Math.random() * clip.filenames.length)}`
                        : clip.id;
                    sendMessage({ type: 'SOUNDBOARD_PLAY', clipId: payloadId });
                  }}
                  className="flex cursor-pointer items-center justify-center rounded-xl border border-slate-700/80 bg-gradient-to-b from-slate-800/90 to-slate-900/95 px-2 py-2.5 text-center text-[11px] font-semibold text-slate-200 shadow transition hover:border-emerald-400/70 hover:from-slate-700/90 hover:to-slate-800 active:scale-95"
                >
                  {clip.label}
                </button>
              ))}
            </div>

            {lastSbEvent && (
              <div className="mt-auto rounded-lg bg-slate-950/70 px-2.5 py-1.5 text-[11px] text-slate-300">
                {lastSbEvent}
              </div>
            )}
          </aside>
        </div>
        </div>
      )}

      {/* Local-only Previous Completed Trick Modal */}
      {showLastTrickModal && game?.lastCompletedTrick && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setShowLastTrickModal(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-emerald-400">
                Previous Trick (#{game.lastCompletedTrick.trickNumber})
              </h3>
              <button
                type="button"
                onClick={() => setShowLastTrickModal(false)}
                className="rounded bg-slate-800 px-2.5 py-1 text-xs hover:bg-slate-700"
              >
                Close
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Won by{' '}
              <span className="font-semibold text-slate-200">
                {roomState.seats[game.lastCompletedTrick.winner].displayName}
              </span>
            </p>
            <div className="mx-auto mt-4 grid w-72 grid-cols-3 grid-rows-3 items-center justify-items-center gap-2 sm:w-88">
              {(['north', 'west', 'east', 'south'] as const).map((pos) => {
                const play = game.lastCompletedTrick!.cards.find(
                  (p) => getRelativePosition(viewerSeat, p.seat) === pos
                );
                const gridPos =
                  pos === 'north'
                    ? 'col-start-2 row-start-1'
                    : pos === 'west'
                      ? 'col-start-1 row-start-2'
                      : pos === 'east'
                        ? 'col-start-3 row-start-2'
                        : 'col-start-2 row-start-3';

                if (!play) return <div key={pos} className={gridPos} />;
                const isWinner =
                  play.seat === game.lastCompletedTrick?.winner;

                return (
                  <div
                    key={pos}
                    className={`${gridPos} flex flex-col items-center gap-1`}
                  >
                    <PlayingCard
                      card={play.card}
                      size="md"
                      playable={isWinner}
                      disabled
                    />
                    <span
                      className={`text-xs ${
                        isWinner
                          ? 'font-bold text-emerald-400'
                          : 'text-slate-300'
                      }`}
                    >
                      {roomState.seats[play.seat].displayName}
                      {isWinner ? ' ★' : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Local-only Complete Game Scoring Modal */}
      {showScoreSheetModal && game && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setShowScoreSheetModal(false)}
        >
          <div
            className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-emerald-400">
                Complete Game Scoring ({game.gameType.toUpperCase()})
              </h3>
              <button
                type="button"
                onClick={() => setShowScoreSheetModal(false)}
                className="rounded bg-slate-800 px-2.5 py-1 text-xs hover:bg-slate-700"
              >
                Close
              </button>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-950/70 px-4 py-2 text-sm">
              <span>
                <strong className="text-emerald-400">{nsTeamName}:</strong>{' '}
                {game.scores.NS}
                {game.gameType === 'spades' && ` (${game.bags.NS} bags)`}
              </span>
              <span>
                <strong className="text-sky-400">{ewTeamName}:</strong>{' '}
                {game.scores.EW}
                {game.gameType === 'spades' && ` (${game.bags.EW} bags)`}
              </span>
            </div>

            {(game.handHistory ?? []).length === 0 ? (
              <p className="mt-4 text-center text-sm text-slate-400">
                No completed hands yet. Scoring will appear here after Hand #1.
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2 pr-3">Hand</th>
                      <th className="py-2 pr-3 text-emerald-300">
                        {nsTeamName}
                      </th>
                      <th className="py-2 pr-3">Pts</th>
                      <th className="py-2 pr-3">Total</th>
                      <th className="py-2 pr-3 text-sky-300">{ewTeamName}</th>
                      <th className="py-2 pr-3">Pts</th>
                      <th className="py-2">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {(() => {
                      let runningNS = 0;
                      let runningEW = 0;
                      const renderSpadesEvents = (
                        h: Extract<
                          (typeof game.handHistory)[number],
                          { bids: unknown }
                        >,
                        seats: [0 | 1 | 2 | 3, 0 | 1 | 2 | 3],
                        side: 'NS' | 'EW'
                      ) => {
                        const badges: Array<{
                          key: string;
                          label: string;
                          cls: string;
                        }> = [];
                        for (const s of seats) {
                          const name = roomState.seats[s]?.displayName ?? SEAT_NAMES[s];
                          const isBlind = h.blindNil[s];
                          const isNil = isBlind || h.bids[s] === 0;
                          if (isNil) {
                            const won = h.tricksTaken[s] === 0;
                            badges.push({
                              key: `nil-${s}`,
                              label: `${name}: ${isBlind ? 'Blind Nil' : 'Nil'} ${won ? 'Won' : 'Lost'}`,
                              cls: won
                                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                                : 'bg-rose-500/20 text-rose-300 border-rose-500/40',
                            });
                          }
                        }
                        const teamBid = h.bids[seats[0]] + h.bids[seats[1]];
                        const teamTricks =
                          h.tricksTaken[seats[0]] + h.tricksTaken[seats[1]];
                        if (teamBid >= 10) {
                          const made = teamTricks >= teamBid;
                          badges.push({
                            key: 'ten200',
                            label: made ? '10-for-200 Made' : '10-for-200 Set',
                            cls: made
                              ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                              : 'bg-rose-500/20 text-rose-300 border-rose-500/40',
                          });
                        } else if (teamBid > 0 && teamTricks < teamBid) {
                          badges.push({
                            key: 'set',
                            label: 'Set',
                            cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
                          });
                        }
                        if (h.bagPenaltyTriggered[side]) {
                          badges.push({
                            key: 'bagout',
                            label: 'Bag Out (-100)',
                            cls: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
                          });
                        }
                        return badges;
                      };

                      return game.gameType === 'spades'
                        ? game.handHistory.map((h) => {
                            runningNS += h.pointsDelta.NS;
                            runningEW += h.pointsDelta.EW;
                            const nsBid = h.bids[0] + h.bids[2];
                            const nsTricks = h.tricksTaken[0] + h.tricksTaken[2];
                            const ewBid = h.bids[1] + h.bids[3];
                            const ewTricks = h.tricksTaken[1] + h.tricksTaken[3];
                            const nsBadges = renderSpadesEvents(h, [0, 2], 'NS');
                            const ewBadges = renderSpadesEvents(h, [1, 3], 'EW');
                            return (
                              <tr key={h.handNumber}>
                                <td className="py-2 pr-3 font-semibold">
                                  #{h.handNumber}
                                </td>
                                <td className="py-2 pr-3 text-slate-300">
                                  <div>
                                    Bid {nsBid} / Won {nsTricks}
                                    {h.bagsDelta.NS > 0 && ` (+${h.bagsDelta.NS}b)`}
                                  </div>
                                  {nsBadges.length > 0 && (
                                    <div className="mt-1 flex flex-wrap gap-1">
                                      {nsBadges.map((b) => (
                                        <span
                                          key={b.key}
                                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${b.cls}`}
                                        >
                                          {b.label}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </td>
                                <td
                                  className={`py-2 pr-3 font-semibold ${
                                    h.pointsDelta.NS < 0
                                      ? 'text-rose-400'
                                      : 'text-emerald-400'
                                  }`}
                                >
                                  {h.pointsDelta.NS >= 0
                                    ? `+${h.pointsDelta.NS}`
                                    : h.pointsDelta.NS}
                                </td>
                                <td className="py-2 pr-3 font-bold text-emerald-300">
                                  {runningNS}
                                </td>
                                <td className="py-2 pr-3 text-slate-300">
                                  <div>
                                    Bid {ewBid} / Won {ewTricks}
                                    {h.bagsDelta.EW > 0 && ` (+${h.bagsDelta.EW}b)`}
                                  </div>
                                  {ewBadges.length > 0 && (
                                    <div className="mt-1 flex flex-wrap gap-1">
                                      {ewBadges.map((b) => (
                                        <span
                                          key={b.key}
                                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${b.cls}`}
                                        >
                                          {b.label}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </td>
                                <td
                                  className={`py-2 pr-3 font-semibold ${
                                    h.pointsDelta.EW < 0
                                      ? 'text-rose-400'
                                      : 'text-sky-400'
                                  }`}
                                >
                                  {h.pointsDelta.EW >= 0
                                    ? `+${h.pointsDelta.EW}`
                                    : h.pointsDelta.EW}
                                </td>
                                <td className="py-2 font-bold text-sky-300">
                                  {runningEW}
                                </td>
                              </tr>
                            );
                          })
                        : game.handHistory.map((h) => {
                            runningNS += h.pointsDelta.NS;
                            runningEW += h.pointsDelta.EW;
                            const callerName =
                              roomState.seats[h.callingSeat]?.displayName ??
                              SEAT_NAMES[h.callingSeat];
                            const renderEuchreSide = (side: 'NS' | 'EW') => {
                              const isMaker = h.makerTeam === side;
                              const badges: Array<{
                                key: string;
                                label: string;
                                cls: string;
                              }> = [];
                              if (isMaker) {
                                badges.push({
                                  key: 'maker',
                                  label: h.goingAlone
                                    ? `${callerName}: Alone`
                                    : `${callerName}: Maker`,
                                  cls: h.goingAlone
                                    ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40'
                                    : 'bg-slate-700/60 text-slate-200 border-slate-600',
                                });
                                if (h.wasEuchred) {
                                  badges.push({
                                    key: 'euchred',
                                    label: 'Euchred',
                                    cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
                                  });
                                } else if (h.wasMarch) {
                                  badges.push({
                                    key: 'march',
                                    label: h.goingAlone
                                      ? 'Loner March (+4)'
                                      : 'March (+2)',
                                    cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
                                  });
                                }
                              } else if (h.wasEuchred) {
                                badges.push({
                                  key: 'euchre-win',
                                  label: 'Euchre! (+2)',
                                  cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
                                });
                              }
                              return badges;
                            };
                            const nsBadges = renderEuchreSide('NS');
                            const ewBadges = renderEuchreSide('EW');
                            return (
                              <tr key={h.handNumber}>
                                <td className="py-2 pr-3 font-semibold">
                                  #{h.handNumber} (
                                  {h.isNoTrump
                                    ? 'NT'
                                    : h.trumpSuit
                                      ? SUIT_SYMBOL[h.trumpSuit]
                                      : '—'}
                                  )
                                </td>
                                <td className="py-2 pr-3 text-slate-300">
                                  <div>Won {h.tricksTaken.NS}</div>
                                  {nsBadges.length > 0 && (
                                    <div className="mt-1 flex flex-wrap gap-1">
                                      {nsBadges.map((b) => (
                                        <span
                                          key={b.key}
                                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${b.cls}`}
                                        >
                                          {b.label}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2 pr-3 font-semibold text-emerald-400">
                                  +{h.pointsDelta.NS}
                                </td>
                                <td className="py-2 pr-3 font-bold text-emerald-300">
                                  {runningNS}
                                </td>
                                <td className="py-2 pr-3 text-slate-300">
                                  <div>Won {h.tricksTaken.EW}</div>
                                  {ewBadges.length > 0 && (
                                    <div className="mt-1 flex flex-wrap gap-1">
                                      {ewBadges.map((b) => (
                                        <span
                                          key={b.key}
                                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${b.cls}`}
                                        >
                                          {b.label}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2 pr-3 font-semibold text-sky-400">
                                  +{h.pointsDelta.EW}
                                </td>
                                <td className="py-2 font-bold text-sky-300">
                                  {runningEW}
                                </td>
                              </tr>
                            );
                          });
                    })()}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
      {showProfileModal && (
        <ProfileModal
          session={session}
          displayNameInput={displayName}
          onEnsureSession={() =>
            initSession(displayName.trim() || 'Player')
          }
          onLinkProfileCode={linkProfileCode}
          onUpdateDisplayName={updateDisplayName}
          onUpdatePreferences={updatePreferences}
          onUploadCustomCardBack={uploadCustomCardBack}
          onOpenGameStats={(g) =>
            setActiveGameStats({ id: g.id, record: g })
          }
          onClose={() => setShowProfileModal(false)}
        />
      )}
      {activeGameStats && (
        <GameStatsModal
          gameId={activeGameStats.id}
          initialGame={activeGameStats.record}
          onClose={() => setActiveGameStats(null)}
        />
      )}
    </div>
  );
}
export default App;
