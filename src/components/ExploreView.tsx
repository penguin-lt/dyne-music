import {useEffect, useMemo, useRef, useState, type MutableRefObject} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Disc3,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Shuffle,
  X,
} from 'lucide-react';
import {haptic} from '../lib/haptics';
import {
  extractYouTubeVideoId,
  fetchTrackMetadata,
  isUnsupportedYouTubeUrl,
  proxyArtworkUrl,
} from '../lib/youtube';
import type {HomeChip, HomeFeed, HomeItem, HomeShelf, Track} from '../types';
import {TrackArtwork} from './TrackArtwork';
import {TrackRow} from './TrackRow';

interface ExploreViewProps {
  catalog: Track[];
  currentTrackId: string | null;
  isPlaying: boolean;
  likedIds: Set<string>;
  queueIds: Set<string>;
  isOnline: boolean;
  backHandlerRef?: MutableRefObject<(() => boolean) | null>;
  onPushBackEntry?: () => void;
  onPlay: (track: Track) => void;
  onPlayAll: (tracks: Track[], shuffle?: boolean) => void;
  onToggleLike: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
}

interface BrowseCollection {
  browseId: string;
  title: string;
  subtitle: string;
  thumbnail: string;
  tracks: Track[];
}

const HOME_CACHE_KEY = 'qt:cache:home:v1';
const BROWSE_CACHE_KEY = 'qt:cache:browse:v1';
const SEARCH_CACHE_KEY = 'qt:cache:search:v1';
const MAX_HOME_CHIPS_CACHED = 7;
const MAX_BROWSE_CACHED = 15;
const MAX_SEARCH_CACHED = 20;

interface StoredHomeSnapshot {
  chips: HomeChip[];
  shelvesByKey: Record<string, HomeShelf[]>;
  updatedAt: number;
}

function readHomeSnapshot(): StoredHomeSnapshot {
  try {
    const raw = window.localStorage.getItem(HOME_CACHE_KEY);
    if (!raw) return {chips: [], shelvesByKey: {}, updatedAt: 0};
    const parsed = JSON.parse(raw) as Partial<StoredHomeSnapshot>;
    return {
      chips: Array.isArray(parsed.chips) ? parsed.chips : [],
      shelvesByKey:
        parsed.shelvesByKey && typeof parsed.shelvesByKey === 'object' ? parsed.shelvesByKey : {},
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
    };
  } catch {
    return {chips: [], shelvesByKey: {}, updatedAt: 0};
  }
}

