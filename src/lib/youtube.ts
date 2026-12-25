import type {SponsorCategory, SponsorSegment, Track} from '../types';

export interface YTPlayerInstance {
  loadVideoById: (options: string | {videoId: string; startSeconds?: number}) => void;
  cueVideoById: (options: string | {videoId: string; startSeconds?: number}) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (volume: number) => void;
  getVolume: () => number;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  setPlaybackRate: (rate: number) => void;
  getPlaybackRate: () => number;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  getVideoData: () => {video_id?: string; title?: string; author?: string};
  destroy: () => void;
}

export interface YTPlayerEvent {
  target: YTPlayerInstance;
  data: number;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        config: {
          host?: string;
          videoId?: string;
          width?: string | number;
          height?: string | number;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (event: YTPlayerEvent) => void;
            onStateChange?: (event: YTPlayerEvent) => void;
            onError?: (event: YTPlayerEvent) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState?: {
        UNSTARTED: number;
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        CUED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

const YOUTUBE_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

export function isUnsupportedYouTubeUrl(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed) return false;
  let normalized = trimmed;
  if (!/^https?:\/\//i.test(normalized)) {
    normalized = `https://${normalized}`;
  }
  try {
    const url = new URL(normalized);
    const host = url.hostname.replace(/^www\./i, '').replace(/^m\./i, '').toLowerCase();
    return host === 'youtube.com' || host === 'youtu.be' || host === 'youtube-nocookie.com';
  } catch {
    return false;
  }
}

// Strictly accept music.youtube.com URLs or bare 11-character YouTube Music track IDs
export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (YOUTUBE_ID_REGEX.test(trimmed)) {
    return trimmed;
  }

  let normalized = trimmed;
  if (!/^https?:\/\//i.test(normalized)) {
    normalized = `https://${normalized}`;
  }

  try {
    const url = new URL(normalized);
    const host = url.hostname.toLowerCase();

    if (host === 'music.youtube.com') {
      const vParam = url.searchParams.get('v');
      if (vParam && YOUTUBE_ID_REGEX.test(vParam)) return vParam;

      const parts = url.pathname.split('/').filter(Boolean);
      const markerIdx = parts.findIndex((p) => ['watch', 'embed', 'v'].includes(p.toLowerCase()));
      if (markerIdx !== -1 && parts[markerIdx + 1] && YOUTUBE_ID_REGEX.test(parts[markerIdx + 1])) {
        return parts[markerIdx + 1];
      }
    }
  } catch {
    return null;
  }

  return null;
}

const ALLOWED_ARTWORK_HOSTS = new Set([
  'i.ytimg.com',
  'i1.ytimg.com',
  'i2.ytimg.com',
  'i3.ytimg.com',
  'i4.ytimg.com',
  'yt3.googleusercontent.com',
  'yt3.ggpht.com',
  'lh3.googleusercontent.com',
]);

export function proxyArtworkUrl(url?: string): string {
  if (!url) return '';
  if (url.startsWith('/') || url.startsWith('data:') || url.startsWith('blob:')) {
    return url;
  }
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol === 'https:' &&
      !parsed.username &&
      !parsed.password &&
      !parsed.port &&
      ALLOWED_ARTWORK_HOSTS.has(parsed.hostname.toLowerCase())
    ) {
      return `/api/artwork?u=${encodeURIComponent(parsed.toString())}`;
    }
  } catch {
    return '';
  }
  return '';
}

export function getThumbnailUrl(videoId: string, quality: 'hq' | 'mq' | 'max' = 'hq'): string {
  const map = {
    hq: 'hqdefault.jpg',
    mq: 'mqdefault.jpg',
    max: 'maxresdefault.jpg',
  };
  return proxyArtworkUrl(`https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/${map[quality]}`);
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

let ytApiPromise: Promise<void> | null = null;

export function loadYouTubeIframeAPI(nocookieEmbed = true): Promise<void> {
  if (window.YT?.Player) {
    return Promise.resolve();
  }
  if (ytApiPromise) {
    return ytApiPromise;
  }

  const scriptSrc = `/api/yt-iframe-api.js?nocookie=${nocookieEmbed ? '1' : '0'}`;

  ytApiPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector(`script[src^="/api/yt-iframe-api.js"]`);
    const previousReady = window.onYouTubeIframeAPIReady;

    const timeout = window.setTimeout(() => {
      ytApiPromise = null;
      reject(new Error('YouTube Embed API timed out. Check your connection.'));
    }, 15000);

    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeout);
      if (typeof previousReady === 'function') previousReady();
      resolve();
    };

    if (!existing) {
      const script = document.createElement('script');
      script.src = scriptSrc;
      script.async = true;
      script.referrerPolicy = 'no-referrer';
      script.onerror = () => {
        window.clearTimeout(timeout);
        ytApiPromise = null;
        reject(new Error('Unable to load player engine.'));
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

const TRACK_CACHE_KEY = 'qt:cache:track:v1';
const NEXT_CACHE_KEY = 'qt:cache:next:v1';
const MAX_TRACK_CACHE = 100;
const MAX_NEXT_CACHE = 25;

function readBoundedCache<T>(storageKey: string): Record<string, T> {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, T>) : {};
  } catch {
    return {};
  }
}

