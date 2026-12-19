import { GameRecord, Suit } from '@spades-night/shared';
import { useEffect, useState } from 'react';

const SUIT_META: Array<{ key: Suit; symbol: string; color: string }> = [
  { key: 'spades', symbol: '♠', color: 'text-slate-200' },
  { key: 'hearts', symbol: '♥', color: 'text-rose-400' },
  { key: 'diamonds', symbol: '♦', color: 'text-rose-400' },
  { key: 'clubs', symbol: '♣', color: 'text-slate-200' },
];

export function GameStatsModal({
  gameId,
  initialGame,
  onClose,
}: {
  gameId: string;
  initialGame?: GameRecord | null;
  onClose: () => void;
}) {
  const [game, setGame] = useState<GameRecord | null>(initialGame ?? null);
  const [loading, setLoading] = useState(!initialGame);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialGame && initialGame.id === gameId) {
      setGame(initialGame);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/games/${encodeURIComponent(gameId)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('Game stats not found');
        const data = (await res.json()) as { game: GameRecord };
        if (!cancelled) setGame(data.game);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load game stats');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [gameId, initialGame]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div>
            <h3 className="text-lg font-bold text-emerald-400">
              Individual Game Stats
            </h3>
            {game && (
              <p className="text-xs text-slate-400">
                Room {game.roomCode} • {game.gameType.toUpperCase()} •{' '}
                {game.handCount} hands •{' '}
                {new Date(game.completedAt).toLocaleString()}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold hover:bg-slate-700"
          >
            Close
          </button>
        </div>

        {loading && (
          <p className="py-8 text-center text-sm text-slate-400">
            Loading game stats...
          </p>
        )}
        {error && (
          <p className="py-6 text-center text-sm text-rose-400">{error}</p>
        )}

        {game && (
          <div className="mt-4 space-y-5">
            {/* Final Score Banner */}
            <div className="grid grid-cols-2 gap-3">
              {(['NS', 'EW'] as const).map((side) => {
                const pair = game.players
                  .filter((p) => p.team === side)
                  .map((p) => p.displayName)
                  .join(' & ');
                const isWinner = game.winnerTeam === side;
                return (
                  <div
                    key={side}
                    className={`rounded-xl border p-3 ${
                      isWinner
                        ? 'border-emerald-400/60 bg-emerald-950/35'
                        : 'border-slate-800 bg-slate-950/60'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-300">
                        {pair}
                      </span>
                      {isWinner && (
                        <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                          WINNER
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-2xl font-black text-white">
                      {game.finalScores[side]}
                      {game.finalBags && (
                        <span className="ml-2 text-xs font-normal text-slate-400">
                          ({game.finalBags[side]} bags)
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Player Breakdown */}
            <div>
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                Player Breakdown &amp; Dealt Suit Distribution
              </h4>
              <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/50">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="px-3 py-2">Player</th>
                      <th className="px-3 py-2">Tricks</th>
                      {game.gameType === 'spades' ? (
                        <>
                          <th className="px-3 py-2">Total Bid</th>
                          <th className="px-3 py-2">Nil</th>
                          <th className="px-3 py-2">Blind Nil</th>
                        </>
                      ) : (
                        <>
                          <th className="px-3 py-2">Makers</th>
                          <th className="px-3 py-2">Loners</th>
                        </>
                      )}
                      <th className="px-3 py-2">Cards Dealt</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {game.players.map((p) => (
                      <tr key={p.seat}>
                        <td className="px-3 py-2 font-semibold text-slate-200">
                          {p.displayName}
                          {p.isBot && (
                            <span className="ml-1.5 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                              BOT
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-emerald-300">
                          {p.tricksWon}
                        </td>
                        {game.gameType === 'spades' ? (
                          <>
                            <td className="px-3 py-2 text-slate-300">
                              {p.totalBid}
                            </td>
                            <td className="px-3 py-2 text-slate-300">
                              {p.nilMade}/{p.nilAttempted}
                            </td>
                            <td className="px-3 py-2 text-slate-300">
                              {p.blindNilMade}/{p.blindNilAttempted}
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="px-3 py-2 text-slate-300">
                              {p.makersMade}/{p.makersAttempted}
                            </td>
                            <td className="px-3 py-2 text-slate-300">
                              {p.lonersMade}/{p.lonersAttempted}
                            </td>
                          </>
                        )}
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2">
                            {SUIT_META.map((sm) => (
                              <span key={sm.key} className={sm.color}>
                                {sm.symbol}
                                {p.cardDistribution.suitCounts[sm.key] ?? 0}
                              </span>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
