import {useRef} from 'react';
import {Pause, Play, SkipForward, X} from 'lucide-react';
import {haptic} from '../lib/haptics';
import {formatTime} from '../lib/youtube';
import type {Track} from '../types';
import {TrackArtwork} from './TrackArtwork';

interface MiniPlayerProps {
  track: Track;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  hasNext: boolean;
  onExpand: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
}

export function MiniPlayer({
  track,
  isPlaying,
  currentTime,
  duration,
  hasNext,
  onExpand,
  onTogglePlay,
  onNext,
  onPrev,
  onClose,
}: MiniPlayerProps) {
  const startRef = useRef<{x: number; y: number} | null>(null);
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const handleTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (t) startRef.current = {x: t.clientX, y: t.clientY};
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const s = startRef.current;
    startRef.current = null;
    const t = e.changedTouches[0];
    if (!s || !t) return;
    const dx = t.clientX - s.x;
    const dy = t.clientY - s.y;

    if (dy < -32 && Math.abs(dy) > Math.abs(dx)) {
      haptic('light');
      onExpand();
    } else if (dx < -52 && Math.abs(dx) > Math.abs(dy) && hasNext) {
      haptic('light');
      onNext();
    } else if (dx > 52 && Math.abs(dx) > Math.abs(dy)) {
      haptic('light');
      onPrev();
    }
  };

  return (
    <aside
      aria-label="Now playing mini-player"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="qt-glass-dock fixed bottom-[calc(68px+env(safe-area-inset-bottom,0px))] left-2.5 right-2.5 z-30 overflow-hidden rounded-[18px] md:bottom-5 md:left-auto md:right-6 md:w-[392px] md:rounded-[22px] animate-qt-slide-up"
    >
      <div className="flex items-center gap-2 px-2 py-1.5 sm:gap-3 sm:px-2.5 sm:py-2">
        <button
          type="button"
          onClick={() => {
            haptic('light');
            onExpand();
          }}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left sm:gap-3"
          aria-label={`Open Now Playing for ${track.title}`}
        >
          <div className="qt-art-frame shrink-0 overflow-hidden rounded-[10px] sm:rounded-[12px]">
            <TrackArtwork
              trackId={track.id}
              title={track.title}
              thumbnail={track.thumbnail}
              size="xs"
              className="h-10 w-10 rounded-none sm:h-11 sm:w-11"
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold leading-tight tracking-[-0.01em] text-[var(--qt-ink)] sm:text-[13.5px]">
              {track.title}
            </p>
            <p className="font-mono-num mt-0.5 truncate text-[11px] text-[var(--qt-muted)]">
              {track.artist}
              {duration > 0 ? ` · ${formatTime(currentTime)}` : ''}
            </p>
          </div>
        </button>

        <div className="flex shrink-0 items-center">
          <button
            type="button"
            onClick={() => {
              haptic('medium');
              onTogglePlay();
            }}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="flex h-10 w-9 items-center justify-center rounded-full text-[var(--qt-ink)] transition-transform hover:bg-[var(--qt-ink)]/10 active:scale-88 sm:w-10"
          >
            {isPlaying ? (
              <Pause className="h-[18px] w-[18px] fill-current sm:h-[19px] sm:w-[19px]" strokeWidth={1.8} />
            ) : (
              <Play className="h-[18px] w-[18px] translate-x-[1px] fill-current sm:h-[19px] sm:w-[19px]" strokeWidth={1.8} />
            )}
          </button>

          {hasNext && (
            <button
              type="button"
              onClick={() => {
                haptic('light');
                onNext();
              }}
              aria-label="Next track"
              className="flex h-10 w-8 items-center justify-center rounded-full text-[var(--qt-ink)]/80 transition-transform hover:bg-[var(--qt-ink)]/10 hover:text-[var(--qt-ink)] active:scale-88 sm:w-9"
            >
              <SkipForward className="h-[17px] w-[17px] fill-current sm:h-[18px] sm:w-[18px]" strokeWidth={1.6} />
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Stop playback"
            className="flex h-10 w-8 items-center justify-center rounded-full text-[var(--qt-muted)] transition-colors hover:bg-[var(--qt-ink)]/10 hover:text-[var(--qt-ink)] active:scale-88 sm:w-9"
          >
            <X className="h-4 w-4" strokeWidth={1.85} />
          </button>
        </div>
      </div>

      <div className="h-[2px] w-full overflow-hidden bg-[var(--qt-ink)]/[0.08]">
        <div
          className="h-full bg-[var(--qt-ink)]/75 transition-[width] duration-150"
          style={{width: `${progressPct}%`}}
        />
      </div>
    </aside>
  );
}
