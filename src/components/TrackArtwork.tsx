import {useEffect, useState} from 'react';
import {Disc3, Pause, Play} from 'lucide-react';
import {getThumbnailUrl, proxyArtworkUrl} from '../lib/youtube';

interface TrackArtworkProps {
  trackId: string;
  title: string;
  thumbnail?: string;
  size?: 'xs' | 'sm' | 'md' | 'hero';
  isCurrent?: boolean;
  isPlaying?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<TrackArtworkProps['size']>, string> = {
  xs: 'h-10 w-10 rounded-md',
  sm: 'h-12 w-12 rounded-lg',
  md: 'aspect-square w-full rounded-xl',
  hero: 'aspect-square w-full max-w-[360px] rounded-2xl',
};

export function TrackArtwork({
  trackId,
  title,
  thumbnail,
  size = 'sm',
  isCurrent = false,
  isPlaying = false,
  className = '',
}: TrackArtworkProps) {
  const [failed, setFailed] = useState(false);
  const [fallbackSrc, setFallbackSrc] = useState(false);

  useEffect(() => {
    setFailed(false);
    setFallbackSrc(false);
  }, [trackId, thumbnail]);

  const isLocal = trackId.startsWith('local-');
  const safeThumb = isLocal ? thumbnail || '' : proxyArtworkUrl(thumbnail);
  const src =
    safeThumb || (isLocal ? '' : getThumbnailUrl(trackId, size === 'hero' ? 'max' : 'hq'));
  const imgSrc =
    fallbackSrc && !isLocal ? getThumbnailUrl(trackId, 'hq') : src;

  return (
    <div
      className={`relative shrink-0 overflow-hidden bg-[var(--qt-surface-alt)] ${SIZE_CLASSES[size]} ${className}`}
    >
      {!failed && imgSrc ? (
        <img
          src={imgSrc}
          alt={title}
          loading={size === 'hero' ? 'eager' : 'lazy'}
          referrerPolicy="no-referrer"
          onError={() => {
            if (!fallbackSrc && size === 'hero' && !isLocal) {
              setFallbackSrc(true);
            } else {
              setFailed(true);
            }
          }}
          className="h-full w-full object-cover object-center"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-[var(--qt-surface-alt)] text-[var(--qt-muted)]">
          <Disc3
            className={size === 'hero' ? 'h-16 w-16 opacity-60' : 'h-5 w-5 opacity-70'}
            strokeWidth={1.5}
          />
        </div>
      )}

      {isCurrent && size !== 'hero' && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/45 text-white">
          {isPlaying ? (
            <Pause className="h-4 w-4" strokeWidth={2.2} />
          ) : (
            <Play className="h-4 w-4 translate-x-0.5" strokeWidth={2.2} />
          )}
        </div>
      )}
    </div>
  );
}
