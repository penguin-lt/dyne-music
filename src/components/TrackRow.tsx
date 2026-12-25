import {Heart, ListPlus} from 'lucide-react';
import type {Track} from '../types';
import {TrackArtwork} from './TrackArtwork';

interface TrackRowProps {
  track: Track;
  index?: number;
  isCurrent: boolean;
  isPlaying: boolean;
  isLiked: boolean;
  inQueue: boolean;
  onPlay: (track: Track) => void;
  onToggleLike: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
}

export function TrackRow({
  track,
  index,
  isCurrent,
  isPlaying,
  isLiked,
  inQueue,
  onPlay,
  onToggleLike,
  onAddToQueue,
}: TrackRowProps) {
  return (
    <div
      className={`qt-press group flex items-center gap-3 rounded-2xl px-2 py-2 sm:gap-4 sm:px-3 ${
        isCurrent ? 'bg-[var(--qt-ink)]/[0.065]' : 'hover:bg-[var(--qt-ink)]/[0.04]'
      }`}
    >
      {typeof index === 'number' && (
        <span className="font-mono-num hidden w-6 shrink-0 text-right text-xs text-[var(--qt-muted)]/80 sm:block">
          {String(index + 1).padStart(2, '0')}
        </span>
      )}

      <button
        type="button"
        onClick={() => onPlay(track)}
        className="flex min-w-0 flex-1 items-center gap-3 text-left sm:gap-3.5"
        aria-label={`Play ${track.title} by ${track.artist}`}
      >
        <div className="qt-art-frame shrink-0 overflow-hidden rounded-xl">
          <TrackArtwork
            trackId={track.id}
            title={track.title}
            thumbnail={track.thumbnail}
            size="sm"
            isCurrent={isCurrent}
            isPlaying={isPlaying}
            className="rounded-none"
          />
        </div>

        <div className="min-w-0 flex-1">
          <p
            className={`truncate text-[14.5px] font-medium leading-snug tracking-[-0.01em] ${
              isCurrent ? 'text-[var(--qt-accent)]' : 'text-[var(--qt-ink)]'
            }`}
          >
            {track.title}
          </p>
          <p className="mt-0.5 truncate text-[12.5px] text-[var(--qt-muted)]">
            {track.artist}
            {track.album && (
              <>
                <span aria-hidden="true"> · </span>
                <span>{track.album}</span>
              </>
            )}
          </p>
        </div>
      </button>

      <div className="flex shrink-0 items-center gap-0.5 sm:gap-1.5">
        {track.duration && (
          <span className="font-mono-num hidden text-xs text-[var(--qt-muted)]/80 sm:inline">
            {track.duration}
          </span>
        )}

        <button
          type="button"
          onClick={() => onAddToQueue(track)}
          aria-label={inQueue ? `${track.title} is queued` : `Add ${track.title} to queue`}
          title={inQueue ? 'In queue' : 'Add to queue'}
          className={`flex min-h-[42px] min-w-[38px] items-center justify-center rounded-full transition-colors hover:bg-[var(--qt-ink)]/[0.08] sm:min-h-[36px] sm:min-w-[36px] ${
            inQueue ? 'text-[var(--qt-accent)]' : 'text-[var(--qt-muted)] hover:text-[var(--qt-ink)]'
          }`}
        >
          <ListPlus className="h-[17px] w-[17px]" strokeWidth={1.75} />
        </button>

        <button
          type="button"
          onClick={() => onToggleLike(track)}
          aria-label={isLiked ? `Unlike ${track.title}` : `Like ${track.title}`}
          title={isLiked ? 'Liked' : 'Like track'}
          className={`flex min-h-[42px] min-w-[38px] items-center justify-center rounded-full transition-colors hover:bg-[var(--qt-ink)]/[0.08] sm:min-h-[36px] sm:min-w-[36px] ${
            isLiked ? 'text-[var(--qt-accent)]' : 'text-[var(--qt-muted)] hover:text-[var(--qt-ink)]'
          }`}
        >
          <Heart
            className="h-[17px] w-[17px]"
            strokeWidth={1.8}
            fill={isLiked ? 'currentColor' : 'none'}
          />
        </button>
      </div>
    </div>
  );
}
