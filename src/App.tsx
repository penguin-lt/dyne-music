import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Compass, Disc3, Library, Palette, Shield} from 'lucide-react';
import {DyneLogo} from './components/DyneLogo';
import {ExploreView} from './components/ExploreView';
import {LibraryView} from './components/LibraryView';
import {MiniPlayer} from './components/MiniPlayer';
import {NowPlayingView} from './components/NowPlayingView';
import {OfflineIndicator} from './components/OfflineIndicator';
import {PWAInstallButton} from './components/PWAInstallButton';
import {PrivacyView} from './components/PrivacyView';
import {ThemesView} from './components/ThemesView';
import {DEFAULT_PRIVACY_SETTINGS, STARTER_TRACKS} from './data/catalog';
import {useLocalStorage} from './hooks/useLocalStorage';
import {useOnlineStatus} from './hooks/useOnlineStatus';
import {applyThemeToDocument, PRESET_THEMES} from './lib/themes';
import {haptic} from './lib/haptics';
import {
  clearMediaSession,
  startBackgroundKeepAlive,
  stopBackgroundKeepAlive,
  syncMediaMetadata,
  syncMediaPlaybackState,
  syncMediaPosition,
} from './lib/backgroundAudio';
import {
  clearAllLocalTracks,
  deleteLocalTrack,
  getLocalAudioBlobUrl,
  isLocalTrack,
  listLocalTracks,
  saveLocalAudioFiles,
} from './lib/offlineAudio';
import {
  fetchSponsorSegments,
  fetchUpNextTracks,
  formatTime,
  getPlayerErrorMessage,
  getThumbnailUrl,
  loadYouTubeIframeAPI,
  proxyArtworkUrl,
  type YTPlayerInstance,
} from './lib/youtube';
import type {
  ActiveView,
  HistoryEntry,
  Playlist,
  PrivacySettings,
  RepeatMode,
  SponsorSegment,
  ThemeTokens,
  Track,
} from './types';

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getInitialView(): ActiveView {
  if (typeof window === 'undefined') return 'explore';
  const param = new URLSearchParams(window.location.search).get('view');
  if (param === 'explore' || param === 'library' || param === 'themes' || param === 'privacy') {
    return param;
  }
  return 'explore';
}

