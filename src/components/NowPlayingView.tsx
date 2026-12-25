import {useRef, useState} from 'react';
import {
  ChevronDown,
  Heart,
  Moon,
  Pause,
  Play,
  Repeat,
  Repeat1,
  RotateCcw,
  RotateCw,
  Shuffle,
  SkipBack,
  SkipForward,
  Sun,
  Volume2,
  X,
} from 'lucide-react';
import {haptic} from '../lib/haptics';
import {formatTime} from '../lib/youtube';
import type {Playlist, RepeatMode, SponsorSegment, Track} from '../types';
import {TrackArtwork} from './TrackArtwork';

interface NowPlayingViewProps {
  track: Track;
  queue: Track[];
  playlists: Playlist[];
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  playbackRate: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  gesturesEnabled: boolean;
  brightness: number;
  sleepMinutesLeft: number | null;
  sponsorSegments: SponsorSegment[];
  isLiked: boolean;
  hasPrev: boolean;
  hasNext: boolean;
  playerError: string | null;
  onPlayTrack: (track: Track) => void;
  onTogglePlay: () => void;
  onSeek: (seconds: number) => void;
  onPrev: () => void;
  onNext: () => void;
  onVolumeChange: (volume: number) => void;
  onToggleMute: () => void;
  onPlaybackRateChange: (rate: number) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onBrightnessChange: (value: number) => void;
  onSetSleepTimer: (minutes: number | null) => void;
  onToggleLike: (track: Track) => void;
  onAddTrackToPlaylist: (playlistId: string, trackId: string) => void;
  onMinimize: () => void;
}

const RATES = [0.75, 1, 1.25, 1.5, 2];
const SLEEP_OPTIONS = [15, 30, 45, 60];