function writeBoundedCache<T>(
  storageKey: string,
  key: string,
  value: T,
  maxEntries: number
): void {
  try {
    const map = readBoundedCache<T>(storageKey);
    delete map[key];
    map[key] = value;
    const keys = Object.keys(map);
    while (keys.length > maxEntries) {
      const oldest = keys.shift();
      if (oldest) delete map[oldest];
    }
    window.localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export async function fetchTrackMetadata(videoId: string): Promise<Partial<Track>> {
  try {
    const res = await fetch(`/api/track/${encodeURIComponent(videoId)}`, {
      referrerPolicy: 'no-referrer',
    });
    if (!res.ok) throw new Error('Track metadata unavailable');
    const data = (await res.json()) as {track?: Partial<Track>};
    if (!data.track) throw new Error('Empty metadata');
    writeBoundedCache<Partial<Track>>(TRACK_CACHE_KEY, videoId, data.track, MAX_TRACK_CACHE);
    return data.track;
  } catch {
    const cached = readBoundedCache<Partial<Track>>(TRACK_CACHE_KEY)[videoId];
    if (cached) return cached;
    return {
      title: `Track (${videoId})`,
      artist: 'YouTube Music',
      thumbnail: getThumbnailUrl(videoId, 'hq'),
    };
  }
}

export async function fetchUpNextTracks(videoId: string): Promise<Track[]> {
  try {
    const res = await fetch(`/api/next/${encodeURIComponent(videoId)}`, {
      referrerPolicy: 'no-referrer',
    });
    if (!res.ok) throw new Error('Up next unavailable');
    const data = (await res.json()) as {tracks?: Track[]};
    const tracks = Array.isArray(data.tracks) ? data.tracks : [];
    if (tracks.length > 0) {
      writeBoundedCache<Track[]>(NEXT_CACHE_KEY, videoId, tracks.slice(0, 24), MAX_NEXT_CACHE);
      return tracks;
    }
    const cached = readBoundedCache<Track[]>(NEXT_CACHE_KEY)[videoId];
    return Array.isArray(cached) ? cached : [];
  } catch {
    const cached = readBoundedCache<Track[]>(NEXT_CACHE_KEY)[videoId];
    return Array.isArray(cached) ? cached : [];
  }
}

// Privacy-preserving SponsorBlock lookup using SHA-256 hash prefix (first 4 hex chars)
// so the exact video ID is never sent to the SponsorBlock server.
export async function fetchSponsorSegments(
  videoId: string,
  categories: SponsorCategory[]
): Promise<SponsorSegment[]> {
  if (!categories.length || !window.crypto?.subtle) return [];
  try {
    const encoded = new TextEncoder().encode(videoId);
    const digest = await window.crypto.subtle.digest('SHA-256', encoded);
    const hashHex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    const prefix = hashHex.slice(0, 4);

    const params = new URLSearchParams();
    for (const c of categories) {
      params.append('category', c);
    }
    const url = `https://sponsor.ajay.app/api/skipSegments/${prefix}?${params.toString()}`;
    const res = await fetch(url, {referrerPolicy: 'no-referrer'});
    if (!res.ok) return [];
    const list = (await res.json()) as Array<{
      videoID: string;
      segments: SponsorSegment[];
    }>;
    const match = list.find((entry) => entry.videoID === videoId);
    return match?.segments || [];
  } catch {
    return [];
  }
}

export function getPlayerErrorMessage(code: number): string {
  switch (code) {
    case 2:
      return 'Invalid YouTube track ID.';
    case 5:
      return 'This audio stream could not be played in the browser.';
    case 100:
      return 'Track not found or marked private.';
    case 101:
    case 150:
      return 'The artist disabled embedded playback for this track.';
    default:
      return 'Playback failed. Try another track or check your connection.';
  }
}
