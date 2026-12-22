import {
  CardBackId,
  DEFAULT_PLAYER_PREFERENCES,
  FeltColor,
  GameRecord,
  PlayerGameStats,
  PlayerProfileSummary,
  Rank,
  Suit,
  TeamGameStats,
} from '@spades-night/shared';
import { useEffect, useState } from 'react';
import { UserSession } from '../stores/useRoomStore';
import { CARD_BACK_STYLES, FELT_THEMES } from '../theme/tableThemes';
import { usePwaInstall } from '../utils/pwaInstall';
import { CardBack } from './PlayingCard';

type ProfileTab = 'customize' | 'my_stats' | 'players' | 'teams' | 'games';

const RANKS: Rank[] = ['A', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4', '3', '2'];
const SUITS: Array<{ key: Suit; label: string; symbol: string; barClass: string }> = [
  { key: 'spades', label: 'Spades', symbol: '♠', barClass: 'bg-slate-300' },
  { key: 'hearts', label: 'Hearts', symbol: '♥', barClass: 'bg-rose-500' },
  { key: 'diamonds', label: 'Diamonds', symbol: '♦', barClass: 'bg-amber-400' },
  { key: 'clubs', label: 'Clubs', symbol: '♣', barClass: 'bg-emerald-400' },
];

async function resizeCardBackFile(
  file: File
): Promise<{ mimeType: 'image/png' | 'image/jpeg' | 'image/webp'; base64: string }> {
  const allowed = ['image/png', 'image/jpeg', 'image/webp'] as const;
  if (!allowed.includes(file.type as (typeof allowed)[number])) {
    throw new Error('Please choose a PNG, JPEG, or WebP image.');
  }
  if (file.size > 4 * 1024 * 1024) {
    throw new Error('Source image must be under 4 MB.');
  }

  const imgUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read image file.'));
      el.src = imgUrl;
    });

    const targetW = 350;
    const targetH = 490;
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');

    // Cover-fit into 5:7 card proportions
    const scale = Math.max(targetW / img.width, targetH / img.height);
    const drawW = img.width * scale;
    const drawH = img.height * scale;
    ctx.drawImage(
      img,
      (targetW - drawW) / 2,
      (targetH - drawH) / 2,
      drawW,
      drawH
    );

    const outMime: 'image/jpeg' | 'image/webp' =
      file.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
    const dataUrl = canvas.toDataURL(outMime, 0.85);
    const base64 = dataUrl.split(',')[1] ?? '';
    return { mimeType: outMime, base64 };
  } finally {
    URL.revokeObjectURL(imgUrl);
  }
}

function StatBox({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
      <div className="text-[11px] text-slate-400">{label}</div>
      <div className="mt-0.5 text-base font-bold text-white">{value}</div>
    </div>
  );
}

function formatPct(part: number, total: number): string {
  return total > 0 ? `${Math.round((part / total) * 100)}%` : '—';
}

function computeStreak(outcomes: boolean[]): {
  label: string;
  isWin: boolean | null;
} {
  if (outcomes.length === 0) return { label: '—', isWin: null };
  const first = outcomes[0];
  let count = 0;
  for (const won of outcomes) {
    if (won === first) count++;
    else break;
  }
  return { label: `${first ? 'W' : 'L'}${count}`, isWin: first };
}

function getPlayerStreak(
  games: GameRecord[],
  profileId: string,
  filter: 'all' | 'spades' | 'euchre'
) {
  const outcomes: boolean[] = [];
  for (const g of games) {
    if (filter !== 'all' && g.gameType !== filter) continue;
    const p = g.players.find((pl) => pl.profileId === profileId);
    if (!p) continue;
    outcomes.push(p.team === g.winnerTeam);
  }
  return computeStreak(outcomes);
}

