import { useEffect, useRef, useState } from 'react';

export function VideoPod({
  displayName,
  stream,
  isSelf = false,
  isBot = false,
  camEnabled = false,
  micEnabled = false,
  nudged = false,
  showNameBadge = false,
  className = '',
}: {
  displayName: string;
  stream: MediaStream | null;
  isSelf?: boolean;
  isBot?: boolean;
  camEnabled?: boolean;
  micEnabled?: boolean;
  nudged?: boolean;
  showNameBadge?: boolean;
  className?: string;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [locallyMuted, setLocallyMuted] = useState(false);

  const hasVideo = Boolean(stream && camEnabled && stream.getVideoTracks().length > 0);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (stream) {
      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }
      void el.play().catch(() => {});
    } else {
      el.srcObject = null;
    }
  }, [stream, hasVideo]);
  const initials = displayName
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const sizeClass = isSelf
    ? 'w-20 lg:w-40 aspect-video'
    : 'w-28 lg:w-64 aspect-video';
  const avatarSizeClass = isSelf
    ? 'h-6 w-6 text-[10px] lg:h-9 lg:w-9 lg:text-xs'
    : 'h-8 w-8 text-xs lg:h-12 lg:w-12 lg:text-base';

  return (
    <div
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-slate-600/80 bg-slate-900 shadow-[0_12px_30px_rgba(0,0,0,0.65)] ring-1 ring-white/10 ${className || sizeClass}`}
    >
      {stream && (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={isSelf || locallyMuted}
          className={`h-full w-full bg-black object-contain ${isSelf ? '-scale-x-100' : ''} ${
            hasVideo ? 'block' : 'hidden'
          }`}
        />
      )}

      {!hasVideo && (
        <div className="flex flex-col items-center justify-center text-slate-300">
          <span
            className={`flex items-center justify-center rounded-full bg-slate-800 font-bold text-emerald-300 ${avatarSizeClass}`}
          >
            {isBot ? 'BOT' : initials}
          </span>
        </div>
      )}

      {nudged && (
        <img
          src="/media/HaHe.png"
          alt="Nudge!"
          className="pointer-events-none absolute inset-0 z-20 h-full w-full object-cover"
        />
      )}

      {showNameBadge && (
        <span className="pointer-events-none absolute bottom-1 left-1 max-w-[60%] truncate rounded bg-slate-950/80 px-1.5 py-0.5 text-[10px] font-semibold text-slate-100">
          {displayName}
        </span>
      )}

      {/* Mic status / local mute button */}
      {!isBot && (
        <div className="absolute right-1 bottom-1 flex items-center gap-1">
          {!isSelf && (
            <button
              type="button"
              onClick={() => setLocallyMuted((m) => !m)}
              className={`rounded px-1 py-0.5 text-[9px] font-bold ${
                locallyMuted
                  ? 'bg-rose-600 text-white'
                  : 'bg-slate-950/80 text-slate-200 hover:bg-slate-800'
              }`}
              title={locallyMuted ? 'Unmute player locally' : 'Mute player locally'}
            >
              {locallyMuted ? 'Muted' : 'Vol'}
            </button>
          )}
          <span
            className={`rounded px-1 py-0.5 text-[9px] font-bold ${
              micEnabled
                ? 'bg-emerald-600/90 text-white'
                : 'bg-rose-900/90 text-rose-200'
            }`}
          >
            {micEnabled ? 'Mic' : 'Off'}
          </span>
        </div>
      )}
    </div>
  );
}