export function NowPlayingView({
  track,
  queue,
  playlists,
  isPlaying,
  currentTime,
  duration,
  volume,
  isMuted,
  playbackRate,
  shuffle,
  repeatMode,
  gesturesEnabled,
  brightness,
  sleepMinutesLeft,
  sponsorSegments,
  isLiked,
  hasPrev,
  hasNext,
  playerError,
  onPlayTrack,
  onTogglePlay,
  onSeek,
  onPrev,
  onNext,
  onVolumeChange,
  onToggleMute,
  onPlaybackRateChange,
  onToggleShuffle,
  onCycleRepeat,
  onBrightnessChange,
  onSetSleepTimer,
  onToggleLike,
  onAddTrackToPlaylist,
  onMinimize,
}: NowPlayingViewProps) {
  const [showSpeed, setShowSpeed] = useState(false);
  const [showSleep, setShowSleep] = useState(false);
  const [showRemaining, setShowRemaining] = useState(true);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubPreview, setScrubPreview] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{
    id: number;
    label: string;
    side: 'left' | 'center' | 'right';
  } | null>(null);
  const [hud, setHud] = useState<{kind: 'volume' | 'brightness'; value: number} | null>(null);

  const seqRef = useRef(0);
  const lastTapRef = useRef<{time: number; zone: 'left' | 'center' | 'right'}>({
    time: 0,
    zone: 'center',
  });
  const gestureRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startVol: number;
    startBright: number;
    height: number;
    mode: 'none' | 'swipeX' | 'volume' | 'brightness' | 'minimize';
  } | null>(null);

  const triggerFeedback = (label: string, side: 'left' | 'center' | 'right') => {
    seqRef.current += 1;
    const id = seqRef.current;
    setFeedback({id, label, side});
    window.setTimeout(() => setFeedback((prev) => (prev?.id === id ? null : prev)), 540);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!gesturesEnabled) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    gestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startVol: volume,
      startBright: brightness,
      height: rect.height || 1,
      mode: 'none',
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (!g || g.pointerId !== e.pointerId) return;
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;

    if (g.mode === 'none') {
      if (Math.abs(dx) < 16 && Math.abs(dy) < 16) return;
      if (Math.abs(dx) > Math.abs(dy)) {
        g.mode = 'swipeX';
      } else {
        const rect = e.currentTarget.getBoundingClientRect();
        const relX = (g.startX - rect.left) / (rect.width || 1);
        if (dy > 26 && relX > 0.3 && relX < 0.7) {
          g.mode = 'minimize';
        } else if (relX < 0.5) {
          g.mode = 'brightness';
        } else {
          g.mode = 'volume';
        }
      }
    }

    if (g.mode === 'volume') {
      const next = Math.max(0, Math.min(100, Math.round(g.startVol - (dy / g.height) * 120)));
      onVolumeChange(next);
      setHud({kind: 'volume', value: next});
    } else if (g.mode === 'brightness') {
      const next = Math.max(30, Math.min(100, Math.round(g.startBright - (dy / g.height) * 90)));
      onBrightnessChange(next);
      setHud({kind: 'brightness', value: next});
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gestureRef.current = null;

    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;

    if (g.mode === 'volume' || g.mode === 'brightness') {
      window.setTimeout(() => setHud(null), 650);
      return;
    }

    if (g.mode === 'minimize' && dy > 56) {
      haptic('light');
      onMinimize();
      return;
    }

    if (g.mode === 'swipeX') {
      if (dx < -60 && hasNext) {
        haptic('light');
        onNext();
        triggerFeedback('Next', 'right');
      } else if (dx > 60 && hasPrev) {
        haptic('light');
        onPrev();
        triggerFeedback('Previous', 'left');
      }
      return;
    }

    // Double-tap seek / play-pause
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / (rect.width || 1);
    const zone: 'left' | 'center' | 'right' =
      relX < 0.33 ? 'left' : relX > 0.67 ? 'right' : 'center';
    const now = Date.now();

    if (now - lastTapRef.current.time < 290 && lastTapRef.current.zone === zone) {
      lastTapRef.current = {time: 0, zone: 'center'};
      haptic('light');
      if (zone === 'left' && duration > 0) {
        onSeek(Math.max(0, currentTime - 10));
        triggerFeedback('-10s', 'left');
      } else if (zone === 'right' && duration > 0) {
        onSeek(Math.min(duration, currentTime + 10));
        triggerFeedback('+10s', 'right');
      } else {
        onTogglePlay();
        triggerFeedback(isPlaying ? 'Paused' : 'Playing', 'center');
      }
    } else {
      lastTapRef.current = {time: now, zone};
    }
  };

  const displayTime = isScrubbing && scrubPreview !== null ? scrubPreview : currentTime;
  const progressPct = duration > 0 ? Math.min(100, (displayTime / duration) * 100) : 0;
  const remainingSec = Math.max(0, duration - displayTime);
  const subtitleText = track.album ? `${track.artist} · ${track.album}` : track.artist;

  return (
    <section className="animate-qt-deck-in relative flex flex-col gap-8 pb-10 text-[#F5F4F0] [--qt-bg:#09090B] [--qt-surface:#141418] [--qt-surface-alt:#202026] [--qt-ink:#F5F4F0] [--qt-muted:#A6A5A0] [--qt-ink-rgb:245,244,240] [--qt-border:rgba(245,244,240,0.1)] [--qt-border-strong:rgba(245,244,240,0.18)] md:gap-6 md:pb-0">
      <div className="relative z-10 grid grid-cols-1 gap-8 md:grid-cols-12 md:items-center md:gap-7 lg:gap-12">
        {/* Full-screen single-viewport Apple Music Deck */}
        <div className="relative flex min-h-[calc(100dvh-1.25rem)] flex-col justify-between gap-2 md:col-span-7 md:min-h-[calc(100dvh-5rem)] md:justify-center md:gap-2.5 lg:gap-3.5">
          {/* Grabber handle + aligned minimize action */}
          <div className="mx-auto flex w-full max-w-[420px] items-center justify-between pt-1 md:pt-0 lg:max-w-[440px]">
            <button
              type="button"
              onClick={() => {
                haptic('light');
                onMinimize();
              }}
              aria-label="Minimize player"
              className="inline-flex h-10 -ml-2 items-center gap-1.5 rounded-full px-2.5 text-[var(--qt-ink)]/75 transition-colors hover:bg-[var(--qt-ink)]/10 hover:text-[var(--qt-ink)] active:scale-90 md:h-8"
            >
              <ChevronDown className="h-6 w-6 md:h-4 md:w-4" strokeWidth={2} />
              <span className="hidden text-xs font-medium md:inline">Minimize</span>
            </button>

            <button
              type="button"
              onClick={() => {
                haptic('light');
                onMinimize();
              }}
              aria-label="Dismiss player"
              className="h-1.5 w-10 rounded-full bg-[var(--qt-ink)]/28 transition-colors hover:bg-[var(--qt-ink)]/45 md:hidden"
            />

            <div className="h-10 w-10 md:hidden" aria-hidden="true" />
          </div>

          {/* Centerpiece Breathing Album Artwork */}
          <div className="flex flex-1 flex-col items-center justify-center py-2 md:flex-none md:py-0">
            <div
              className={`relative w-full max-w-[min(74vw,296px,38dvh)] select-none touch-none sm:max-w-[min(324px,40dvh)] md:max-w-[min(100%,290px,34dvh)] lg:max-w-[min(100%,344px,39dvh)] transition-all duration-[520ms] ease-[var(--qt-spring)] ${
                isPlaying
                  ? 'scale-100 drop-shadow-[0_30px_56px_rgba(0,0,0,0.68)]'
                  : 'scale-[0.86] drop-shadow-[0_14px_26px_rgba(0,0,0,0.45)]'
              }`}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={() => {
                gestureRef.current = null;
                setHud(null);
              }}
              aria-label="Album artwork gesture controls"
            >
              <TrackArtwork
                trackId={track.id}
                title={track.title}
                thumbnail={track.thumbnail}
                size="hero"
                isPlaying={isPlaying}
                className="mx-auto rounded-[20px] ring-1 ring-white/[0.12]"
              />

              {hud && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-[20px] bg-black/40 backdrop-blur-xs">
                  <div className="flex items-center gap-2.5 rounded-2xl bg-black/80 px-4 py-2.5 text-white">
                    {hud.kind === 'volume' ? (
                      <Volume2 className="h-4 w-4" />
                    ) : (
                      <Sun className="h-4 w-4" />
                    )}
                    <div className="h-1.5 w-20 overflow-hidden rounded-full bg-white/25">
                      <div className="h-full rounded-full bg-white" style={{width: `${hud.value}%`}} />
                    </div>
                    <span className="font-mono-num w-9 text-right text-xs">{hud.value}%</span>
                  </div>
                </div>
              )}

              {feedback && (
                <div
                  key={feedback.id}
                  className={`pointer-events-none absolute top-1/2 -translate-y-1/2 animate-qt-pop ${
                    feedback.side === 'left'
                      ? 'left-[22%] -translate-x-1/2'
                      : feedback.side === 'right'
                        ? 'right-[22%] translate-x-1/2'
                        : 'left-1/2 -translate-x-1/2'
                  }`}
                >
                  <div className="flex flex-col items-center gap-1 rounded-2xl bg-black/70 px-4 py-3 text-white backdrop-blur-md">
                    {feedback.label === '-10s' ? (
                      <RotateCcw className="h-5 w-5" />
                    ) : feedback.label === '+10s' ? (
                      <RotateCw className="h-5 w-5" />
                    ) : feedback.label === 'Paused' ? (
                      <Pause className="h-5 w-5 fill-current" />
                    ) : feedback.label === 'Playing' ? (
                      <Play className="h-5 w-5 fill-current" />
                    ) : feedback.label === 'Next' ? (
                      <SkipForward className="h-5 w-5 fill-current" />
                    ) : (
                      <SkipBack className="h-5 w-5 fill-current" />
                    )}
                    <span className="font-mono-num text-xs font-medium">{feedback.label}</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Controls Stack anchored comfortably in mobile thumb zone */}
          <div className="mx-auto w-full max-w-[420px] space-y-3 pb-1 md:space-y-2.5 md:pb-0 lg:max-w-[440px]">
            {/* Track Meta + Heart */}
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <h1 className="line-clamp-2 font-display text-[21px] font-bold leading-snug tracking-[-0.025em] text-[var(--qt-ink)] sm:text-[24px]">
                  {track.title}
                </h1>
                <p className="mt-1 truncate text-[14.5px] font-medium text-[var(--qt-ink)]/64">
                  {subtitleText}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  haptic('medium');
                  onToggleLike(track);
                }}
                aria-label={isLiked ? `Unlike ${track.title}` : `Like ${track.title}`}
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--qt-ink)]/[0.08] transition-all active:scale-90 ${
                  isLiked
                    ? 'text-[var(--qt-accent)]'
                    : 'text-[var(--qt-ink)]/75 hover:bg-[var(--qt-ink)]/[0.14]'
                }`}
              >
                <Heart
                  className="h-[19px] w-[19px]"
                  strokeWidth={2}
                  fill={isLiked ? 'currentColor' : 'none'}
                />
              </button>
            </div>

            {playerError && (
              <p className="text-center text-xs text-[var(--qt-accent)]" role="alert">
                {playerError}
              </p>
            )}

            {/* Thickening Apple Music interactive scrubber */}
            <div className="space-y-1.5">
              <div className="relative flex h-7 items-center">
                <div
                  className={`pointer-events-none relative w-full overflow-hidden rounded-full bg-[var(--qt-ink)]/[0.2] transition-[height] duration-200 ease-[var(--qt-spring)] ${
                    isScrubbing ? 'h-[9px]' : 'h-[5px]'
                  }`}
                >
                  {duration > 0 &&
                    sponsorSegments.map((seg) => {
                      const left = (seg.segment[0] / duration) * 100;
                      const width = Math.max(
                        0.8,
                        ((seg.segment[1] - seg.segment[0]) / duration) * 100
                      );
                      return (
                        <span
                          key={seg.UUID}
                          title={`Skippable ${seg.category} segment`}
                          className="absolute inset-y-0 bg-amber-400/80"
                          style={{left: `${left}%`, width: `${width}%`}}
                        />
                      );
                    })}
                  <div
                    className={`absolute inset-y-0 left-0 rounded-full transition-colors ${
                      isScrubbing ? 'bg-[var(--qt-ink)]' : 'bg-[var(--qt-ink)]/85'
                    }`}
                    style={{width: `${progressPct}%`}}
                  />
                </div>
                <input
                  type="range"
                  min={0}
                  max={duration || 1}
                  step={0.25}
                  value={Math.min(displayTime, duration || 1)}
                  disabled={duration <= 0}
                  onPointerDown={() => {
                    setIsScrubbing(true);
                    setScrubPreview(currentTime);
                  }}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setScrubPreview(next);
                    onSeek(next);
                  }}
                  onPointerUp={() => {
                    setIsScrubbing(false);
                    setScrubPreview(null);
                  }}
                  onPointerCancel={() => {
                    setIsScrubbing(false);
                    setScrubPreview(null);
                  }}
                  onBlur={() => {
                    setIsScrubbing(false);
                    setScrubPreview(null);
                  }}
                  aria-label="Seek track position"
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
                />
              </div>
              <div className="font-mono-num flex items-center justify-between text-[11px] font-medium text-[var(--qt-ink)]/52">
                <span>{formatTime(displayTime)}</span>
                <button
                  type="button"
                  onClick={() => setShowRemaining((v) => !v)}
                  className="rounded px-1 transition-colors hover:text-[var(--qt-ink)]/80"
                  aria-label="Toggle remaining or total duration"
                >
                  {duration > 0
                    ? showRemaining
                      ? `-${formatTime(remainingSec)}`
                      : formatTime(duration)
                    : '—'}
                </button>
              </div>
            </div>

            {/* Expressive Apple Music transport cluster */}
            <div className="flex items-center justify-between py-0.5">
              <button
                type="button"
                onClick={() => {
                  haptic('light');
                  onToggleShuffle();
                }}
                aria-label="Toggle shuffle"
                aria-pressed={shuffle}
                className={`flex h-11 w-11 items-center justify-center rounded-full transition-all active:scale-90 ${
                  shuffle
                    ? 'bg-[var(--qt-ink)]/[0.12] text-[var(--qt-accent)]'
                    : 'text-[var(--qt-ink)]/55 hover:text-[var(--qt-ink)]'
                }`}
              >
                <Shuffle className="h-[19px] w-[19px]" strokeWidth={2} />
              </button>

              <button
                type="button"
                onClick={() => {
                  haptic('light');
                  onPrev();
                }}
                disabled={!hasPrev && currentTime <= 4}
                aria-label="Previous track"
                className="flex h-13 w-13 items-center justify-center rounded-full text-[var(--qt-ink)] transition-transform hover:bg-[var(--qt-ink)]/10 active:scale-85 disabled:opacity-25 lg:h-14 lg:w-14"
              >
                <SkipBack className="h-7 w-7 fill-current" strokeWidth={1.4} />
              </button>

              <button
                type="button"
                onClick={() => {
                  haptic('medium');
                  onTogglePlay();
                }}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="flex h-[64px] w-[64px] items-center justify-center rounded-full bg-[var(--qt-ink)] text-[var(--qt-bg)] shadow-[0_18px_40px_-12px_rgba(0,0,0,0.65)] transition-transform duration-200 ease-[var(--qt-spring)] hover:scale-[1.03] active:scale-[0.88] md:h-[60px] md:w-[60px] lg:h-[68px] lg:w-[68px]"
              >
                {isPlaying ? (
                  <Pause className="h-7 w-7 fill-current" strokeWidth={1.6} />
                ) : (
                  <Play className="h-7 w-7 translate-x-[2px] fill-current" strokeWidth={1.6} />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  haptic('light');
                  onNext();
                }}
                disabled={!hasNext}
                aria-label="Next track"
                className="flex h-14 w-14 items-center justify-center rounded-full text-[var(--qt-ink)] transition-transform hover:bg-[var(--qt-ink)]/10 active:scale-85 disabled:opacity-25"
              >
                <SkipForward className="h-7 w-7 fill-current" strokeWidth={1.4} />
              </button>

              <button
                type="button"
                onClick={() => {
                  haptic('light');
                  onCycleRepeat();
                }}
                aria-label={`Repeat mode: ${repeatMode}`}
                className={`flex h-11 w-11 items-center justify-center rounded-full transition-all active:scale-90 ${
                  repeatMode !== 'off'
                    ? 'bg-[var(--qt-ink)]/[0.12] text-[var(--qt-accent)]'
                    : 'text-[var(--qt-ink)]/55 hover:text-[var(--qt-ink)]'
                }`}
              >
                {repeatMode === 'one' ? (
                  <Repeat1 className="h-[19px] w-[19px]" strokeWidth={2.1} />
                ) : (
                  <Repeat className="h-[19px] w-[19px]" strokeWidth={2} />
                )}
              </button>
            </div>

            {/* Quiet utility bar: speed, sleep timer, playlist */}
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1.5">
              <button
                type="button"
                onClick={() => {
                  haptic('light');
                  setShowSpeed(true);
                  setShowSleep(false);
                }}
                aria-label="Playback speed"
                className="flex h-9 items-center gap-1.5 rounded-full bg-[var(--qt-ink)]/[0.08] px-3.5 text-xs font-medium text-[var(--qt-ink)]/85 transition-colors hover:bg-[var(--qt-ink)]/[0.14] hover:text-[var(--qt-ink)] active:scale-95"
              >
                <span className="font-mono-num font-semibold">{playbackRate}x</span>
                <span className="text-[var(--qt-ink)]/60">Speed</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  haptic('light');
                  setShowSleep(true);
                  setShowSpeed(false);
                }}
                aria-label="Sleep timer"
                className={`flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium transition-colors active:scale-95 ${
                  sleepMinutesLeft !== null
                    ? 'bg-[var(--qt-ink)]/[0.14] text-[var(--qt-accent)]'
                    : 'bg-[var(--qt-ink)]/[0.08] text-[var(--qt-ink)]/85 hover:bg-[var(--qt-ink)]/[0.14] hover:text-[var(--qt-ink)]'
                }`}
              >
                <Moon className="h-3.5 w-3.5" />
                <span className={sleepMinutesLeft !== null ? 'font-mono-num font-semibold' : ''}>
                  {sleepMinutesLeft !== null ? `${sleepMinutesLeft}m` : 'Sleep'}
                </span>
              </button>

              {playlists.length > 0 && (
                <select
                  aria-label="Add track to playlist"
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) {
                      haptic('light');
                      onAddTrackToPlaylist(e.target.value, track.id);
                      e.target.value = '';
                    }
                  }}
                  className="h-9 max-w-[130px] rounded-full border border-[var(--qt-border-strong)] bg-[var(--qt-ink)]/[0.08] px-3 text-xs font-medium text-[var(--qt-ink)]/90 transition-colors hover:bg-[var(--qt-ink)]/[0.14]"
                >
                  <option value="" disabled>
                    + Playlist
                  </option>
                  {playlists.map((pl) => (
                    <option key={pl.id} value={pl.id}>
                      {pl.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>
        </div>

        {/* Up Next Queue tucked cleanly below the fold on mobile, glass side rail on tablet & desktop */}
        <aside className="space-y-3 md:col-span-5 md:flex md:max-h-[min(520px,calc(100dvh-6.75rem))] md:flex-col md:rounded-3xl md:border md:border-[var(--qt-border)] md:bg-black/25 md:p-4 md:backdrop-blur-md lg:p-5">
          <div className="flex shrink-0 items-center justify-between border-b border-[var(--qt-border)] pb-2.5">
            <h2 className="text-[13px] font-semibold tracking-[0.01em] text-[var(--qt-ink)]/80">
              Up next
            </h2>
            <span className="font-mono-num text-xs text-[var(--qt-muted)]">{queue.length}</span>
          </div>

          <div className="no-scrollbar space-y-0.5 md:flex-1 md:overflow-y-auto md:pr-1">
            {queue.length === 0 ? (
              <p className="py-8 text-center text-xs text-[var(--qt-muted)]">
                Queue is empty
              </p>
            ) : (
              queue.map((item) => {
                const active = item.id === track.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      haptic('light');
                      onPlayTrack(item);
                    }}
                    className={`qt-press flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left ${
                      active ? 'bg-[var(--qt-ink)]/[0.1]' : 'hover:bg-[var(--qt-ink)]/[0.06]'
                    }`}
                  >
                    <div className="qt-art-frame shrink-0 overflow-hidden rounded-lg">
                      <TrackArtwork
                        trackId={item.id}
                        title={item.title}
                        thumbnail={item.thumbnail}
                        size="xs"
                        isCurrent={active}
                        isPlaying={isPlaying}
                        className="rounded-none"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate text-[13.5px] font-medium ${
                          active ? 'text-[var(--qt-accent)]' : 'text-[var(--qt-ink)]'
                        }`}
                      >
                        {item.title}
                      </p>
                      <p className="truncate text-xs text-[var(--qt-muted)]">{item.artist}</p>
                    </div>
                    {item.duration && (
                      <span className="font-mono-num shrink-0 text-[11.5px] text-[var(--qt-muted)]">
                        {item.duration}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </aside>
      </div>

      {/* Android Modal Bottom Sheet: Playback Speed */}
      {showSpeed && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Playback speed"
          onClick={() => setShowSpeed(false)}
        >
          <div
            className="qt-surface animate-qt-sheet-up w-full max-w-md rounded-t-[28px] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] shadow-2xl sm:rounded-[28px] sm:pb-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[var(--qt-ink)]/20 sm:hidden" />
            <div className="mb-3 flex items-center justify-between px-1">
              <h3 className="font-display text-base font-bold text-[var(--qt-ink)]">Speed</h3>
              <button
                type="button"
                onClick={() => setShowSpeed(false)}
                aria-label="Close speed"
                className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--qt-muted)] hover:bg-[var(--qt-surface-alt)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-5 gap-2">
              {RATES.map((rate) => {
                const active = rate === playbackRate;
                return (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => {
                      haptic('light');
                      onPlaybackRateChange(rate);
                      setShowSpeed(false);
                    }}
                    className={`font-mono-num min-h-[46px] rounded-2xl text-sm font-semibold transition-transform active:scale-95 ${
                      active
                        ? 'bg-[var(--qt-accent)] text-[var(--qt-accent-ink)]'
                        : 'bg-[var(--qt-surface-alt)] text-[var(--qt-ink)]'
                    }`}
                  >
                    {rate}x
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Android Modal Bottom Sheet: Sleep Timer */}
      {showSleep && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Sleep timer"
          onClick={() => setShowSleep(false)}
        >
          <div
            className="qt-surface animate-qt-sheet-up w-full max-w-md rounded-t-[28px] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] shadow-2xl sm:rounded-[28px] sm:pb-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[var(--qt-ink)]/20 sm:hidden" />
            <div className="mb-3 flex items-center justify-between px-1">
              <h3 className="font-display text-base font-bold text-[var(--qt-ink)]">Sleep timer</h3>
              <button
                type="button"
                onClick={() => setShowSleep(false)}
                aria-label="Close sleep timer"
                className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--qt-muted)] hover:bg-[var(--qt-surface-alt)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-1.5">
              {SLEEP_OPTIONS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    haptic('light');
                    onSetSleepTimer(m);
                    setShowSleep(false);
                  }}
                  className="flex min-h-[48px] w-full items-center justify-between rounded-2xl bg-[var(--qt-surface-alt)]/70 px-4 text-sm font-medium text-[var(--qt-ink)] transition-transform active:scale-[0.98]"
                >
                  <span>In {m} minutes</span>
                  <span className="font-mono-num text-xs text-[var(--qt-muted)]">{m}m</span>
                </button>
              ))}
              {sleepMinutesLeft !== null && (
                <button
                  type="button"
                  onClick={() => {
                    haptic('light');
                    onSetSleepTimer(null);
                    setShowSleep(false);
                  }}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[var(--qt-accent)]/15 px-4 text-sm font-semibold text-[var(--qt-accent)] transition-transform active:scale-[0.98]"
                >
                  <X className="h-4 w-4" />
                  <span>Turn off timer</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