export default function App() {
  const isOnline = useOnlineStatus();

  // Local-only privacy-first state
  const [activeThemeId, setActiveThemeId] = useLocalStorage<string>('qt:music:themeId:v2', 'obsidian');
  const [customThemes, setCustomThemes] = useLocalStorage<ThemeTokens[]>('qt:customThemes', []);
  const [settings, setSettings] = useLocalStorage<PrivacySettings>(
    'qt:music:settings',
    DEFAULT_PRIVACY_SETTINGS
  );
  const [likedTracks, setLikedTracks] = useLocalStorage<Track[]>('qt:music:liked', []);
  const [playlists, setPlaylists] = useLocalStorage<Playlist[]>('qt:music:playlists', []);
  const [history, setHistory] = useLocalStorage<HistoryEntry[]>('qt:music:history', []);
  const [queue, setQueue] = useLocalStorage<Track[]>('qt:music:queue:v2', []);
  const [volume, setVolume] = useLocalStorage<number>('qt:volume', 85);

  // Playback runtime state
  const [view, setView] = useState<ActiveView>(getInitialView);
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [brightness, setBrightness] = useState(100);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [apiReady, setApiReady] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [sponsorSegments, setSponsorSegments] = useState<SponsorSegment[]>([]);
  const [sleepEndAt, setSleepEndAt] = useState<number | null>(null);
  const [sleepMinutesLeft, setSleepMinutesLeft] = useState<number | null>(null);
  const [offlineTracks, setOfflineTracks] = useState<Track[]>([]);
  const [isImportingOffline, setIsImportingOffline] = useState(false);

  // Hidden persistent YouTube IFrame audio engine + native HTML5 offline audio engine refs
  const audioHostRef = useRef<HTMLDivElement>(null);
  const localAudioRef = useRef<HTMLAudioElement | null>(null);
  const localBlobUrlRef = useRef<string | null>(null);
  const localLoadSeqRef = useRef(0);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const playerReadyRef = useRef(false);
  const playerHostDomainRef = useRef<string | null>(null);
  const pendingStartRef = useRef<number | null>(null);
  const skippedIdsRef = useRef<Set<string>>(new Set());
  const toastTimerRef = useRef<number | null>(null);
  const userPausedRef = useRef(false);
  const resumeTimerRef = useRef<number | null>(null);
  const bgRetryCountRef = useRef(0);
  const queueFetchSeqRef = useRef(0);
  const initialNonPlayingTab: Exclude<ActiveView, 'playing'> =
    view === 'playing' ? 'explore' : view;
  const [activeTab, setActiveTab] = useState<Exclude<ActiveView, 'playing'>>(initialNonPlayingTab);
  const lastTabRef = useRef<Exclude<ActiveView, 'playing'>>(initialNonPlayingTab);
  const savedScrollYRef = useRef(0);
  const suppressPopRef = useRef(false);
  const exploreBackHandlerRef = useRef<(() => boolean) | null>(null);
  const viewRef = useRef<ActiveView>(view);
  viewRef.current = view;
  const [isScrolled, setIsScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setIsScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, {passive: true});
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const pushBackEntry = useCallback((state: Record<string, unknown> = {}) => {
    try {
      window.history.pushState({qt: Date.now(), ...state}, '');
    } catch {
      // ignore
    }
  }, []);

  const navigateToView = useCallback(
    (next: ActiveView) => {
      const prev = viewRef.current;
      if (next === prev) return;
      if (next === 'playing') {
        if (prev !== 'playing') {
          lastTabRef.current = prev;
          setActiveTab(prev);
        }
        savedScrollYRef.current = window.scrollY;
        pushBackEntry({qtPlaying: true});
        setView('playing');
        window.scrollTo(0, 0);
      } else {
        lastTabRef.current = next;
        setActiveTab(next);
        if (prev !== 'playing' && next !== 'explore') {
          pushBackEntry({qtTab: next});
        }
        setView(next);
      }
    },
    [pushBackEntry]
  );

  const minimizePlayer = useCallback(() => {
    const target = lastTabRef.current;
    setActiveTab(target);
    setView(target);
    requestAnimationFrame(() => {
      window.scrollTo(0, savedScrollYRef.current);
    });
    try {
      const st = window.history.state as {qtPlaying?: boolean} | null;
      if (st?.qtPlaying) {
        suppressPopRef.current = true;
        window.history.back();
      }
    } catch {
      // ignore
    }
  }, []);

  const getReadyPlayer = useCallback((): YTPlayerInstance | null => {
    const p = playerRef.current;
    if (!p || !playerReadyRef.current) return null;
    if (typeof p.playVideo !== 'function' || typeof p.pauseVideo !== 'function') {
      return null;
    }
    return p;
  }, []);

  // Latest-state refs for YT event callbacks & lock-screen MediaSession handlers
  const currentTrackRef = useRef(currentTrack);
  const isPlayingRef = useRef(isPlaying);
  const queueRef = useRef(queue);
  const repeatModeRef = useRef(repeatMode);
  const shuffleRef = useRef(shuffle);
  const settingsRef = useRef(settings);
  const sponsorSegmentsRef = useRef(sponsorSegments);
  const currentTimeRef = useRef(currentTime);
  const durationRef = useRef(duration);
  const playbackRateRef = useRef(playbackRate);
  currentTrackRef.current = currentTrack;
  isPlayingRef.current = isPlaying;
  queueRef.current = queue;
  repeatModeRef.current = repeatMode;
  shuffleRef.current = shuffle;
  settingsRef.current = settings;
  sponsorSegmentsRef.current = sponsorSegments;
  currentTimeRef.current = currentTime;
  durationRef.current = duration;
  playbackRateRef.current = playbackRate;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  // Clean PWA launcher shortcut query param, clear window.name, & notify offline readiness
  useEffect(() => {
    try {
      window.name = '';
      const params = new URLSearchParams(window.location.search);
      if (params.has('view')) {
        if (viewRef.current !== 'explore' && viewRef.current !== 'playing') {
          pushBackEntry({qtTab: viewRef.current});
        }
        window.history.replaceState(null, '', window.location.pathname);
      }
    } catch {
      // ignore
    }
    const onOfflineReady = () => showToast('Ready for offline use');
    window.addEventListener('qt:offline-ready', onOfflineReady);
    return () => window.removeEventListener('qt:offline-ready', onOfflineReady);
  }, [pushBackEntry, showToast]);

  // Native Android Back gesture / browser popstate handling
  useEffect(() => {
    const onPopState = () => {
      if (suppressPopRef.current) {
        suppressPopRef.current = false;
        return;
      }
      const cur = viewRef.current;
      if (cur === 'playing') {
        const target = lastTabRef.current;
        setActiveTab(target);
        setView(target);
        requestAnimationFrame(() => {
          window.scrollTo(0, savedScrollYRef.current);
        });
        return;
      }
      if (cur === 'explore' && exploreBackHandlerRef.current?.()) {
        return;
      }
      if (cur !== 'explore') {
        lastTabRef.current = 'explore';
        setActiveTab('explore');
        setView('explore');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Theme application
  const allThemes = useMemo(() => [...PRESET_THEMES, ...customThemes], [customThemes]);
  const activeTheme = useMemo(
    () => allThemes.find((t) => t.id === activeThemeId) || PRESET_THEMES[0],
    [allThemes, activeThemeId]
  );

  useEffect(() => {
    applyThemeToDocument(activeTheme);
  }, [activeTheme]);

  // Hydrate locally stored offline audio tracks from IndexedDB on mount
  useEffect(() => {
    let active = true;
    listLocalTracks()
      .then((rows) => {
        if (active) setOfflineTracks(rows);
      })
      .catch(() => {
        // IndexedDB may be disabled in strict private browsing
      });
    return () => {
      active = false;
    };
  }, []);

  // Derived lookups
  const likedIds = useMemo(() => new Set(likedTracks.map((t) => t.id)), [likedTracks]);
  const queueIds = useMemo(() => new Set(queue.map((t) => t.id)), [queue]);
  const allKnownTracks = useMemo(() => {
    const map = new Map<string, Track>();
    for (const t of STARTER_TRACKS) map.set(t.id, t);
    for (const t of offlineTracks) map.set(t.id, t);
    for (const t of likedTracks) map.set(t.id, t);
    for (const t of queue) map.set(t.id, t);
    for (const h of history) map.set(h.track.id, h.track);
    if (currentTrack) map.set(currentTrack.id, currentTrack);
    return map;
  }, [offlineTracks, likedTracks, queue, history, currentTrack]);

  const currentQueueIndex = useMemo(
    () => (currentTrack ? queue.findIndex((t) => t.id === currentTrack.id) : -1),
    [queue, currentTrack]
  );
  const hasPrev = currentQueueIndex > 0 || (repeatMode === 'all' && queue.length > 1);
  const hasNext =
    shuffle && queue.length > 1
      ? true
      : repeatMode === 'all' && queue.length > 1
        ? true
        : currentQueueIndex !== -1
          ? currentQueueIndex < queue.length - 1
          : queue.length > 0 && Boolean(currentTrack);

  // History checkpoint
  const recordHistory = useCallback(
    (track: Track, progressSec: number, durSec: number) => {
      if (settingsRef.current.pauseHistory) return;
      setHistory((prev) => {
        const filtered = prev.filter((e) => e.track.id !== track.id);
        return [
          {
            track,
            playedAt: Date.now(),
            progressSec: Math.max(0, Math.floor(progressSec)),
            durationSec: Math.max(0, Math.floor(durSec)),
          },
          ...filtered,
        ].slice(0, 100);
      });
    },
    [setHistory]
  );

  // Cleanup local HTML5 audio blob URL helper
  const stopAndReleaseLocalAudio = useCallback(() => {
    localLoadSeqRef.current += 1;
    const audio = localAudioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    if (localBlobUrlRef.current) {
      URL.revokeObjectURL(localBlobUrlRef.current);
      localBlobUrlRef.current = null;
    }
  }, []);

  // Play a track (routes automatically between native HTML5 audio for offline files and YouTube embed for streams)
  const playTrack = useCallback(
    (track: Track, startSec?: number, openNowPlaying = false) => {
      setPlayerError(null);
      skippedIdsRef.current.clear();
      userPausedRef.current = false;
      bgRetryCountRef.current = 0;
      if (resumeTimerRef.current) {
        window.clearTimeout(resumeTimerRef.current);
        resumeTimerRef.current = null;
      }

      const local = isLocalTrack(track);
      const resumeAt = startSec ?? 0;
      setCurrentTrack(track);
      setCurrentTime(resumeAt);
      setDuration(track.durationSec || 0);
      pendingStartRef.current = resumeAt > 0 ? resumeAt : null;

      if (openNowPlaying) navigateToView('playing');

      const alreadyInQueue = queueRef.current.some((q) => q.id === track.id);
      if (!alreadyInQueue) {
        const fetchSeq = (queueFetchSeqRef.current += 1);
        setQueue([track]);
        if (!local) {
          void fetchUpNextTracks(track.id).then((related) => {
            if (queueFetchSeqRef.current !== fetchSeq) return;
            if (related.length > 0) {
              setQueue((prev) => {
                const base = prev.length > 0 ? prev : [track];
                const existing = new Set(base.map((item) => item.id));
                return [...base, ...related.filter((item) => !existing.has(item.id))];
              });
            }
          });
        }
      }
      recordHistory(track, resumeAt, track.durationSec || 0);

      if (local) {
        // Destroy YouTube embed engine so zero remote network/telemetry runs during offline playback
        stopBackgroundKeepAlive();
        playerReadyRef.current = false;
        playerHostDomainRef.current = null;
        setApiReady(false);
        try {
          playerRef.current?.destroy?.();
        } catch {
          // ignore
        }
        playerRef.current = null;
        if (audioHostRef.current) {
          audioHostRef.current.innerHTML = '';
        }
        const seq = (localLoadSeqRef.current += 1);
        void getLocalAudioBlobUrl(track.id)
          .then((blobUrl) => {
            if (localLoadSeqRef.current !== seq) {
              if (blobUrl) URL.revokeObjectURL(blobUrl);
              return;
            }
            if (!blobUrl) {
              setIsPlaying(false);
              setPlayerError('Offline audio file could not be found on this device.');
              return;
            }
            if (localBlobUrlRef.current) {
              URL.revokeObjectURL(localBlobUrlRef.current);
            }
            localBlobUrlRef.current = blobUrl;
            const audio = localAudioRef.current;
            if (!audio) return;
            audio.src = blobUrl;
            audio.volume = isMuted ? 0 : Math.max(0, Math.min(1, volume / 100));
            audio.muted = isMuted;
            audio.playbackRate = playbackRate;
            if (resumeAt > 0) {
              audio.currentTime = resumeAt;
            }
            const p = audio.play();
            if (p && typeof p.catch === 'function') {
              p.catch(() => {
                setIsPlaying(false);
              });
            }
          })
          .catch(() => {
            if (localLoadSeqRef.current === seq) {
              setIsPlaying(false);
              setPlayerError('Unable to load offline audio file.');
            }
          });
        return;
      }

      // Remote stream: stop any active local audio and unlock keep-alive inside gesture
      stopAndReleaseLocalAudio();
      startBackgroundKeepAlive();

      const ready = getReadyPlayer();
      if (ready && typeof ready.loadVideoById === 'function') {
        try {
          if (resumeAt > 0) {
            ready.loadVideoById({videoId: track.id, startSeconds: resumeAt});
          } else {
            ready.loadVideoById(track.id);
          }
          if (typeof ready.setPlaybackRate === 'function') {
            ready.setPlaybackRate(playbackRate);
          }
        } catch {
          // Player still initializing
        }
      }
    },
    [
      getReadyPlayer,
      isMuted,
      navigateToView,
      playbackRate,
      recordHistory,
      setQueue,
      stopAndReleaseLocalAudio,
      volume,
    ]
  );

  const playList = useCallback(
    (tracks: Track[], shouldShuffle = false) => {
      if (tracks.length === 0) return;
      queueFetchSeqRef.current += 1;
      const ordered = shouldShuffle ? shuffleArray(tracks) : tracks;
      setShuffle(shouldShuffle);
      setQueue(ordered);
      playTrack(ordered[0], 0, true);
    },
    [playTrack, setQueue]
  );

  const playNext = useCallback(() => {
    const q = queueRef.current;
    const cur = currentTrackRef.current;
    if (!q.length) return;
    if (!cur) {
      playTrack(q[0], 0);
      return;
    }

    if (shuffleRef.current && q.length > 1) {
      const candidates = q.filter((t) => t.id !== cur.id);
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      if (pick) playTrack(pick, 0);
      return;
    }

    const idx = q.findIndex((t) => t.id === cur.id);
    if (idx >= 0 && idx < q.length - 1) {
      playTrack(q[idx + 1], 0);
    } else if (repeatModeRef.current === 'all') {
      playTrack(q[0], 0);
    }
  }, [playTrack]);

  const playPrev = useCallback(() => {
    if (currentTime > 4) {
      if (isLocalTrack(currentTrackRef.current)) {
        const audio = localAudioRef.current;
        if (audio) audio.currentTime = 0;
      } else {
        getReadyPlayer()?.seekTo?.(0, true);
      }
      setCurrentTime(0);
      return;
    }
    const q = queueRef.current;
    const cur = currentTrackRef.current;
    if (!cur || !q.length) return;
    const idx = q.findIndex((t) => t.id === cur.id);
    if (idx > 0) {
      playTrack(q[idx - 1], 0);
    } else if (repeatModeRef.current === 'all') {
      playTrack(q[q.length - 1], 0);
    }
  }, [currentTime, getReadyPlayer, playTrack]);

  const playNextRef = useRef(playNext);
  playNextRef.current = playNext;

  // Mount invisible background YouTube Embed API audio engine (skip for local offline tracks)
  const targetHost = settings.nocookieEmbed
    ? 'https://www.youtube-nocookie.com'
    : 'https://www.youtube.com';

  useEffect(() => {
    if (!currentTrack || isLocalTrack(currentTrack)) return;
    if (playerRef.current && playerHostDomainRef.current === targetHost) return;

    let cancelled = false;

    loadYouTubeIframeAPI(settingsRef.current.nocookieEmbed)
      .then(() => {
        if (cancelled || !audioHostRef.current || !window.YT?.Player) return;

        if (playerRef.current) {
          playerReadyRef.current = false;
          try {
            playerRef.current.destroy?.();
          } catch {
            // ignore
          }
          playerRef.current = null;
        }
        audioHostRef.current.innerHTML = '';
        const mountNode = document.createElement('div');
        audioHostRef.current.appendChild(mountNode);
        playerHostDomainRef.current = targetHost;
        playerReadyRef.current = false;
        const bootTrackId = currentTrackRef.current?.id || currentTrack.id;

        playerRef.current = new window.YT.Player(mountNode, {
          host: targetHost,
          videoId: bootTrackId,
          width: 240,
          height: 135,
          playerVars: {
            autoplay: 1,
            enablejsapi: 1,
            playsinline: 1,
            modestbranding: 1,
            rel: 0,
            iv_load_policy: 3,
            controls: 0,
            disablekb: 1,
            fs: 0,
            cc_load_policy: 0,
            origin: window.location.origin,
            ...(pendingStartRef.current ? {start: Math.floor(pendingStartRef.current)} : {}),
          },
          events: {
            onReady: (e) => {
              if (cancelled) return;
              playerReadyRef.current = true;
              // Harden the hidden embed iframe: minimal permissions + referrer stripping
              const iframe = audioHostRef.current?.querySelector('iframe');
              if (iframe) {
                iframe.setAttribute('allow', 'autoplay; encrypted-media');
                iframe.setAttribute(
                  'referrerpolicy',
                  settingsRef.current.stripReferrer
                    ? 'no-referrer'
                    : 'strict-origin-when-cross-origin'
                );
                iframe.setAttribute('title', 'Dyne Music background audio');
              }
              setApiReady(true);
              setPlayerError(null);
              e.target.setVolume?.(volume);
              if (isMuted) e.target.mute?.();
              e.target.setPlaybackRate?.(playbackRate);
              const latestId = currentTrackRef.current?.id;
              if (latestId && latestId !== bootTrackId && typeof e.target.loadVideoById === 'function') {
                e.target.loadVideoById(
                  pendingStartRef.current
                    ? {videoId: latestId, startSeconds: pendingStartRef.current}
                    : latestId
                );
              }
              const dur = e.target.getDuration?.() ?? 0;
              if (dur > 0) setDuration(dur);
              pendingStartRef.current = null;
              if (!userPausedRef.current) {
                startBackgroundKeepAlive();
                e.target.playVideo?.();
              }
            },
            onStateChange: (e) => {
              const state = e.data;
              if (state === 1) {
                userPausedRef.current = false;
                bgRetryCountRef.current = 0;
                if (resumeTimerRef.current) {
                  window.clearTimeout(resumeTimerRef.current);
                  resumeTimerRef.current = null;
                }
                setIsPlaying(true);
                setPlayerError(null);
                startBackgroundKeepAlive();
                syncMediaPlaybackState(true);
                const dur = e.target.getDuration?.() ?? 0;
                if (dur > 0) {
                  setDuration(dur);
                  syncMediaPosition(
                    e.target.getCurrentTime?.() ?? 0,
                    dur,
                    playbackRateRef.current
                  );
                }
              } else if (state === 3) {
                // Buffering: keep audio session awake across track switches in background
                if (!userPausedRef.current) {
                  startBackgroundKeepAlive();
                }
              } else if (state === 2 || state === 5 || state === -1) {
                // Guard against browser/YouTube embed pause when backgrounded or auto-advancing
                if (
                  document.visibilityState === 'hidden' &&
                  !userPausedRef.current &&
                  bgRetryCountRef.current < 6
                ) {
                  const delays = [100, 220, 450, 800, 1300, 2000];
                  const delay = delays[bgRetryCountRef.current] ?? 1500;
                  bgRetryCountRef.current += 1;
                  if (resumeTimerRef.current) window.clearTimeout(resumeTimerRef.current);
                  resumeTimerRef.current = window.setTimeout(() => {
                    resumeTimerRef.current = null;
                    if (document.visibilityState === 'hidden' && !userPausedRef.current) {
                      try {
                        startBackgroundKeepAlive();
                        getReadyPlayer()?.playVideo();
                      } catch {
                        // Browser may enforce background suspension
                      }
                    }
                  }, delay);
                  return;
                }
                if (state === 2) {
                  setIsPlaying(false);
                  stopBackgroundKeepAlive();
                  syncMediaPlaybackState(false);
                }
              } else if (state === 0) {
                bgRetryCountRef.current = 0;
                if (repeatModeRef.current === 'one') {
                  userPausedRef.current = false;
                  startBackgroundKeepAlive();
                  e.target.seekTo?.(0, true);
                  e.target.playVideo?.();
                } else if (settingsRef.current.autoPlayNext && queueRef.current.length > 0) {
                  userPausedRef.current = false;
                  startBackgroundKeepAlive();
                  playNextRef.current();
                } else {
                  setIsPlaying(false);
                  stopBackgroundKeepAlive();
                  syncMediaPlaybackState(false);
                }
              }
            },
            onError: (e) => {
              setIsPlaying(false);
              stopBackgroundKeepAlive();
              setPlayerError(getPlayerErrorMessage(e.data));
            },
          },
        });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setPlayerError(err instanceof Error ? err.message : 'Unable to start audio engine.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id, targetHost]);

  // Anonymous SHA-256 hash-prefix SponsorBlock lookup (non-music intros/ad reads)
  useEffect(() => {
    if (!currentTrack || isLocalTrack(currentTrack) || !settings.sponsorBlockEnabled || !isOnline) {
      setSponsorSegments([]);
      return;
    }
    let active = true;
    fetchSponsorSegments(currentTrack.id, settings.sponsorCategories).then((segs) => {
      if (active) setSponsorSegments(segs);
    });
    return () => {
      active = false;
    };
  }, [currentTrack?.id, settings.sponsorBlockEnabled, settings.sponsorCategories, isOnline]);

  // Real-time progress polling + background guard + SponsorBlock auto-skip (remote streams only)
  useEffect(() => {
    if (!apiReady || !currentTrack || isLocalTrack(currentTrack)) return;
    let tick = 0;
    let pausedInBgSince: number | null = null;

    const interval = window.setInterval(() => {
      const p = getReadyPlayer();
      if (!p || typeof p.getCurrentTime !== 'function' || typeof p.getDuration !== 'function') {
        return;
      }
      try {
        const t = p.getCurrentTime();
        const d = p.getDuration();
        if (Number.isFinite(t)) setCurrentTime(t);
        if (Number.isFinite(d) && d > 0) setDuration(d);
        if (Number.isFinite(t) && Number.isFinite(d) && d > 0) {
          syncMediaPosition(t, d, playbackRateRef.current);
        }

        // Only reconcile paused state in background if the YT player itself stays
        // definitively paused after all resume retries have been exhausted.
        if (document.visibilityState === 'hidden' && isPlaying && !userPausedRef.current) {
          const pState = typeof p.getPlayerState === 'function' ? p.getPlayerState() : 1;
          if (pState === 2) {
            if (pausedInBgSince === null) pausedInBgSince = Date.now();
            if (bgRetryCountRef.current < 6) {
              bgRetryCountRef.current += 1;
              startBackgroundKeepAlive();
              p.playVideo();
            } else if (Date.now() - pausedInBgSince > 10000) {
              stopBackgroundKeepAlive();
              setIsPlaying(false);
              syncMediaPlaybackState(false);
              pausedInBgSince = null;
              return;
            }
          } else {
            pausedInBgSince = null;
          }
        } else {
          pausedInBgSince = null;
        }

        if (settingsRef.current.sponsorBlockEnabled && sponsorSegmentsRef.current.length > 0) {
          for (const seg of sponsorSegmentsRef.current) {
            const [start, end] = seg.segment;
            if (t >= start && t < end - 0.5 && !skippedIdsRef.current.has(seg.UUID)) {
              skippedIdsRef.current.add(seg.UUID);
              p.seekTo(end, true);
              showToast(`Skipped ${seg.category.replace('_', ' ')} (${formatTime(end - start)})`);
              break;
            }
          }
        }

        tick += 1;
        if (tick % 10 === 0 && isPlaying && t > 2) {
          recordHistory(currentTrack, t, d || currentTrack.durationSec || 0);
        }
      } catch {
        // ignore transient player read errors
      }
    }, 500);

    return () => window.clearInterval(interval);
  }, [apiReady, currentTrack, getReadyPlayer, isPlaying, recordHistory, showToast]);

  // Keep playback alive when backgrounded & resync UI when returning to foreground
  useEffect(() => {
    const timers: number[] = [];
    const clearWakeTimers = () => {
      while (timers.length > 0) {
        const id = timers.pop();
        if (id !== undefined) window.clearTimeout(id);
      }
    };

    const onVisibility = () => {
      // Native <audio> handles background playback & lock-screen state natively
      if (isLocalTrack(currentTrackRef.current)) return;

      const p = getReadyPlayer();
      if (document.visibilityState === 'hidden') {
        if (isPlayingRef.current && !userPausedRef.current) {
          startBackgroundKeepAlive();
          clearWakeTimers();
          for (const ms of [0, 150, 500]) {
            timers.push(
              window.setTimeout(() => {
                if (
                  document.visibilityState === 'hidden' &&
                  !userPausedRef.current &&
                  !isLocalTrack(currentTrackRef.current)
                ) {
                  try {
                    startBackgroundKeepAlive();
                    getReadyPlayer()?.playVideo();
                  } catch {
                    // ignore
                  }
                }
              }, ms)
            );
          }
        }
        return;
      }

      clearWakeTimers();
      bgRetryCountRef.current = 0;
      if (!p || typeof p.getCurrentTime !== 'function' || typeof p.getDuration !== 'function') {
        return;
      }
      try {
        const t = p.getCurrentTime();
        const d = p.getDuration();
        if (Number.isFinite(t)) setCurrentTime(t);
        if (Number.isFinite(d) && d > 0) {
          setDuration(d);
          syncMediaPosition(t, d, playbackRateRef.current);
        }
        const pState = typeof p.getPlayerState === 'function' ? p.getPlayerState() : -1;
        if (pState === 1) {
          setIsPlaying(true);
          syncMediaPlaybackState(true);
        } else if (pState === 2) {
          setIsPlaying(false);
          syncMediaPlaybackState(false);
        }
      } catch {
        // ignore
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearWakeTimers();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [getReadyPlayer]);

  // Sleep timer countdown
  useEffect(() => {
    if (sleepEndAt === null) {
      setSleepMinutesLeft(null);
      return;
    }
    const update = () => {
      const remainingMs = sleepEndAt - Date.now();
      if (remainingMs <= 0) {
        setSleepEndAt(null);
        setSleepMinutesLeft(null);
        userPausedRef.current = true;
        if (isLocalTrack(currentTrackRef.current)) {
          localAudioRef.current?.pause();
        } else {
          getReadyPlayer()?.pauseVideo();
          stopBackgroundKeepAlive();
        }
        setIsPlaying(false);
        showToast('Sleep timer paused music');
      } else {
        setSleepMinutesLeft(Math.ceil(remainingMs / 60000));
      }
    };
    update();
    const timer = window.setInterval(update, 15000);
    return () => window.clearInterval(timer);
  }, [sleepEndAt, getReadyPlayer, showToast]);

  // Lock-screen & hardware media keys: metadata only updates when track changes
  useEffect(() => {
    if (!currentTrack) {
      clearMediaSession();
      return;
    }
    syncMediaMetadata(currentTrack);
  }, [currentTrack?.id, currentTrack?.title, currentTrack?.artist, currentTrack?.thumbnail]);

  useEffect(() => {
    if (!currentTrack) return;
    syncMediaPlaybackState(isPlaying);
  }, [currentTrack, isPlaying]);

  const playPrevRef = useRef(playPrev);
  playPrevRef.current = playPrev;
  const hasActiveTrack = Boolean(currentTrack);

  // Register MediaSession handlers once while a track is loaded (prevents lock-screen flicker)
  useEffect(() => {
    if (!hasActiveTrack || typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }
    try {
      const ms = navigator.mediaSession;
      ms.setActionHandler('play', () => {
        userPausedRef.current = false;
        bgRetryCountRef.current = 0;
        if (isLocalTrack(currentTrackRef.current)) {
          void localAudioRef.current?.play()?.catch(() => undefined);
        } else {
          startBackgroundKeepAlive();
          getReadyPlayer()?.playVideo();
        }
        setIsPlaying(true);
        syncMediaPlaybackState(true);
      });
      ms.setActionHandler('pause', () => {
        userPausedRef.current = true;
        if (resumeTimerRef.current) {
          window.clearTimeout(resumeTimerRef.current);
          resumeTimerRef.current = null;
        }
        if (isLocalTrack(currentTrackRef.current)) {
          localAudioRef.current?.pause();
        } else {
          getReadyPlayer()?.pauseVideo();
          stopBackgroundKeepAlive();
        }
      });
      ms.setActionHandler('previoustrack', () => playPrevRef.current());
      ms.setActionHandler('nexttrack', () => playNextRef.current());
      ms.setActionHandler('seekbackward', (details) => {
        const offset = details.seekOffset || 10;
        const next = Math.max(0, currentTimeRef.current - offset);
        if (isLocalTrack(currentTrackRef.current)) {
          if (localAudioRef.current) localAudioRef.current.currentTime = next;
        } else {
          getReadyPlayer()?.seekTo?.(next, true);
        }
        setCurrentTime(next);
        syncMediaPosition(next, durationRef.current, playbackRateRef.current);
      });
      ms.setActionHandler('seekforward', (details) => {
        const offset = details.seekOffset || 10;
        const dur = durationRef.current;
        const next = dur > 0 ? Math.min(dur, currentTimeRef.current + offset) : currentTimeRef.current + offset;
        if (isLocalTrack(currentTrackRef.current)) {
          if (localAudioRef.current) localAudioRef.current.currentTime = next;
        } else {
          getReadyPlayer()?.seekTo?.(next, true);
        }
        setCurrentTime(next);
        syncMediaPosition(next, dur, playbackRateRef.current);
      });
      ms.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime !== 'number' || !Number.isFinite(details.seekTime)) return;
        const dur = durationRef.current;
        const next = dur > 0 ? Math.max(0, Math.min(dur, details.seekTime)) : Math.max(0, details.seekTime);
        if (isLocalTrack(currentTrackRef.current)) {
          if (localAudioRef.current) localAudioRef.current.currentTime = next;
        } else {
          getReadyPlayer()?.seekTo?.(next, true);
        }
        setCurrentTime(next);
        syncMediaPosition(next, dur, playbackRateRef.current);
      });
      ms.setActionHandler('stop', () => {
        userPausedRef.current = true;
        if (isLocalTrack(currentTrackRef.current)) {
          localAudioRef.current?.pause();
        } else {
          getReadyPlayer()?.pauseVideo();
          stopBackgroundKeepAlive();
        }
        setIsPlaying(false);
      });
    } catch {
      // ignore unsupported MediaSession features
    }
  }, [getReadyPlayer, hasActiveTrack]);

  // Controls
  const handleTogglePlay = useCallback(() => {
    const local = isLocalTrack(currentTrackRef.current);
    if (isPlaying) {
      userPausedRef.current = true;
      if (resumeTimerRef.current) {
        window.clearTimeout(resumeTimerRef.current);
        resumeTimerRef.current = null;
      }
      if (local) {
        localAudioRef.current?.pause();
      } else {
        stopBackgroundKeepAlive();
        getReadyPlayer()?.pauseVideo();
      }
      setIsPlaying(false);
    } else {
      userPausedRef.current = false;
      bgRetryCountRef.current = 0;
      if (local) {
        const audio = localAudioRef.current;
        if (audio) {
          void audio.play()?.catch(() => setIsPlaying(false));
        }
      } else {
        startBackgroundKeepAlive();
        getReadyPlayer()?.playVideo();
      }
    }
  }, [getReadyPlayer, isPlaying]);

  const handleSeek = useCallback(
    (seconds: number) => {
      setCurrentTime(seconds);
      if (isLocalTrack(currentTrackRef.current)) {
        if (localAudioRef.current) localAudioRef.current.currentTime = seconds;
      } else {
        getReadyPlayer()?.seekTo?.(seconds, true);
      }
      syncMediaPosition(seconds, durationRef.current, playbackRateRef.current);
    },
    [getReadyPlayer]
  );

  const handleVolumeChange = useCallback(
    (vol: number) => {
      setVolume(vol);
      setIsMuted(vol === 0);
      if (localAudioRef.current) {
        localAudioRef.current.muted = vol === 0;
        localAudioRef.current.volume = Math.max(0, Math.min(1, vol / 100));
      }
      const p = getReadyPlayer();
      if (p) {
        if (vol === 0) p.mute?.();
        else {
          p.unMute?.();
          p.setVolume?.(vol);
        }
      }
    },
    [getReadyPlayer, setVolume]
  );

  const handleToggleMute = useCallback(() => {
    const p = getReadyPlayer();
    if (isMuted) {
      setIsMuted(false);
      if (localAudioRef.current) {
        localAudioRef.current.muted = false;
        localAudioRef.current.volume = Math.max(0, Math.min(1, (volume || 75) / 100));
      }
      p?.unMute?.();
      p?.setVolume?.(volume || 75);
    } else {
      setIsMuted(true);
      if (localAudioRef.current) localAudioRef.current.muted = true;
      p?.mute?.();
    }
  }, [getReadyPlayer, isMuted, volume]);

  const handlePlaybackRateChange = useCallback(
    (rate: number) => {
      setPlaybackRate(rate);
      if (localAudioRef.current) localAudioRef.current.playbackRate = rate;
      getReadyPlayer()?.setPlaybackRate?.(rate);
      syncMediaPosition(currentTimeRef.current, durationRef.current, rate);
    },
    [getReadyPlayer]
  );

  const handleCycleRepeat = useCallback(() => {
    setRepeatMode((prev) => (prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'));
  }, []);

  const handleClosePlayer = useCallback(() => {
    userPausedRef.current = true;
    playerReadyRef.current = false;
    if (resumeTimerRef.current) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
    stopAndReleaseLocalAudio();
    stopBackgroundKeepAlive();
    clearMediaSession();
    try {
      playerRef.current?.destroy?.();
    } catch {
      // ignore
    }
    playerRef.current = null;
    playerHostDomainRef.current = null;
    setCurrentTrack(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setApiReady(false);
    setPlayerError(null);
    if (view === 'playing') minimizePlayer();
  }, [minimizePlayer, stopAndReleaseLocalAudio, view]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (!currentTrack) return;

      switch (e.key.toLowerCase()) {
        case ' ':
        case 'k':
          e.preventDefault();
          handleTogglePlay();
          break;
        case 'j':
          if (duration > 0) {
            e.preventDefault();
            handleSeek(Math.max(0, currentTime - 10));
          }
          break;
        case 'l':
          if (duration > 0) {
            e.preventDefault();
            handleSeek(Math.min(duration, currentTime + 10));
          }
          break;
        case 'arrowleft':
          if (duration > 0) {
            e.preventDefault();
            handleSeek(Math.max(0, currentTime - 5));
          }
          break;
        case 'arrowright':
          if (duration > 0) {
            e.preventDefault();
            handleSeek(Math.min(duration, currentTime + 5));
          }
          break;
        case 'm':
          e.preventDefault();
          handleToggleMute();
          break;
        case 'n':
          playNext();
          break;
        case 'p':
          playPrev();
          break;
        case 's':
          setShuffle((v) => !v);
          break;
        case 'r':
          handleCycleRepeat();
          break;
        case 'escape':
          if (view === 'playing') minimizePlayer();
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    currentTrack,
    currentTime,
    duration,
    handleCycleRepeat,
    handleSeek,
    handleToggleMute,
    handleTogglePlay,
    minimizePlayer,
    playNext,
    playPrev,
    view,
  ]);

  // Library actions
  const handleToggleLike = useCallback(
    (track: Track) => {
      setLikedTracks((prev) => {
        const exists = prev.some((t) => t.id === track.id);
        showToast(exists ? 'Removed from Liked' : 'Added to Liked');
        return exists ? prev.filter((t) => t.id !== track.id) : [{...track, addedAt: Date.now()}, ...prev];
      });
    },
    [setLikedTracks, showToast]
  );

  const handleAddToQueue = useCallback(
    (track: Track) => {
      setQueue((prev) => {
        if (prev.some((t) => t.id === track.id)) {
          showToast('Already in queue');
          return prev;
        }
        showToast('Added to queue');
        return [...prev, track];
      });
    },
    [setQueue, showToast]
  );

  const handleMoveQueueItem = useCallback(
    (index: number, direction: -1 | 1) => {
      setQueue((prev) => {
        const nextIdx = index + direction;
        if (nextIdx < 0 || nextIdx >= prev.length) return prev;
        const copy = [...prev];
        const [item] = copy.splice(index, 1);
        copy.splice(nextIdx, 0, item);
        return copy;
      });
    },
    [setQueue]
  );

  const handleCreatePlaylist = useCallback(
    (name: string) => {
      setPlaylists((prev) => [
        {id: `pl-${Date.now()}`, name, trackIds: [], createdAt: Date.now()},
        ...prev,
      ]);
      showToast(`Created "${name}"`);
    },
    [setPlaylists, showToast]
  );

  const handleAddTrackToPlaylist = useCallback(
    (playlistId: string, trackId: string) => {
      setPlaylists((prev) =>
        prev.map((pl) =>
          pl.id === playlistId && !pl.trackIds.includes(trackId)
            ? {...pl, trackIds: [...pl.trackIds, trackId]}
            : pl
        )
      );
      showToast('Added to playlist');
    },
    [setPlaylists, showToast]
  );

  const handleRemoveTrackFromPlaylist = useCallback(
    (playlistId: string, trackId: string) => {
      setPlaylists((prev) =>
        prev.map((pl) =>
          pl.id === playlistId
            ? {...pl, trackIds: pl.trackIds.filter((id) => id !== trackId)}
            : pl
        )
      );
    },
    [setPlaylists]
  );

  // Export / Import / Erase
  const handleExportData = useCallback(() => {
    const payload = {
      app: 'Dyne Music',
      exportedAt: new Date().toISOString(),
      themeId: activeThemeId,
      customThemes,
      settings,
      likedTracks,
      playlists,
      queue,
      history,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dyne-music-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Music library exported');
  }, [activeThemeId, customThemes, history, likedTracks, playlists, queue, settings, showToast]);

  const handleImportData = useCallback(
    (jsonText: string): {ok: boolean; message: string} => {
      try {
        const data = JSON.parse(jsonText) as Partial<{
          themeId: string;
          customThemes: ThemeTokens[];
          settings: PrivacySettings;
          likedTracks: Track[];
          playlists: Playlist[];
          queue: Track[];
          history: HistoryEntry[];
        }>;
        if (typeof data.themeId === 'string') setActiveThemeId(data.themeId);
        if (Array.isArray(data.customThemes)) setCustomThemes(data.customThemes);
        if (data.settings && typeof data.settings === 'object') {
          setSettings({...DEFAULT_PRIVACY_SETTINGS, ...data.settings});
        }
        if (Array.isArray(data.likedTracks)) setLikedTracks(data.likedTracks);
        if (Array.isArray(data.playlists)) setPlaylists(data.playlists);
        if (Array.isArray(data.queue)) setQueue(data.queue);
        if (Array.isArray(data.history)) setHistory(data.history);
        return {ok: true, message: 'Library imported successfully.'};
      } catch {
        return {ok: false, message: 'Invalid JSON file. No changes were made.'};
      }
    },
    [setActiveThemeId, setCustomThemes, setHistory, setLikedTracks, setPlaylists, setQueue, setSettings]
  );

  const handleImportOfflineFiles = useCallback(
    async (files: File[]) => {
      setIsImportingOffline(true);
      try {
        const added = await saveLocalAudioFiles(files);
        if (added.length === 0) {
          showToast('No supported audio files selected');
          return;
        }
        setOfflineTracks((prev) => [...added, ...prev]);
        showToast(`Saved ${added.length} offline ${added.length === 1 ? 'track' : 'tracks'}`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to save audio files offline');
      } finally {
        setIsImportingOffline(false);
      }
    },
    [showToast]
  );

  const handleDeleteOfflineTrack = useCallback(
    async (trackId: string) => {
      try {
        await deleteLocalTrack(trackId);
      } catch {
        // ignore storage error
      }
      setOfflineTracks((prev) => prev.filter((t) => t.id !== trackId));
      setLikedTracks((prev) => prev.filter((t) => t.id !== trackId));
      setQueue((prev) => prev.filter((t) => t.id !== trackId));
      setPlaylists((prev) =>
        prev.map((pl) => ({...pl, trackIds: pl.trackIds.filter((id) => id !== trackId)}))
      );
      if (currentTrackRef.current?.id === trackId) {
        stopAndReleaseLocalAudio();
        setCurrentTrack(null);
        setIsPlaying(false);
        setCurrentTime(0);
        setDuration(0);
        if (viewRef.current === 'playing') minimizePlayer();
      }
      showToast('Removed offline file');
    },
    [minimizePlayer, setLikedTracks, setPlaylists, setQueue, showToast, stopAndReleaseLocalAudio]
  );

  const handleClearAllData = useCallback(() => {
    stopAndReleaseLocalAudio();
    void clearAllLocalTracks().catch(() => undefined);
    setOfflineTracks([]);
    setLikedTracks([]);
    setPlaylists([]);
    setHistory([]);
    setQueue([]);
    setCustomThemes([]);
    setActiveThemeId('obsidian');
    setSettings(DEFAULT_PRIVACY_SETTINGS);
    try {
      window.localStorage.clear();
    } catch {
      // ignore
    }
  }, [
    setActiveThemeId,
    setCustomThemes,
    setHistory,
    setLikedTracks,
    setPlaylists,
    setQueue,
    setSettings,
    stopAndReleaseLocalAudio,
  ]);

  const navItems: Array<{id: ActiveView; label: string}> = [
    {id: 'explore', label: 'Listen'},
    {id: 'library', label: 'Library'},
    {id: 'themes', label: 'Themes'},
    {id: 'privacy', label: 'Privacy'},
  ];

  return (
    <div
      className="relative min-h-dvh bg-[var(--qt-bg)] text-[var(--qt-ink)] transition-[filter] duration-150"
      style={brightness < 100 && view === 'playing' ? {filter: `brightness(${brightness}%)`} : undefined}
    >
      {/* Edge-to-edge root backdrop: drifting album aura in Now Playing, quiet ambient wash elsewhere */}
      {view === 'playing' && currentTrack ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#09090B]"
        >
          {isLocalTrack(currentTrack) && !currentTrack.thumbnail ? (
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(var(--qt-accent-rgb),0.32),transparent_60%),radial-gradient(circle_at_80%_75%,rgba(var(--qt-accent-rgb),0.14),transparent_65%)]" />
          ) : (
            <img
              src={
                proxyArtworkUrl(currentTrack.thumbnail) ||
                getThumbnailUrl(currentTrack.id, 'hq')
              }
              alt=""
              referrerPolicy="no-referrer"
              className="animate-qt-aura h-full w-full object-cover opacity-[0.44] blur-[72px] saturate-[1.85]"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-[#09090B]/15 via-[#09090B]/50 to-[#09090B]/95" />
        </div>
      ) : (
        <div
          aria-hidden="true"
          className="qt-ambient-wash pointer-events-none fixed inset-x-0 top-0 z-0 h-[420px]"
        />
      )}

      {/* Native HTML5 audio engine for true offline local files */}
      <audio
        ref={localAudioRef}
        preload="auto"
        playsInline
        className="hidden"
        onPlay={() => {
          if (!isLocalTrack(currentTrackRef.current)) return;
          userPausedRef.current = false;
          setIsPlaying(true);
          setPlayerError(null);
          syncMediaPlaybackState(true);
        }}
        onPause={() => {
          if (!isLocalTrack(currentTrackRef.current)) return;
          setIsPlaying(false);
          syncMediaPlaybackState(false);
        }}
        onLoadedMetadata={(e) => {
          if (!isLocalTrack(currentTrackRef.current)) return;
          const dur = e.currentTarget.duration;
          if (Number.isFinite(dur) && dur > 0) {
            setDuration(dur);
            syncMediaPosition(e.currentTarget.currentTime, dur, playbackRateRef.current);
          }
        }}
        onTimeUpdate={(e) => {
          if (!isLocalTrack(currentTrackRef.current)) return;
          const t = e.currentTarget.currentTime;
          const d = e.currentTarget.duration;
          if (Number.isFinite(t)) setCurrentTime(t);
          if (Number.isFinite(d) && d > 0) {
            setDuration(d);
            syncMediaPosition(t, d, playbackRateRef.current);
          }
        }}
        onEnded={() => {
          const cur = currentTrackRef.current;
          if (!isLocalTrack(cur)) return;
          if (repeatModeRef.current === 'one') {
            userPausedRef.current = false;
            const audio = localAudioRef.current;
            if (audio) {
              audio.currentTime = 0;
              void audio.play()?.catch(() => undefined);
            }
          } else if (settingsRef.current.autoPlayNext && queueRef.current.length > 1) {
            userPausedRef.current = false;
            playNextRef.current();
          } else {
            setIsPlaying(false);
            syncMediaPlaybackState(false);
          }
        }}
        onError={() => {
          if (!isLocalTrack(currentTrackRef.current)) return;
          setIsPlaying(false);
          syncMediaPlaybackState(false);
          setPlayerError('Could not decode this audio file in your browser.');
        }}
      />

      {/* Hidden YouTube Embed API background audio engine (off-screen with full player bounds) */}
      <div
        ref={audioHostRef}
        aria-hidden="true"
        className="pointer-events-none fixed -left-[480px] bottom-0 z-0 h-[135px] w-[240px] overflow-hidden opacity-0"
      />

      <OfflineIndicator />

      {/* Top Navigation Bar — hidden on mobile during full-screen Now Playing, seamless translucent on desktop */}
      <header
        className={`pt-safe sticky top-0 z-30 ${
          view === 'playing'
            ? `hidden text-[#F5F4F0] [--qt-ink:#F5F4F0] [--qt-muted:rgba(245,244,240,0.72)] [--qt-border:rgba(245,244,240,0.14)] md:block ${
                isScrolled ? 'bg-[#09090B]/78 backdrop-blur-xl' : 'bg-transparent'
              }`
            : 'qt-scrim border-b border-[var(--qt-border)] transition-colors duration-200'
        }`}
      >
        <div className="mx-auto flex h-[54px] max-w-7xl items-center justify-between gap-6 px-4 sm:h-[58px] sm:gap-8 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => navigateToView('explore')}
            className="inline-flex shrink-0 items-center gap-2.5 whitespace-nowrap no-underline focus:outline-none"
          >
            <DyneLogo className="h-7 w-7" />
            <span className="font-display text-[18px] font-semibold tracking-[-0.03em] text-[var(--qt-ink)]">
              Dyne Music
            </span>
          </button>

          <nav aria-label="Primary navigation" className="hidden items-center gap-7 md:flex">
            {navItems.map((item) => {
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateToView(item.id)}
                  className={`relative shrink-0 whitespace-nowrap py-1 text-[13.5px] font-medium transition-colors ${
                    active
                      ? 'text-[var(--qt-ink)]'
                      : 'text-[var(--qt-muted)] hover:text-[var(--qt-ink)]'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute inset-x-0 -bottom-[18px] h-[2px] rounded-full bg-[var(--qt-accent)]" />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <PWAInstallButton variant="header" />
            {currentTrack && view !== 'playing' && (
              <button
                type="button"
                onClick={() => navigateToView('playing')}
                className="qt-chip hidden min-h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-medium md:inline-flex"
              >
                <Disc3
                  className={`h-3.5 w-3.5 text-[var(--qt-accent)] ${
                    isPlaying ? 'animate-[spin_6s_linear_infinite]' : ''
                  }`}
                />
                <span>Playing</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main
        className={`relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 ${
          view === 'playing'
            ? 'pt-safe py-1 pb-3 md:py-1 md:pb-3 lg:py-2 lg:pb-4'
            : currentTrack
              ? 'py-4 pb-36 sm:py-8 md:pb-24'
              : 'py-4 pb-24 sm:py-8 md:pb-12'
        }`}
      >
        {/* Keep active tab mounted while Now Playing is open so minimizing preserves search, collections, sub-tabs, and scroll */}
        <div key={activeTab} className={view === 'playing' ? 'hidden' : 'animate-qt-fade-up'}>
          {activeTab === 'explore' && (
            <ExploreView
              catalog={STARTER_TRACKS}
              currentTrackId={currentTrack?.id || null}
              isPlaying={isPlaying}
              likedIds={likedIds}
              queueIds={queueIds}
              isOnline={isOnline}
              backHandlerRef={exploreBackHandlerRef}
              onPushBackEntry={pushBackEntry}
              onPlay={(track) => playTrack(track, 0, false)}
              onPlayAll={(tracks, shouldShuffle) => playList(tracks, shouldShuffle)}
              onToggleLike={handleToggleLike}
              onAddToQueue={handleAddToQueue}
            />
          )}

          {activeTab === 'library' && (
            <LibraryView
              likedTracks={likedTracks}
              offlineTracks={offlineTracks}
              isImportingOffline={isImportingOffline}
              queue={queue}
              playlists={playlists}
              history={history}
              currentTrackId={currentTrack?.id || null}
              isPlaying={isPlaying}
              allKnownTracks={allKnownTracks}
              onPlay={(track, startSec) => playTrack(track, startSec, false)}
              onPlayList={(tracks, shouldShuffle) => playList(tracks, shouldShuffle)}
              onToggleLike={handleToggleLike}
              onImportOfflineFiles={handleImportOfflineFiles}
              onDeleteOfflineTrack={handleDeleteOfflineTrack}
              onRemoveFromQueue={(trackId) =>
                setQueue((prev) => prev.filter((t) => t.id !== trackId))
              }
              onMoveQueueItem={handleMoveQueueItem}
              onClearQueue={() => {
                setQueue([]);
                showToast('Queue cleared');
              }}
              onCreatePlaylist={handleCreatePlaylist}
              onDeletePlaylist={(id) => {
                setPlaylists((prev) => prev.filter((p) => p.id !== id));
                showToast('Playlist deleted');
              }}
              onAddTrackToPlaylist={handleAddTrackToPlaylist}
              onRemoveTrackFromPlaylist={handleRemoveTrackFromPlaylist}
              onClearHistory={() => {
                setHistory([]);
                showToast('Listening history cleared');
              }}
            />
          )}

          {activeTab === 'themes' && (
            <ThemesView
              activeThemeId={activeThemeId}
              customThemes={customThemes}
              onSelectTheme={(theme) => {
                setActiveThemeId(theme.id);
                showToast(`Applied ${theme.name} theme`);
              }}
              onSaveCustomTheme={(theme) => {
                setCustomThemes((prev) => [...prev, theme]);
                setActiveThemeId(theme.id);
                showToast(`Saved "${theme.name}"`);
              }}
              onDeleteCustomTheme={(id) => {
                setCustomThemes((prev) => prev.filter((t) => t.id !== id));
                if (activeThemeId === id) setActiveThemeId('obsidian');
              }}
            />
          )}

          {activeTab === 'privacy' && (
            <PrivacyView
              settings={settings}
              likedCount={likedTracks.length}
              playlistCount={playlists.length}
              historyCount={history.length}
              onChangeSettings={setSettings}
              onExportData={handleExportData}
              onImportData={handleImportData}
              onClearAllData={handleClearAllData}
            />
          )}
        </div>

        {view === 'playing' && currentTrack && (
          <NowPlayingView
            track={currentTrack}
            queue={queue}
            playlists={playlists}
            isPlaying={isPlaying}
            currentTime={currentTime}
            duration={duration}
            volume={volume}
            isMuted={isMuted}
            playbackRate={playbackRate}
            shuffle={shuffle}
            repeatMode={repeatMode}
            gesturesEnabled={settings.gestureControlsEnabled}
            brightness={brightness}
            sleepMinutesLeft={sleepMinutesLeft}
            sponsorSegments={sponsorSegments}
            isLiked={likedIds.has(currentTrack.id)}
            hasPrev={hasPrev}
            hasNext={hasNext}
            playerError={playerError}
            onPlayTrack={(track) => playTrack(track, 0, true)}
            onTogglePlay={handleTogglePlay}
            onSeek={handleSeek}
            onPrev={playPrev}
            onNext={playNext}
            onVolumeChange={handleVolumeChange}
            onToggleMute={handleToggleMute}
            onPlaybackRateChange={handlePlaybackRateChange}
            onToggleShuffle={() => setShuffle((v) => !v)}
            onCycleRepeat={handleCycleRepeat}
            onBrightnessChange={setBrightness}
            onSetSleepTimer={(mins) => {
              setSleepEndAt(mins === null ? null : Date.now() + mins * 60000);
              showToast(mins === null ? 'Sleep timer off' : `Sleep timer set for ${mins}m`);
            }}
            onToggleLike={handleToggleLike}
            onAddTrackToPlaylist={handleAddTrackToPlaylist}
            onMinimize={minimizePlayer}
          />
        )}
      </main>

      {/* Persistent Background Music Mini-Player */}
      {currentTrack && view !== 'playing' && (
        <MiniPlayer
          track={currentTrack}
          isPlaying={isPlaying}
          currentTime={currentTime}
          duration={duration}
          hasNext={hasNext}
          onExpand={() => navigateToView('playing')}
          onTogglePlay={handleTogglePlay}
          onNext={playNext}
          onPrev={playPrev}
          onClose={handleClosePlayer}
        />
      )}

      {/* Subtle transient feedback toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`qt-glass-dock pointer-events-none fixed left-1/2 z-50 -translate-x-1/2 rounded-full px-4 py-2 text-xs font-medium text-[var(--qt-ink)] whitespace-nowrap md:bottom-6 ${
            currentTrack && view !== 'playing'
              ? 'bottom-[calc(134px+env(safe-area-inset-bottom,0px))]'
              : 'bottom-[calc(74px+env(safe-area-inset-bottom,0px))]'
          }`}
        >
          {toast}
        </div>
      )}

      {/* Soft mobile edge scrim behind floating bars so scrolled headings don't slice between them */}
      {view !== 'playing' && (
        <div
          aria-hidden="true"
          className={`pointer-events-none fixed inset-x-0 bottom-0 z-20 bg-gradient-to-t from-[var(--qt-bg)] via-[var(--qt-bg)]/88 to-transparent md:hidden ${
            currentTrack
              ? 'h-[calc(134px+env(safe-area-inset-bottom,0px))]'
              : 'h-[calc(78px+env(safe-area-inset-bottom,0px))]'
          }`}
        />
      )}

      {/* Floating Apple Music style glass pill navigation dock */}
      {view !== 'playing' && (
        <nav
          aria-label="Mobile navigation"
          className="qt-glass-dock fixed bottom-2 left-2.5 right-2.5 z-40 rounded-[24px] pb-[env(safe-area-inset-bottom,0px)] md:hidden"
        >
          <div className="grid h-[54px] grid-cols-4 items-center px-1">
            {(
              [
                {id: 'explore', label: 'Listen', Icon: Compass},
                {id: 'library', label: 'Library', Icon: Library},
                {id: 'themes', label: 'Themes', Icon: Palette},
                {id: 'privacy', label: 'Privacy', Icon: Shield},
              ] as const
            ).map(({id, label, Icon}) => {
              const active = view === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    if (!active) haptic('light');
                    navigateToView(id);
                  }}
                  className={`flex h-[44px] flex-col items-center justify-center gap-0.5 rounded-[19px] transition-all duration-200 ease-[var(--qt-spring)] active:scale-92 ${
                    active
                      ? 'bg-[var(--qt-ink)]/[0.11] text-[var(--qt-ink)]'
                      : 'text-[var(--qt-muted)]'
                  }`}
                >
                  <Icon
                    className={`h-[18px] w-[18px] ${active ? 'text-[var(--qt-accent)]' : ''}`}
                    strokeWidth={active ? 2.2 : 1.75}
                  />
                  <span className="text-[10px] font-semibold leading-none tracking-[0.01em]">
                    {label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}