function getTeamStreak(
  games: GameRecord[],
  playerIds: [string, string],
  gameType: 'spades' | 'euchre'
) {
  const outcomes: boolean[] = [];
  for (const g of games) {
    if (g.gameType !== gameType) continue;
    const p1 = g.players.find((pl) => pl.profileId === playerIds[0]);
    const p2 = g.players.find((pl) => pl.profileId === playerIds[1]);
    if (!p1 || !p2 || p1.team !== p2.team) continue;
    outcomes.push(p1.team === g.winnerTeam);
  }
  return computeStreak(outcomes);
}

function combineStats(a: PlayerGameStats, b: PlayerGameStats) {
  const gamesPlayed = a.gamesPlayed + b.gamesPlayed;
  const gamesWon = a.gamesWon + b.gamesWon;
  return {
    gamesPlayed,
    gamesWon,
    winRate: formatPct(gamesWon, gamesPlayed),
    lossRate: formatPct(gamesPlayed - gamesWon, gamesPlayed),
    handsPlayed: a.handsPlayed + b.handsPlayed,
    tricksWon: a.tricksWon + b.tricksWon,
    totalPoints: a.totalPoints + b.totalPoints,
  };
}

export function ProfileModal({
  session,
  displayNameInput,
  initialTab = 'customize',
  onEnsureSession,
  onLinkProfileCode,
  onUpdateDisplayName,
  onUpdatePreferences,
  onUploadCustomCardBack,
  onOpenGameStats,
  onClose,
}: {
  session: UserSession | null;
  displayNameInput: string;
  initialTab?: ProfileTab;
  onEnsureSession: () => Promise<UserSession>;
  onLinkProfileCode: (code: string, name?: string) => Promise<UserSession>;
  onUpdateDisplayName: (displayName: string) => Promise<UserSession>;
  onUpdatePreferences: (patch: {
    feltColor?: FeltColor;
    cardBack?: CardBackId;
  }) => Promise<void>;
  onUploadCustomCardBack: (
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp',
    base64: string
  ) => Promise<void>;
  onOpenGameStats: (game: GameRecord) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<ProfileTab>(initialTab);
  const [gameFilter, setGameFilter] = useState<'spades' | 'euchre'>('spades');
  const [boardFilter, setBoardFilter] = useState<'all' | 'spades' | 'euchre'>('all');
  const [players, setPlayers] = useState<PlayerProfileSummary[]>([]);
  const [teams, setTeams] = useState<TeamGameStats[]>([]);
  const [games, setGames] = useState<GameRecord[]>([]);
  const [myProfile, setMyProfile] = useState<PlayerProfileSummary | null>(null);
  const [nameDraft, setNameDraft] = useState(
    session?.displayName ?? displayNameInput ?? ''
  );
  const [linkCode, setLinkCode] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [installHelp, setInstallHelp] = useState<string | null>(null);
  const { canPrompt, isInstalled, promptInstall } = usePwaInstall();

  const prefs = session?.preferences ?? DEFAULT_PLAYER_PREFERENCES;

  const loadData = async (activeUserId?: string) => {
    try {
      const [statsRes, gamesRes] = await Promise.all([
        fetch('/api/stats'),
        fetch('/api/games'),
      ]);
      if (statsRes.ok) {
        const sData = (await statsRes.json()) as {
          players: PlayerProfileSummary[];
          teams: TeamGameStats[];
        };
        setPlayers(sData.players);
        setTeams(sData.teams);
        const uid = activeUserId ?? session?.userId;
        if (uid) {
          setMyProfile(sData.players.find((p) => p.profileId === uid) ?? null);
        }
      }
      if (gamesRes.ok) {
        const gData = (await gamesRes.json()) as { games: GameRecord[] };
        setGames(gData.games);
      }
    } catch {
      // Ignore transient errors
    }
  };

  useEffect(() => {
    setNameDraft(session?.displayName ?? displayNameInput ?? '');
  }, [session?.displayName, displayNameInput]);

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.userId]);

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const updated = await onUpdateDisplayName(nameDraft);
      setStatusMsg(`Saved display name as "${updated.displayName}".`);
      await loadData(updated.userId);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to update display name'
      );
    }
  };

  const handleFeltSelect = async (feltColor: FeltColor) => {
    setErrorMsg(null);
    if (!session) await onEnsureSession();
    await onUpdatePreferences({ feltColor });
  };

  const handleCardBackSelect = async (cardBack: CardBackId) => {
    setErrorMsg(null);
    if (!session) await onEnsureSession();
    await onUpdatePreferences({ cardBack });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setUploading(true);
    try {
      if (!session) await onEnsureSession();
      const { mimeType, base64 } = await resizeCardBackFile(file);
      await onUploadCustomCardBack(mimeType, base64);
      setStatusMsg('Custom card back uploaded!');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleLinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkCode.trim()) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const linked = await onLinkProfileCode(
        linkCode.trim(),
        displayNameInput.trim() || undefined
      );
      setLinkCode('');
      setStatusMsg(`Linked profile (${linked.profileCode})!`);
      await loadData(linked.userId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid profile code');
    }
  };

  const activeStats: PlayerGameStats | null = myProfile
    ? myProfile[gameFilter]
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-4">
          <div>
            <h2 className="text-lg font-bold text-emerald-400">
              Player Profile &amp; Stats
            </h2>
            <p className="text-xs text-slate-400">
              {session
                ? `${session.displayName}${session.profileCode ? ` • Profile Code: ${session.profileCode}` : ''}`
                : 'Customize your table or view leaderboards'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold hover:bg-slate-700"
          >
            Close
          </button>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap gap-1 border-b border-slate-800 bg-slate-950/60 px-5 py-2">
          {(
            [
              ['customize', 'Customize & Sync'],
              ['my_stats', 'My Stats'],
              ['players', 'Players'],
              ['teams', 'Teams'],
              ['games', 'Game History'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === id
                  ? 'bg-emerald-500 text-slate-950 shadow'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {errorMsg && (
            <div className="mb-3 rounded-lg bg-rose-950/70 px-3 py-2 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}
          {statusMsg && (
            <div className="mb-3 rounded-lg bg-emerald-950/70 px-3 py-2 text-xs text-emerald-200">
              {statusMsg}
            </div>
          )}

          {tab === 'customize' && (
            <div className="space-y-6">
              {/* Saved Display Name */}
              <form
                onSubmit={(e) => void handleSaveName(e)}
                className="rounded-xl border border-slate-800 bg-slate-950/70 p-4"
              >
                <h3 className="text-sm font-bold text-slate-200">
                  Saved Display Name
                </h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  Stored on your profile and used as your default name across logins.
                </p>
                <div className="mt-3 flex gap-2">
                  <input
                    type="text"
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    placeholder="Enter display name"
                    maxLength={24}
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs outline-none focus:border-emerald-400"
                  />
                  <button
                    type="submit"
                    className="cursor-pointer rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    Save Name
                  </button>
                </div>
              </form>

              {/* Felt Color */}
              <div>
                <h3 className="text-sm font-bold text-slate-200">
                  Table Felt Color
                </h3>
                <p className="text-xs text-slate-400">
                  Saved to your profile across sessions.
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                  {Object.values(FELT_THEMES).map((theme) => {
                    const active = prefs.feltColor === theme.id;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => void handleFeltSelect(theme.id)}
                        className={`flex cursor-pointer flex-col items-center gap-2 rounded-xl border p-3 text-xs font-semibold transition ${
                          active
                            ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/50'
                            : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-600'
                        }`}
                      >
                        <span
                          className="h-8 w-full rounded-lg border border-white/15 shadow-inner"
                          style={{ backgroundColor: theme.swatchColor }}
                        />
                        <span>{theme.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Card Back Design */}
              <div>
                <h3 className="text-sm font-bold text-slate-200">
                  Card Back Design
                </h3>
                <p className="text-xs text-slate-400">
                  Choose a classic pattern or upload your own image (PNG, JPEG, or WebP, max 512 KB).
                </p>
                <div className="mt-3 grid grid-cols-3 gap-2.5 sm:grid-cols-6">
                  {Object.values(CARD_BACK_STYLES).map((cb) => {
                    const active = prefs.cardBack === cb.id;
                    return (
                      <button
                        key={cb.id}
                        type="button"
                        onClick={() => void handleCardBackSelect(cb.id)}
                        className={`flex cursor-pointer flex-col items-center gap-2 rounded-xl border p-2.5 text-[11px] font-semibold transition ${
                          active
                            ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/50'
                            : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-600'
                        }`}
                      >
                        <CardBack size="sm" cardBackDesign={cb.id} />
                        <span className="text-center leading-tight">
                          {cb.label}
                        </span>
                      </button>
                    );
                  })}

                  {/* Custom uploaded slot */}
                  <div
                    className={`flex flex-col items-center justify-between gap-2 rounded-xl border p-2.5 text-[11px] font-semibold ${
                      prefs.cardBack === 'custom'
                        ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/50'
                        : 'border-slate-800 bg-slate-950/60 text-slate-300'
                    }`}
                  >
                    {prefs.customCardBackUrl ? (
                      <button
                        type="button"
                        onClick={() => void handleCardBackSelect('custom')}
                        className="cursor-pointer"
                      >
                        <CardBack
                          size="sm"
                          cardBackDesign="custom"
                          cardBackUrl={prefs.customCardBackUrl}
                        />
                      </button>
                    ) : (
                      <div className="flex h-12 w-8 items-center justify-center rounded border border-dashed border-slate-700 text-[10px] text-slate-500">
                        Custom
                      </div>
                    )}
                    <label className="cursor-pointer rounded bg-slate-800 px-2 py-1 text-[10px] font-semibold text-slate-200 hover:bg-slate-700">
                      {uploading ? 'Uploading...' : 'Upload'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) => void handleFileUpload(e)}
                        disabled={uploading}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
              </div>

              {/* Cross-Device Profile Sync */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                <h3 className="text-sm font-bold text-slate-200">
                  Cross-Device Profile Sync
                </h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  Your stats and preferences follow your profile even if you change your nickname. Use your Profile Code to link another browser or phone.
                </p>
                {session?.profileCode ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-sm font-bold tracking-widest text-emerald-300">
                      {session.profileCode}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(session.profileCode!);
                        setStatusMsg('Profile code copied!');
                      }}
                      className="cursor-pointer rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold hover:bg-slate-700"
                    >
                      Copy Code
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => void onEnsureSession()}
                    className="mt-3 cursor-pointer rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    Generate My Profile
                  </button>
                )}

                <form onSubmit={(e) => void handleLinkSubmit(e)} className="mt-3 flex gap-2">
                  <input
                    type="text"
                    value={linkCode}
                    onChange={(e) => setLinkCode(e.target.value.toUpperCase())}
                    placeholder="Enter Profile Code (e.g. ABCD1234)"
                    maxLength={12}
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs uppercase tracking-wider outline-none focus:border-emerald-400"
                  />
                  <button
                    type="submit"
                    className="cursor-pointer rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                  >
                    Link Profile
                  </button>
                </form>
                <div className="mt-3 border-t border-slate-800/80 pt-3">
                  <a
                    href="/api/backup"
                    download="spadesnight-backup.json"
                    className="inline-block rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:border-emerald-400/50 hover:text-emerald-300"
                  >
                    Download Portable Data Backup (.json)
                  </a>
                </div>
              </div>

              {/* Install as App */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-200">
                      Install as App
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Add SpadesNight to your home screen or desktop for full-screen app launch.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isInstalled}
                    onClick={async () => {
                      setInstallHelp(null);
                      const result = await promptInstall();
                      if (result === 'accepted') {
                        setStatusMsg('SpadesNight installed!');
                      } else if (result === 'unavailable') {
                        const isIos = /iPad|iPhone|iPod/.test(
                          navigator.userAgent
                        );
                        setInstallHelp(
                          isIos
                            ? 'On iPhone/iPad Safari, tap the Share button and choose "Add to Home Screen".'
                            : 'Use your browser’s Install App icon in the address bar or browser menu (e.g. "Install SpadesNight") to install.'
                        );
                      }
                    }}
                    className={`rounded-lg px-4 py-2 text-xs font-bold transition ${
                      isInstalled
                        ? 'cursor-default border border-emerald-500/40 bg-emerald-950/50 text-emerald-300'
                        : canPrompt
                          ? 'cursor-pointer bg-emerald-500 text-slate-950 shadow hover:bg-emerald-400'
                          : 'cursor-pointer border border-slate-700 bg-slate-800 text-slate-200 hover:border-emerald-400/60 hover:bg-slate-700'
                    }`}
                  >
                    {isInstalled
                      ? 'Installed as App ✓'
                      : 'Install SpadesNight App'}
                  </button>
                </div>
                {installHelp && (
                  <p className="mt-2.5 rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-2 text-xs text-amber-200">
                    {installHelp}
                  </p>
                )}
              </div>
            </div>
          )}

          {tab === 'my_stats' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex gap-1.5">
                  {(['spades', 'euchre'] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setGameFilter(g)}
                      className={`cursor-pointer rounded-lg px-3 py-1 text-xs font-semibold capitalize ${
                        gameFilter === g
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              </div>

              {!activeStats ? (
                <p className="py-8 text-center text-sm text-slate-400">
                  Play a hand or create a profile to start tracking your stats!
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <StatBox label="Games Played" value={activeStats.gamesPlayed} />
                    <StatBox label="Games Won" value={activeStats.gamesWon} />
                    <StatBox
                      label="Win %"
                      value={formatPct(activeStats.gamesWon, activeStats.gamesPlayed)}
                    />
                    <StatBox
                      label="Loss %"
                      value={formatPct(
                        activeStats.gamesPlayed - activeStats.gamesWon,
                        activeStats.gamesPlayed
                      )}
                    />
                    <StatBox
                      label="Current Streak"
                      value={
                        myProfile
                          ? getPlayerStreak(games, myProfile.profileId, gameFilter)
                              .label
                          : '—'
                      }
                    />
                    <StatBox label="Hands" value={activeStats.handsPlayed} />
                    <StatBox label="Tricks Won" value={activeStats.tricksWon} />
                    <StatBox label="Total Points" value={activeStats.totalPoints} />
                  </div>

                  {gameFilter === 'spades' ? (
                    <div>
                      <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                        Spades Hand Specifics
                      </h4>
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                        <StatBox label="Total Bid" value={activeStats.totalBid} />
                        <StatBox
                          label="Team Bids Made / Set"
                          value={`${activeStats.bidsMade} / ${activeStats.bidsSet}`}
                        />
                        <StatBox
                          label="Nil (Made / Att)"
                          value={`${activeStats.nilMade} / ${activeStats.nilAttempted}`}
                        />
                        <StatBox
                          label="Blind Nil (Made / Att)"
                          value={`${activeStats.blindNilMade} / ${activeStats.blindNilAttempted}`}
                        />
                        <StatBox
                          label="10-for-200 Made"
                          value={activeStats.tenForTwoHundredMade}
                        />
                        <StatBox label="Total Bags" value={activeStats.totalBags} />
                        <StatBox
                          label="Bag Penalties"
                          value={activeStats.bagPenalties}
                        />
                        <StatBox label="Claims Made" value={activeStats.claimsMade} />
                      </div>
                    </div>
                  ) : (
                    <div>
                      <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                        Euchre Hand Specifics
                      </h4>
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                        <StatBox
                          label="Makers (Made / Att)"
                          value={`${activeStats.makersMade} / ${activeStats.makersAttempted}`}
                        />
                        <StatBox
                          label="Euchres Inflicted"
                          value={activeStats.euchresInflicted}
                        />
                        <StatBox
                          label="Euchres Suffered"
                          value={activeStats.euchresSuffered}
                        />
                        <StatBox
                          label="Loners (Made / Att)"
                          value={`${activeStats.lonersMade} / ${activeStats.lonersAttempted}`}
                        />
                        <StatBox label="Marches" value={activeStats.marches} />
                        <StatBox
                          label="Went Under"
                          value={activeStats.wentUnderCount}
                        />
                        <StatBox
                          label="Bowers Dealt"
                          value={activeStats.bowersDealt}
                        />
                      </div>
                    </div>
                  )}

                  {/* Card Distribution */}
                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                        Dealt Card Distribution
                      </h4>
                      <span className="text-xs text-slate-400">
                        {activeStats.cardDistribution.cardsDealt} cards dealt
                      </span>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {SUITS.map((s) => {
                        const count = activeStats.cardDistribution.suitCounts[s.key] ?? 0;
                        const total = activeStats.cardDistribution.cardsDealt || 1;
                        const pct = Math.round((count / total) * 100);
                        return (
                          <div key={s.key} className="space-y-1 text-xs">
                            <div className="flex justify-between text-slate-300">
                              <span>
                                {s.symbol} {s.label}
                              </span>
                              <span>
                                {count} ({activeStats.cardDistribution.cardsDealt > 0 ? `${pct}%` : '0%'})
                              </span>
                            </div>
                            <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                              <div
                                className={`h-full ${s.barClass}`}
                                style={{
                                  width: `${activeStats.cardDistribution.cardsDealt > 0 ? pct : 0}%`,
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="mt-4 flex flex-wrap gap-1.5">
                      {RANKS.map((r) => (
                        <div
                          key={r}
                          className="min-w-[2.5rem] rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-center text-[11px]"
                        >
                          <div className="font-bold text-slate-300">{r}</div>
                          <div className="text-emerald-300">
                            {activeStats.cardDistribution.rankCounts[r] ?? 0}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'players' && (
            <div className="space-y-3">
              <div className="flex gap-1.5">
                {(['all', 'spades', 'euchre'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setBoardFilter(f)}
                    className={`cursor-pointer rounded-lg px-3 py-1 text-xs font-semibold capitalize ${
                      boardFilter === f
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
              {players.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-400">
                  No player stats recorded yet.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/50">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 text-slate-400">
                      <tr>
                        <th className="px-3 py-2">Player</th>
                        <th className="px-3 py-2">Games</th>
                        <th className="px-3 py-2">Wins</th>
                        <th className="px-3 py-2">Win %</th>
                        <th className="px-3 py-2">Loss %</th>
                        <th className="px-3 py-2">Streak</th>
                        <th className="px-3 py-2">Hands</th>
                        <th className="px-3 py-2">Tricks</th>
                        <th className="px-3 py-2">Points</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {players.map((p) => {
                        const row =
                          boardFilter === 'all'
                            ? combineStats(p.spades, p.euchre)
                            : {
                                ...p[boardFilter],
                                winRate: formatPct(
                                  p[boardFilter].gamesWon,
                                  p[boardFilter].gamesPlayed
                                ),
                                lossRate: formatPct(
                                  p[boardFilter].gamesPlayed -
                                    p[boardFilter].gamesWon,
                                  p[boardFilter].gamesPlayed
                                ),
                              };
                        const streak = getPlayerStreak(
                          games,
                          p.profileId,
                          boardFilter
                        );
                        return (
                          <tr key={p.profileId}>
                            <td className="px-3 py-2 font-semibold text-slate-200">
                              {p.displayName}
                              {p.profileId === session?.userId && (
                                <span className="ml-1.5 text-[10px] text-emerald-400">
                                  (You)
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2">{row.gamesPlayed}</td>
                            <td className="px-3 py-2 text-emerald-300">
                              {row.gamesWon}
                            </td>
                            <td className="px-3 py-2">{row.winRate}</td>
                            <td className="px-3 py-2 text-rose-300">
                              {row.lossRate}
                            </td>
                            <td
                              className={`px-3 py-2 font-bold ${
                                streak.isWin === true
                                  ? 'text-emerald-400'
                                  : streak.isWin === false
                                    ? 'text-rose-400'
                                    : 'text-slate-500'
                              }`}
                            >
                              {streak.label}
                            </td>
                            <td className="px-3 py-2">{row.handsPlayed}</td>
                            <td className="px-3 py-2">{row.tricksWon}</td>
                            <td className="px-3 py-2">{row.totalPoints}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'teams' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex gap-1.5">
                  {(['all', 'spades', 'euchre'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setBoardFilter(f)}
                      className={`cursor-pointer rounded-lg px-3 py-1 text-xs font-semibold capitalize ${
                        boardFilter === f
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] text-slate-400">
                  Human-only partnerships
                </span>
              </div>
              {teams.filter((t) => boardFilter === 'all' || t.gameType === boardFilter).length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-400">
                  No human-only team stats recorded yet.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/50">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 text-slate-400">
                      <tr>
                        <th className="px-3 py-2">Team</th>
                        <th className="px-3 py-2">Game</th>
                        <th className="px-3 py-2">Games</th>
                        <th className="px-3 py-2">Wins</th>
                        <th className="px-3 py-2">Win %</th>
                        <th className="px-3 py-2">Loss %</th>
                        <th className="px-3 py-2">Streak</th>
                        <th className="px-3 py-2">Hands</th>
                        <th className="px-3 py-2">Points</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {teams
                        .filter(
                          (t) => boardFilter === 'all' || t.gameType === boardFilter
                        )
                        .map((t) => {
                          const streak = getTeamStreak(
                            games,
                            t.playerIds,
                            t.gameType
                          );
                          return (
                            <tr key={t.key}>
                              <td className="px-3 py-2 font-semibold text-slate-200">
                                {t.players[0]} &amp; {t.players[1]}
                              </td>
                              <td className="px-3 py-2 uppercase text-slate-400">
                                {t.gameType}
                              </td>
                              <td className="px-3 py-2">{t.gamesPlayed}</td>
                              <td className="px-3 py-2 text-emerald-300">
                                {t.gamesWon}
                              </td>
                              <td className="px-3 py-2">
                                {formatPct(t.gamesWon, t.gamesPlayed)}
                              </td>
                              <td className="px-3 py-2 text-rose-300">
                                {formatPct(
                                  t.gamesPlayed - t.gamesWon,
                                  t.gamesPlayed
                                )}
                              </td>
                              <td
                                className={`px-3 py-2 font-bold ${
                                  streak.isWin === true
                                    ? 'text-emerald-400'
                                    : streak.isWin === false
                                      ? 'text-rose-400'
                                      : 'text-slate-500'
                                }`}
                              >
                                {streak.label}
                              </td>
                              <td className="px-3 py-2">{t.handsPlayed}</td>
                              <td className="px-3 py-2">{t.totalPoints}</td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'games' && (
            <div className="space-y-2.5">
              {games.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-400">
                  No completed games recorded yet.
                </p>
              ) : (
                games.map((g) => {
                  const nsNames = g.players
                    .filter((p) => p.team === 'NS')
                    .map((p) => p.displayName)
                    .join(' & ');
                  const ewNames = g.players
                    .filter((p) => p.team === 'EW')
                    .map((p) => p.displayName)
                    .join(' & ');
                  return (
                    <div
                      key={g.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3 text-xs"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-300">
                            {g.gameType}
                          </span>
                          <span className="font-semibold text-slate-200">
                            {nsNames} ({g.finalScores.NS}) vs {ewNames} ({g.finalScores.EW})
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] text-slate-400">
                          Room {g.roomCode} • {g.handCount} hands •{' '}
                          {new Date(g.completedAt).toLocaleString()}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenGameStats(g)}
                        className="cursor-pointer rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                      >
                        Game Stats
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