function writeHomeSnapshot(chips: HomeChip[], shelvesByKey: Record<string, HomeShelf[]>): void {
  try {
    const pruned: Record<string, HomeShelf[]> = {};
    const keys = Object.keys(shelvesByKey);
    const keepKeys = keys.slice(-MAX_HOME_CHIPS_CACHED);
    for (const k of keepKeys) {
      if (Array.isArray(shelvesByKey[k]) && shelvesByKey[k].length > 0) {
        pruned[k] = shelvesByKey[k];
      }
    }
    const payload: StoredHomeSnapshot = {
      chips,
      shelvesByKey: pruned,
      updatedAt: Date.now(),
    };
    window.localStorage.setItem(HOME_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

function readCachedRecord<T>(storageKey: string): Record<string, T> {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, T>) : {};
  } catch {
    return {};
  }
}

function writeCachedRecord<T>(storageKey: string, key: string, value: T, maxEntries: number): void {
  try {
    const map = readCachedRecord<T>(storageKey);
    delete map[key];
    map[key] = value;
    const keys = Object.keys(map);
    while (keys.length > maxEntries) {
      const oldest = keys.shift();
      if (oldest) delete map[oldest];
    }
    window.localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function homeItemToTrack(item: HomeItem): Track {
  const videoId = item.videoId || item.id;
  const artistPart = item.subtitle.split('•')[0]?.trim() || 'YouTube Music';
  return {
    id: videoId,
    title: item.title,
    artist: artistPart,
    duration: item.duration,
    durationSec: item.durationSec,
    thumbnail: item.thumbnail || undefined,
    genre: 'Ambient',
    source: 'catalog',
  };
}

function LiveEqBars() {
  return (
    <span className="flex h-3 items-end gap-[2px]" aria-hidden="true">
      <span className="qt-eq-bar h-full w-[2.5px] rounded-full bg-current" style={{animationDelay: '0ms'}} />
      <span className="qt-eq-bar h-full w-[2.5px] rounded-full bg-current" style={{animationDelay: '220ms'}} />
      <span className="qt-eq-bar h-full w-[2.5px] rounded-full bg-current" style={{animationDelay: '440ms'}} />
    </span>
  );
}

function ShelfSkeleton() {
  return (
    <div className="space-y-7 sm:space-y-9" aria-busy="true" aria-label="Loading home">
      <div className="space-y-3 sm:space-y-3.5">
        <div className="h-5 w-36 animate-pulse rounded-md bg-[var(--qt-surface-alt)]" />
        <div className="no-scrollbar -mx-4 flex gap-3 overflow-hidden px-4 sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-5 sm:px-0 lg:grid-cols-4">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className={`aspect-square w-[192px] shrink-0 animate-pulse rounded-[18px] bg-[var(--qt-surface-alt)] sm:w-auto sm:shrink sm:rounded-[22px] ${
                idx === 3 ? 'hidden lg:block' : ''
              }`}
            />
          ))}
        </div>
      </div>

      <div className="space-y-3 sm:space-y-3.5">
        <div className="h-5 w-32 animate-pulse rounded-md bg-[var(--qt-surface-alt)]" />
        <div className="no-scrollbar -mx-4 flex gap-3 overflow-hidden px-4 sm:mx-0 sm:grid sm:grid-cols-4 sm:gap-5 sm:px-0 lg:grid-cols-5">
          {[0, 1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className={`w-[138px] shrink-0 space-y-2 sm:w-auto sm:shrink sm:space-y-2.5 ${
                idx === 4 ? 'hidden lg:block' : ''
              }`}
            >
              <div className="aspect-square w-full animate-pulse rounded-[14px] bg-[var(--qt-surface-alt)]" />
              <div className="h-3.5 w-4/5 animate-pulse rounded bg-[var(--qt-surface-alt)]" />
              <div className="h-3 w-3/5 animate-pulse rounded bg-[var(--qt-surface-alt)]/60" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Apple Music style oversized editorial highlight card with frosted bottom band */
function HeroCard({
  item,
  isCurrent,
  isPlaying,
  onSelect,
}: {
  item: HomeItem;
  isCurrent: boolean;
  isPlaying: boolean;
  onSelect: (item: HomeItem) => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <button
      type="button"
      onClick={() => {
        haptic('light');
        onSelect(item);
      }}
      className="qt-press group relative aspect-square w-[192px] shrink-0 snap-start overflow-hidden rounded-[18px] bg-[var(--qt-surface-alt)] text-left shadow-[0_18px_40px_-18px_rgba(0,0,0,0.68)] ring-1 ring-[var(--qt-border-strong)] sm:w-auto sm:shrink sm:rounded-[22px]"
    >
      {item.thumbnail && !imgFailed ? (
        <img
          src={proxyArtworkUrl(item.thumbnail)}
          alt={item.title}
          loading="eager"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover transition-transform duration-500 ease-[var(--qt-spring)] group-hover:scale-[1.045]"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-[var(--qt-muted)]">
          <Disc3 className="h-12 w-12" strokeWidth={1.3} />
        </div>
      )}

      {/* Rich layered bottom scrim carrying clean white editorial caption */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[52%] bg-gradient-to-t from-black/90 via-black/48 to-transparent"
      />

      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-3 sm:gap-2.5 sm:p-4">
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-[14.5px] font-semibold leading-tight tracking-[-0.02em] text-white sm:text-[15.5px]">
            {item.title}
          </p>
          {item.subtitle && (
            <p className="mt-0.5 truncate text-[11.5px] font-medium text-white/70 sm:mt-1 sm:text-[12px]">
              {item.subtitle}
            </p>
          )}
        </div>

        {isCurrent && isPlaying ? (
          <span
            aria-hidden="true"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/20 text-white backdrop-blur-md sm:h-8 sm:w-8"
          >
            <LiveEqBars />
          </span>
        ) : (
          <span
            aria-hidden="true"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/20 text-white backdrop-blur-md transition-transform duration-200 group-hover:scale-110 group-hover:bg-white group-hover:text-black sm:h-8 sm:w-8"
          >
            <Play className="h-3 w-3 translate-x-[0.5px] fill-current sm:h-3.5 sm:w-3.5" />
          </span>
        )}
      </div>
    </button>
  );
}

function ShelfCard({
  item,
  isCurrent,
  isPlaying,
  onSelect,
}: {
  item: HomeItem;
  isCurrent: boolean;
  isPlaying: boolean;
  onSelect: (item: HomeItem) => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <button
      type="button"
      onClick={() => {
        haptic('light');
        onSelect(item);
      }}
      className="qt-press group flex w-[138px] shrink-0 snap-start flex-col gap-2 text-left sm:w-auto sm:shrink sm:gap-2.5"
    >
      <div className="qt-art-frame relative aspect-square w-full overflow-hidden rounded-[14px] bg-[var(--qt-surface-alt)] sm:rounded-[15px]">
        {item.thumbnail && !imgFailed ? (
          <img
            src={proxyArtworkUrl(item.thumbnail)}
            alt={item.title}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className={`h-full w-full object-cover transition-transform duration-500 ease-[var(--qt-spring)] ${
              isCurrent && !isPlaying ? 'scale-95 opacity-80' : 'group-hover:scale-[1.04]'
            }`}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-[var(--qt-muted)]">
            <Disc3 className="h-8 w-8" strokeWidth={1.4} />
          </div>
        )}

        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent opacity-0 transition-opacity duration-200 group-hover:opacity-100"
        />

        {isCurrent && isPlaying ? (
          <span
            aria-hidden="true"
            className="qt-scrim absolute bottom-2.5 right-2.5 flex h-8 w-8 items-center justify-center rounded-full text-[var(--qt-accent)] ring-1 ring-white/10"
          >
            <LiveEqBars />
          </span>
        ) : (
          <span
            aria-hidden="true"
            className="absolute bottom-2.5 right-2.5 hidden h-9 w-9 translate-y-1 items-center justify-center rounded-full bg-[var(--qt-ink)] text-[var(--qt-bg)] opacity-0 shadow-lg transition-all duration-200 ease-[var(--qt-spring)] group-hover:translate-y-0 group-hover:opacity-100 sm:flex"
          >
            <Play className="h-3.5 w-3.5 translate-x-[0.5px] fill-current" />
          </span>
        )}
      </div>

      <div className="min-w-0 px-0.5">
        <p
          className={`truncate text-[13.5px] font-medium leading-snug tracking-[-0.01em] transition-colors ${
            isCurrent ? 'text-[var(--qt-accent)]' : 'text-[var(--qt-ink)]'
          }`}
        >
          {item.title}
        </p>
        {item.subtitle && (
          <p className="mt-0.5 truncate text-[12px] leading-snug text-[var(--qt-muted)]">
            {item.subtitle}
          </p>
        )}
      </div>
    </button>
  );
}

export function ExploreView({
  catalog,
  currentTrackId,
  isPlaying,
  likedIds,
  queueIds,
  isOnline,
  backHandlerRef,
  onPushBackEntry,
  onPlay,
  onPlayAll,
  onToggleLike,
  onAddToQueue,
}: ExploreViewProps) {
  const [query, setQuery] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [searchResults, setSearchResults] = useState<Track[] | null>(null);
  const [activeQuery, setActiveQuery] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const initialHomeRef = useRef<StoredHomeSnapshot | null>(null);
  if (initialHomeRef.current === null) {
    initialHomeRef.current = readHomeSnapshot();
  }

  const [chips, setChips] = useState<HomeChip[]>(() => initialHomeRef.current?.chips || []);
  const [activeChipParams, setActiveChipParams] = useState<string>('');
  const [homeCache, setHomeCache] = useState<Record<string, HomeShelf[]>>(
    () => initialHomeRef.current?.shelvesByKey || {}
  );
  const [isHomeLoading, setIsHomeLoading] = useState(false);
  const [homeFailed, setHomeFailed] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const revalidatedKeysRef = useRef<Set<string>>(new Set());
  const forceRefreshNextRef = useRef(false);

  const [activeCollection, setActiveCollection] = useState<BrowseCollection | null>(null);
  const [isBrowseLoading, setIsBrowseLoading] = useState(false);
  const [browseError, setBrowseError] = useState<string | null>(null);

  // Android pull-to-refresh state
  const [pullDist, setPullDist] = useState(0);
  const pullStartYRef = useRef<number | null>(null);
  const pullingRef = useRef(false);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
    };
  }, []);

  const cacheKey = activeChipParams || '__all__';
  const shelves = homeCache[cacheKey];

  useEffect(() => {
    if (!backHandlerRef) return;
    if (activeCollection !== null) {
      backHandlerRef.current = () => {
        setActiveCollection(null);
        setBrowseError(null);
        return true;
      };
    } else if (searchResults !== null) {
      backHandlerRef.current = () => {
        setQuery('');
        setSearchResults(null);
        setActiveQuery(null);
        setErrorMsg(null);
        return true;
      };
    } else {
      backHandlerRef.current = null;
    }
    return () => {
      if (backHandlerRef) backHandlerRef.current = null;
    };
  }, [activeCollection, searchResults, backHandlerRef]);

  useEffect(() => {
    if (!isOnline || searchResults !== null || activeCollection !== null) {
      return;
    }

    const hasCached = Boolean(homeCache[cacheKey]?.length);
    const forceRefresh = forceRefreshNextRef.current;

    // Skip duplicate fetch if this tab was already revalidated in this session
    if (hasCached && !forceRefresh && revalidatedKeysRef.current.has(cacheKey)) {
      return;
    }

    let cancelled = false;
    forceRefreshNextRef.current = false;
    revalidatedKeysRef.current.add(cacheKey);
    if (!hasCached) {
      setIsHomeLoading(true);
    }
    setHomeFailed(false);

    const params = new URLSearchParams();
    if (activeChipParams) params.set('params', activeChipParams);
    if (forceRefresh) params.set('refresh', '1');
    const qs = params.toString();
    const url = qs ? `/api/home?${qs}` : '/api/home';

    fetch(url, {referrerPolicy: 'no-referrer'})
      .then((res) => (res.ok ? res.json() : null))
      .then((data: (HomeFeed & {source?: string}) | null) => {
        if (cancelled) return;
        if (!data || !Array.isArray(data.shelves) || data.shelves.length === 0) {
          if (!hasCached) setHomeFailed(true);
          return;
        }
        const nextChips =
          data.chips && data.chips.length > 0 && chips.length === 0 ? data.chips : chips;
        if (nextChips !== chips) {
          setChips(nextChips);
        }
        setHomeCache((prev) => {
          const next = {...prev, [cacheKey]: data.shelves};
          writeHomeSnapshot(nextChips, next);
          return next;
        });
      })
      .catch(() => {
        if (!cancelled && !hasCached) setHomeFailed(true);
      })
      .finally(() => {
        if (!cancelled) setIsHomeLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    isOnline,
    searchResults,
    activeCollection,
    cacheKey,
    activeChipParams,
    homeCache,
    chips,
    refreshNonce,
  ]);

  const handleOpenItem = async (item: HomeItem) => {
    if (item.kind === 'track' && item.videoId) {
      onPlay(homeItemToTrack(item));
      return;
    }

    if (!item.browseId) return;

    const cachedCol = readCachedRecord<BrowseCollection>(BROWSE_CACHE_KEY)[item.browseId];
    setBrowseError(null);
    setIsBrowseLoading(!cachedCol);
    onPushBackEntry?.();
    setActiveCollection(
      cachedCol || {
        browseId: item.browseId,
        title: item.title,
        subtitle: item.subtitle,
        thumbnail: item.thumbnail,
        tracks: [],
      }
    );

    if (!isOnline) {
      setIsBrowseLoading(false);
      if (!cachedCol) setBrowseError('Unavailable offline');
      return;
    }

    try {
      const res = await fetch(`/api/browse?id=${encodeURIComponent(item.browseId)}`, {
        referrerPolicy: 'no-referrer',
      });
      if (!res.ok) throw new Error('Browse failed');
      const data = (await res.json()) as {
        title?: string;
        subtitle?: string;
        thumbnail?: string;
        tracks?: Track[];
      };
      const tracks = Array.isArray(data.tracks) ? data.tracks : [];
      if (tracks.length === 0 && cachedCol) return;
      const collection: BrowseCollection = {
        browseId: item.browseId,
        title: data.title || item.title,
        subtitle: data.subtitle || item.subtitle,
        thumbnail: data.thumbnail || item.thumbnail,
        tracks,
      };
      setActiveCollection(collection);
      if (tracks.length > 0) {
        writeCachedRecord(BROWSE_CACHE_KEY, item.browseId, collection, MAX_BROWSE_CACHED);
      }
    } catch {
      if (!cachedCol) setBrowseError('Unavailable');
    } finally {
      setIsBrowseLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setSearchResults(null);
      setActiveQuery(null);
      setErrorMsg(null);
      return;
    }

    setErrorMsg(null);

    if (isUnsupportedYouTubeUrl(trimmed)) {
      setErrorMsg('Use a music.youtube.com link');
      return;
    }

    const directId = extractYouTubeVideoId(trimmed);
    if (directId) {
      setIsLoading(true);
      try {
        const meta = await fetchTrackMetadata(directId);
        const track: Track = {
          id: directId,
          title: meta.title || `Track (${directId})`,
          artist: meta.artist || 'YouTube Music',
          album: meta.album,
          duration: meta.duration,
          durationSec: meta.durationSec,
          thumbnail: meta.thumbnail,
          genre: meta.genre || 'Ambient',
          source: 'url',
          addedAt: Date.now(),
        };
        setQuery('');
        setSearchResults(null);
        setActiveQuery(null);
        setActiveCollection(null);
        onPlay(track);
      } finally {
        setIsLoading(false);
      }
      return;
    }

    const normalizedKey = trimmed.toLowerCase().replace(/\s+/g, ' ');
    const findLocalMatches = () =>
      catalog.filter(
        (t) =>
          t.title.toLowerCase().includes(normalizedKey) ||
          t.artist.toLowerCase().includes(normalizedKey) ||
          t.genre.toLowerCase().includes(normalizedKey)
      );

    if (!isOnline) {
      const cached = readCachedRecord<Track[]>(SEARCH_CACHE_KEY)[normalizedKey];
      const localMatches = findLocalMatches();
      const merged = cached && cached.length > 0 ? cached : localMatches;
      setActiveCollection(null);
      if (searchResults === null) onPushBackEntry?.();
      setSearchResults(merged);
      setActiveQuery(trimmed);
      if (cached && cached.length > 0) setErrorMsg('Offline — showing cached results');
      return;
    }

    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    const seq = ++searchSeqRef.current;
    const timeoutId = window.setTimeout(() => controller.abort(), 12000);

    setIsLoading(true);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, {
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
      });
      if (!res.ok) throw new Error('Search unavailable');
      const data = (await res.json()) as {results?: Track[]};
      if (seq !== searchSeqRef.current) return;
      const results = Array.isArray(data.results) ? data.results : [];
      if (results.length > 0) {
        writeCachedRecord(SEARCH_CACHE_KEY, normalizedKey, results.slice(0, 20), MAX_SEARCH_CACHED);
      }
      setActiveCollection(null);
      if (searchResults === null) onPushBackEntry?.();
      setSearchResults(results);
      setActiveQuery(trimmed);
    } catch {
      if (seq !== searchSeqRef.current) return;
      const cached = readCachedRecord<Track[]>(SEARCH_CACHE_KEY)[normalizedKey];
      const localMatches = findLocalMatches();
      setActiveCollection(null);
      if (searchResults === null) onPushBackEntry?.();
      if (cached && cached.length > 0) {
        setSearchResults(cached);
        setErrorMsg('Showing cached results');
      } else if (localMatches.length > 0) {
        setSearchResults(localMatches);
        setErrorMsg('Search unavailable — showing saved matches');
      } else {
        setSearchResults([]);
        setErrorMsg('Search timed out or unavailable. Tap retry.');
      }
      setActiveQuery(trimmed);
    } finally {
      window.clearTimeout(timeoutId);
      if (searchAbortRef.current === controller) {
        searchAbortRef.current = null;
      }
      if (seq === searchSeqRef.current) {
        setIsLoading(false);
      }
    }
  };

  const clearSearch = () => {
    searchSeqRef.current += 1;
    searchAbortRef.current?.abort();
    searchAbortRef.current = null;
    setIsLoading(false);
    setQuery('');
    setSearchResults(null);
    setActiveQuery(null);
    setErrorMsg(null);
  };

  const showFallbackCatalog =
    searchResults === null &&
    activeCollection === null &&
    (!shelves || shelves.length === 0) &&
    (!isOnline || homeFailed || (shelves !== undefined && shelves.length === 0));

  const visibleShelves = useMemo(() => shelves || [], [shelves]);
  const firstCarouselIdx = useMemo(
    () => visibleShelves.findIndex((s) => s.layout === 'carousel'),
    [visibleShelves]
  );

  const handleTouchStart = (e: React.TouchEvent) => {
    if (
      !isOnline ||
      searchResults !== null ||
      activeCollection !== null ||
      window.scrollY > 2
    ) {
      pullStartYRef.current = null;
      return;
    }
    pullStartYRef.current = e.touches[0]?.clientY ?? null;
    pullingRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (pullStartYRef.current === null || window.scrollY > 2) return;
    const y = e.touches[0]?.clientY ?? pullStartYRef.current;
    const dy = y - pullStartYRef.current;
    if (dy > 14) {
      pullingRef.current = true;
      setPullDist(Math.min(72, Math.round((dy - 14) * 0.48)));
    }
  };

  const handleTouchEnd = () => {
    if (pullingRef.current && pullDist >= 48 && isOnline && !isHomeLoading) {
      haptic('medium');
      forceRefreshNextRef.current = true;
      revalidatedKeysRef.current.delete(cacheKey);
      setRefreshNonce((n) => n + 1);
    }
    pullStartYRef.current = null;
    pullingRef.current = false;
    setPullDist(0);
  };

  return (
    <section
      className="space-y-4 sm:space-y-6"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      {/* Android Material pull-to-refresh indicator */}
      {pullDist > 0 && (
        <div
          className="flex justify-center overflow-hidden transition-all duration-150"
          style={{height: `${pullDist}px`}}
          aria-hidden="true"
        >
          <span className="qt-surface flex h-9 w-9 items-center justify-center self-center rounded-full text-[var(--qt-accent)] shadow-lg">
            <RefreshCw
              className={`h-4 w-4 transition-transform ${
                pullDist >= 48 ? 'rotate-180 scale-110' : ''
              }`}
            />
          </span>
        </div>
      )}

      {/* Editorial Header + Recessed Search Capsule */}
      <div className="space-y-3 sm:space-y-4">
        {!activeCollection && searchResults === null && (
          <h1 className="font-display text-[28px] font-bold leading-none tracking-[-0.035em] text-[var(--qt-ink)] sm:text-[38px]">
            Listen
          </h1>
        )}

        <form onSubmit={handleSubmit} className="max-w-lg">
          <div className="qt-search-shell flex h-[44px] items-center gap-2.5 rounded-full pl-4 pr-2">
            {isLoading ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--qt-muted)]" />
            ) : (
              <Search className="h-[17px] w-[17px] shrink-0 text-[var(--qt-muted)]" strokeWidth={1.85} />
            )}
            <input
              type="search"
              enterKeyHint="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder="Search or paste link"
              aria-label="Search music.youtube.com or paste link"
              className="min-w-0 flex-1 bg-transparent text-[14.5px] text-[var(--qt-ink)] placeholder:text-[var(--qt-muted)]/80 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  onClick={clearSearch}
                  aria-label="Clear search"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--qt-muted)] transition-colors hover:bg-[var(--qt-ink)]/10 hover:text-[var(--qt-ink)]"
                >
                  <X className="h-4 w-4" />
                </button>
                {query.trim() && (
                  <button
                    type="submit"
                    aria-label="Run search"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--qt-ink)]/[0.08] text-[var(--qt-ink)] transition-colors hover:bg-[var(--qt-ink)]/[0.16] active:scale-95"
                  >
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
          {errorMsg && (
            <p className="mt-1.5 pl-4 text-xs text-[var(--qt-accent)]" role="alert">
              {errorMsg}
            </p>
          )}
        </form>
      </div>

      {/* Collection Detail View with living ambient blurred cover backdrop */}
      {activeCollection && searchResults === null && (
        <div className="animate-qt-fade-up space-y-6">
          <div className="relative isolate overflow-hidden rounded-[26px] border border-[var(--qt-border)] bg-[var(--qt-surface)] p-5 sm:p-7">
            {activeCollection.thumbnail && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
              >
                <img
                  src={proxyArtworkUrl(activeCollection.thumbnail)}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="animate-qt-aura h-full w-full object-cover opacity-35 blur-3xl saturate-150"
                />
                <div className="absolute inset-0 bg-gradient-to-b from-[var(--qt-surface)]/38 via-[var(--qt-surface)]/72 to-[var(--qt-surface)]" />
              </div>
            )}

            <div className="relative z-10 space-y-5">
              <button
                type="button"
                onClick={() => {
                  haptic('light');
                  setActiveCollection(null);
                  setBrowseError(null);
                }}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-[var(--qt-bg)]/50 px-3 text-[12.5px] font-medium text-[var(--qt-ink)] backdrop-blur-md transition-all hover:bg-[var(--qt-bg)]/75 active:scale-95"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back</span>
              </button>

              <div className="flex flex-col gap-5 sm:flex-row sm:items-end">
                <div className="qt-art-frame h-40 w-40 shrink-0 overflow-hidden rounded-[20px] bg-[var(--qt-surface-alt)] sm:h-48 sm:w-48">
                  {activeCollection.thumbnail ? (
                    <img
                      src={proxyArtworkUrl(activeCollection.thumbnail)}
                      alt={activeCollection.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <TrackArtwork
                      trackId={activeCollection.browseId}
                      title={activeCollection.title}
                      size="md"
                      className="rounded-none"
                    />
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-4">
                  <div className="min-w-0 space-y-1">
                    <h1 className="truncate font-display text-2xl font-bold tracking-[-0.03em] text-[var(--qt-ink)] sm:text-3xl">
                      {activeCollection.title}
                    </h1>
                    {(activeCollection.subtitle || activeCollection.tracks.length > 0) && (
                      <p className="truncate text-[13.5px] font-medium text-[var(--qt-muted)]">
                        {activeCollection.subtitle || `${activeCollection.tracks.length} tracks`}
                      </p>
                    )}
                  </div>

                  {activeCollection.tracks.length > 0 && (
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          haptic('medium');
                          onPlayAll(activeCollection.tracks, false);
                        }}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[var(--qt-ink)] px-7 text-[14px] font-semibold text-[var(--qt-bg)] shadow-lg transition-transform active:scale-95"
                      >
                        <Play className="h-4 w-4 fill-current" />
                        <span>Play</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          haptic('light');
                          onPlayAll(activeCollection.tracks, true);
                        }}
                        className="qt-chip inline-flex min-h-[44px] items-center gap-2 rounded-full px-5 text-[14px] font-medium backdrop-blur-md"
                      >
                        <Shuffle className="h-4 w-4" />
                        <span>Shuffle</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {isBrowseLoading ? (
            <div className="flex items-center justify-center py-14 text-[var(--qt-muted)]">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : browseError ? (
            <p className="py-12 text-center text-sm text-[var(--qt-muted)]">{browseError}</p>
          ) : activeCollection.tracks.length === 0 ? (
            <p className="py-12 text-center text-sm text-[var(--qt-muted)]">No tracks</p>
          ) : (
            <div className="space-y-0.5">
              {activeCollection.tracks.map((track, idx) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  isCurrent={currentTrackId === track.id}
                  isPlaying={isPlaying}
                  isLiked={likedIds.has(track.id)}
                  inQueue={queueIds.has(track.id)}
                  onPlay={onPlay}
                  onToggleLike={onToggleLike}
                  onAddToQueue={onAddToQueue}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Search Results View */}
      {searchResults !== null && (
        <div className="animate-qt-fade-up space-y-3">
          <div className="flex items-center justify-between gap-3 border-b border-[var(--qt-border)] pb-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="truncate font-display text-[19px] font-semibold tracking-[-0.025em] text-[var(--qt-ink)]">
                {activeQuery}
              </span>
              <button
                type="button"
                onClick={clearSearch}
                className="shrink-0 whitespace-nowrap text-xs font-medium text-[var(--qt-accent)] hover:underline"
              >
                Clear
              </button>
            </div>
            {searchResults.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  haptic('medium');
                  onPlayAll(searchResults, false);
                }}
                className="qt-chip inline-flex min-h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-xs font-medium"
              >
                <Play className="h-3 w-3 fill-current" />
                <span>Play</span>
              </button>
            )}
          </div>

          {searchResults.length === 0 ? (
            <p className="py-16 text-center text-sm text-[var(--qt-muted)]">
              {errorMsg ? 'Try again or play from Library / Offline' : 'No results'}
            </p>
          ) : (
            <div className="space-y-0.5">
              {searchResults.map((track, idx) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  isCurrent={currentTrackId === track.id}
                  isPlaying={isPlaying}
                  isLiked={likedIds.has(track.id)}
                  inQueue={queueIds.has(track.id)}
                  onPlay={onPlay}
                  onToggleLike={onToggleLike}
                  onAddToQueue={onAddToQueue}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Official music.youtube.com Home Feed */}
      {searchResults === null && !activeCollection && (
        <div className="space-y-5 sm:space-y-7">
          {chips.length > 0 && (
            <div
              role="tablist"
              aria-label="Moods"
              className="no-scrollbar -mx-4 flex scroll-px-4 items-center gap-2 overflow-x-auto px-4 sm:mx-0 sm:scroll-px-0 sm:px-0"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeChipParams === ''}
                onClick={() => {
                  haptic('light');
                  setActiveChipParams('');
                }}
                className={`min-h-[34px] shrink-0 whitespace-nowrap rounded-full px-4 text-[13px] font-medium transition-all ${
                  activeChipParams === '' ? 'qt-chip-active' : 'qt-chip'
                }`}
              >
                All
              </button>
              {chips.map((chip) => {
                const active = activeChipParams === chip.params;
                return (
                  <button
                    key={chip.params}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      haptic('light');
                      setActiveChipParams(active ? '' : chip.params);
                    }}
                    className={`min-h-[34px] shrink-0 whitespace-nowrap rounded-full px-4 text-[13px] font-medium transition-all ${
                      active ? 'qt-chip-active' : 'qt-chip'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          )}

          {isHomeLoading && visibleShelves.length === 0 ? (
            <ShelfSkeleton />
          ) : showFallbackCatalog ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-[18px] font-bold tracking-[-0.025em] text-[var(--qt-ink)] sm:text-[20px]">
                  Saved
                </h2>
                {catalog.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      haptic('medium');
                      onPlayAll(catalog, false);
                    }}
                    className="qt-chip inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3.5 text-xs font-medium"
                  >
                    <Play className="h-3 w-3 fill-current" />
                    <span>Play</span>
                  </button>
                )}
              </div>
              <div className="space-y-0.5">
                {catalog.map((track, idx) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    index={idx}
                    isCurrent={currentTrackId === track.id}
                    isPlaying={isPlaying}
                    isLiked={likedIds.has(track.id)}
                    inQueue={queueIds.has(track.id)}
                    onPlay={onPlay}
                    onToggleLike={onToggleLike}
                    onAddToQueue={onAddToQueue}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-7 sm:space-y-10">
              {visibleShelves.map((shelf, shelfIndex) => {
                if (shelf.layout === 'list') {
                  const shelfTracks = shelf.items
                    .filter((item) => item.kind === 'track' && item.videoId)
                    .map(homeItemToTrack);

                  if (shelfTracks.length === 0) return null;

                  return (
                    <div key={shelf.title} className="space-y-2.5 sm:space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <h2 className="truncate font-display text-[18px] font-bold tracking-[-0.025em] text-[var(--qt-ink)] sm:text-[20px]">
                          {shelf.title}
                        </h2>
                        {shelfTracks.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              haptic('medium');
                              onPlayAll(shelfTracks, false);
                            }}
                            className="qt-chip inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium"
                          >
                            <Play className="h-3 w-3 fill-current" />
                            <span>Play</span>
                          </button>
                        )}
                      </div>
                      <div className="-mx-2 space-y-0.5 sm:mx-0">
                        {shelfTracks.slice(0, 8).map((track, idx) => (
                          <TrackRow
                            key={track.id}
                            track={track}
                            index={idx}
                            isCurrent={currentTrackId === track.id}
                            isPlaying={isPlaying}
                            isLiked={likedIds.has(track.id)}
                            inQueue={queueIds.has(track.id)}
                            onPlay={onPlay}
                            onToggleLike={onToggleLike}
                            onAddToQueue={onAddToQueue}
                          />
                        ))}
                      </div>
                    </div>
                  );
                }

                const isHeroShelf = shelfIndex === firstCarouselIdx && !activeChipParams;
                const playableTracks = shelf.items
                  .filter((item) => item.kind === 'track' && item.videoId)
                  .map(homeItemToTrack);

                return (
                  <div key={shelf.title} className="space-y-3 sm:space-y-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="truncate font-display text-[18px] font-bold tracking-[-0.025em] text-[var(--qt-ink)] sm:text-[20px]">
                        {shelf.title}
                      </h2>
                      {playableTracks.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            haptic('light');
                            onPlayAll(playableTracks, true);
                          }}
                          className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 text-xs font-medium text-[var(--qt-muted)] transition-colors hover:text-[var(--qt-ink)]"
                        >
                          <Shuffle className="h-3.5 w-3.5" />
                          <span>Shuffle</span>
                        </button>
                      )}
                    </div>

                    {isHeroShelf ? (
                      <div className="no-scrollbar -mx-4 flex scroll-px-4 snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:scroll-px-0 sm:grid-cols-3 sm:gap-5 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-4">
                        {shelf.items.slice(0, 8).map((item) => (
                          <HeroCard
                            key={item.id}
                            item={item}
                            isCurrent={Boolean(item.videoId && currentTrackId === item.videoId)}
                            isPlaying={isPlaying}
                            onSelect={handleOpenItem}
                          />
                        ))}
                        <div className="w-1 shrink-0 sm:hidden" aria-hidden="true" />
                      </div>
                    ) : (
                      <div className="no-scrollbar -mx-4 flex scroll-px-4 snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:scroll-px-0 sm:grid-cols-4 sm:gap-5 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-5">
                        {shelf.items.map((item) => (
                          <ShelfCard
                            key={item.id}
                            item={item}
                            isCurrent={Boolean(item.videoId && currentTrackId === item.videoId)}
                            isPlaying={isPlaying}
                            onSelect={handleOpenItem}
                          />
                        ))}
                        <div className="w-1 shrink-0 sm:hidden" aria-hidden="true" />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
