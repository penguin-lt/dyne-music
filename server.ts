import dns from 'dns';
import express from 'express';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';

dns.setDefaultResultOrder('ipv4first');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

const YTM_ORIGIN = 'https://music.youtube.com';
const YTM_HEADERS = {
  'Content-Type': 'application/json',
  Connection: 'close',
  Origin: YTM_ORIGIN,
  Referer: `${YTM_ORIGIN}/`,
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
};
let cachedClientVersion = '1.20250101.01.00';
let cachedClientVersionAt = 0;
let inFlightClientVersion: Promise<string> | null = null;

class UpstreamError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = 'UpstreamError';
    this.status = status;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

function isAllowedArtworkUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password || parsed.port) return null;
    const host = parsed.hostname.toLowerCase();
    if (!ALLOWED_ARTWORK_HOSTS.has(host)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function toProxyArtworkUrl(raw?: string): string {
  if (!raw) return '';
  if (raw.startsWith('/api/artwork?')) return raw;
  const parsed = isAllowedArtworkUrl(raw);
  if (!parsed) return '';
  return `/api/artwork?u=${encodeURIComponent(parsed.toString())}`;
}

async function refreshClientVersion(): Promise<string> {
  if (inFlightClientVersion) return inFlightClientVersion;
  inFlightClientVersion = (async () => {
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch(`${YTM_ORIGIN}/`, {
          credentials: 'omit',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            Connection: 'close',
            'User-Agent': YTM_HEADERS['User-Agent'],
            'Accept-Language': YTM_HEADERS['Accept-Language'],
          },
        });
        if (res.ok) {
          const html = await res.text();
          const match = html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/);
          if (match?.[1]) {
            cachedClientVersion = match[1];
            cachedClientVersionAt = Date.now();
          }
        }
      } finally {
        clearTimeout(t);
      }
    } catch {
      // Keep last known / fallback clientVersion
    } finally {
      inFlightClientVersion = null;
    }
    return cachedClientVersion;
  })();
  return inFlightClientVersion;
}

async function getYtmContext(forceRefresh = false) {
  const now = Date.now();
  if (forceRefresh || now - cachedClientVersionAt > 6 * 60 * 60 * 1000) {
    await refreshClientVersion();
  }
  return {
    client: {
      clientName: 'WEB_REMIX',
      clientVersion: cachedClientVersion,
      hl: 'en',
      gl: 'US',
    },
  };
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

async function fetchYtmJson<T>(
  url: string,
  body: Record<string, unknown>,
  timeoutMs = 5000
): Promise<T> {
  const backoffs = [250];
  let refreshedVersion = false;
  let lastStatus = 502;
  let lastMessage = 'Upstream unavailable';

  for (let attempt = 0; attempt <= backoffs.length; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const payload =
        'context' in body ? {...body, context: await getYtmContext(false)} : body;
      const res = await fetch(url, {
        method: 'POST',
        credentials: 'omit',
        redirect: 'manual',
        signal: controller.signal,
        headers: YTM_HEADERS,
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        return (await res.json()) as T;
      }

      lastStatus = res.status;
      lastMessage = `music.youtube.com returned ${res.status}`;

      // Refresh public clientVersion once if music.youtube.com rejects the old version.
      if (res.status === 403 && !refreshedVersion && 'context' in body) {
        refreshedVersion = true;
        await getYtmContext(true);
        continue;
      }

      if (!isRetryableStatus(res.status) || attempt === backoffs.length) {
        throw new UpstreamError(lastMessage, lastStatus);
      }
    } catch (err) {
      if (err instanceof UpstreamError) throw err;
      lastStatus = 502;
      lastMessage = err instanceof Error ? err.message : 'Upstream network error';
      if (attempt === backoffs.length) {
        throw new UpstreamError(lastMessage, lastStatus);
      }
    } finally {
      clearTimeout(timeout);
    }

    await sleep(backoffs[attempt]);
  }

  throw new UpstreamError(lastMessage, lastStatus);
}

type CacheStatus = 'hit' | 'miss' | 'stale' | 'stale-revalidate';

interface CacheEntry<T> {
  value: T;
  freshUntil: number;
  staleUntil: number;
}

interface ResilientCacheOptions<T> {
  freshMs: number;
  staleMs: number;
  maxEntries: number;
  isCacheable?: (value: T) => boolean;
}

function createResilientCache<T>(options: ResilientCacheOptions<T>) {
  const {freshMs, staleMs, maxEntries, isCacheable} = options;
  const store = new Map<string, CacheEntry<T>>();
  const inFlight = new Map<string, Promise<T>>();

  function touchAndSet(key: string, value: T) {
    if (isCacheable && !isCacheable(value)) return;
    if (store.has(key)) store.delete(key);
    const now = Date.now();
    store.set(key, {
      value,
      freshUntil: now + freshMs,
      staleUntil: now + staleMs,
    });
    while (store.size > maxEntries) {
      const oldestKey = store.keys().next().value;
      if (oldestKey === undefined) break;
      store.delete(oldestKey);
    }
  }

  function runShared(key: string, loader: () => Promise<T>): Promise<T> {
    const existing = inFlight.get(key);
    if (existing) return existing;
    const promise = loader()
      .then((value) => {
        touchAndSet(key, value);
        return value;
      })
      .finally(() => {
        inFlight.delete(key);
      });
    inFlight.set(key, promise);
    return promise;
  }

  async function get(
    key: string,
    loader: () => Promise<T>,
    forceRefresh = false
  ): Promise<{value: T; status: CacheStatus; maxAgeSec: number}> {
    const now = Date.now();
    const entry = store.get(key);

    if (entry && now >= entry.staleUntil) {
      store.delete(key);
    }

    const active = store.get(key);

    // Fresh hit: touch LRU position and return immediately
    if (active && !forceRefresh && now < active.freshUntil) {
      store.delete(key);
      store.set(key, active);
      return {
        value: active.value,
        status: 'hit',
        maxAgeSec: Math.max(1, Math.floor((active.freshUntil - now) / 1000)),
      };
    }

    // Stale hit (not forced): serve immediately and revalidate quietly in the background
    if (active && !forceRefresh && now < active.staleUntil) {
      void runShared(key, loader).catch(() => {
        // Keep serving stale entry until upstream recovers
      });
      return {
        value: active.value,
        status: 'stale-revalidate',
        maxAgeSec: 0,
      };
    }

    // Cache miss or explicit forceRefresh
    try {
      const value = await runShared(key, loader);
      return {
        value,
        status: 'miss',
        maxAgeSec: Math.max(1, Math.floor(freshMs / 1000)),
      };
    } catch (err) {
      if (active) {
        return {
          value: active.value,
          status: 'stale',
          maxAgeSec: 0,
        };
      }
      throw err;
    }
  }

  return {get};
}
// Official YouTube Music "Songs" search filter
const YTM_SONGS_FILTER = 'EgWKAQIIAWoMEAMQBBAJEAoQBRAR';

type MusicGenre = 'Lo-Fi' | 'Ambient' | 'Jazz' | 'Classical' | 'Electronic' | 'Acoustic';

interface SearchTrackResult {
  id: string;
  title: string;
  artist: string;
  album?: string;
  duration?: string;
  durationSec?: number;
  genre: MusicGenre;
  thumbnail: string;
  source: 'search' | 'catalog';
}

const GENRE_QUERIES: Record<string, string> = {
  All: 'chill instrumental study beats jazz ambient',
  'Lo-Fi': 'lofi hip hop instrumental beats',
  Ambient: 'deep ambient peaceful instrumental music',
  Jazz: 'cool jazz piano trio instrumental',
  Classical: 'chopin debussy classical piano',
  Electronic: 'ambient electronic downtempo synthwave',
  Acoustic: 'acoustic guitar solo instrumental folk',
};

function upgradeArtworkUrl(url?: string): string {
  if (!url) return '';
  const upgraded = url.includes('googleusercontent.com')
    ? url.replace(/=w\d+-h\d+[^&]*/i, '=w544-h544-l90-rj')
    : url;
  return toProxyArtworkUrl(upgraded);
}

function parseDurationToSec(dur?: string): number | undefined {
  if (!dur) return undefined;
  const parts = dur.split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return undefined;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return undefined;
}

function inferGenre(text: string, fallback: MusicGenre = 'Ambient'): MusicGenre {
  const low = text.toLowerCase();
  if (low.includes('jazz') || low.includes('bossa') || low.includes('swing')) return 'Jazz';
  if (
    low.includes('classical') ||
    low.includes('chopin') ||
    low.includes('debussy') ||
    low.includes('symphony') ||
    low.includes('sonata') ||
    low.includes('nocturne') ||
    low.includes('piano concerto')
  ) {
    return 'Classical';
  }
  if (low.includes('lofi') || low.includes('lo-fi') || low.includes('chillhop') || low.includes('nujabes')) {
    return 'Lo-Fi';
  }
  if (
    low.includes('synth') ||
    low.includes('techno') ||
    low.includes('house') ||
    low.includes('electronic') ||
    low.includes('downtempo')
  ) {
    return 'Electronic';
  }
  if (low.includes('acoustic') || low.includes('guitar') || low.includes('folk')) return 'Acoustic';
  return fallback;
}

function parseMusicShelfResults(
  data: unknown,
  fallbackGenre: MusicGenre = 'Ambient',
  source: 'search' | 'catalog' = 'search'
): SearchTrackResult[] {
  const root = data as {
    contents?: {
      tabbedSearchResultsRenderer?: {
        tabs?: Array<{
          tabRenderer?: {
            content?: {
              sectionListRenderer?: {
                contents?: Array<{
                  musicShelfRenderer?: {
                    contents?: Array<{
                      musicResponsiveListItemRenderer?: {
                        playlistItemData?: {videoId?: string};
                        flexColumns?: Array<{
                          musicResponsiveListItemFlexColumnRenderer?: {
                            text?: {
                              runs?: Array<{
                                text?: string;
                                navigationEndpoint?: {
                                  browseEndpoint?: {
                                    browseEndpointContextSupportedConfigs?: {
                                      browseEndpointContextMusicConfig?: {pageType?: string};
                                    };
                                  };
                                };
                              }>;
                            };
                          };
                        }>;
                        thumbnail?: {
                          musicThumbnailRenderer?: {
                            thumbnail?: {
                              thumbnails?: Array<{url?: string; width?: number}>;
                            };
                          };
                        };
                      };
                    }>;
                  };
                  musicCardShelfRenderer?: {
                    title?: {runs?: Array<{text?: string}>};
                    subtitle?: {runs?: Array<{text?: string}>};
                    onTap?: {watchEndpoint?: {videoId?: string}};
                    thumbnail?: {
                      musicThumbnailRenderer?: {
                        thumbnail?: {thumbnails?: Array<{url?: string}>};
                      };
                    };
                  };
                }>;
              };
            };
          };
        }>;
      };
    };
  };

  const sections =
    root.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content
      ?.sectionListRenderer?.contents || [];

  const results: SearchTrackResult[] = [];
  const seen = new Set<string>();

  for (const sec of sections) {
    // Include top card if it's a playable song
    const card = sec.musicCardShelfRenderer;
    const cardId = card?.onTap?.watchEndpoint?.videoId;
    if (cardId && /^[a-zA-Z0-9_-]{11}$/.test(cardId) && !seen.has(cardId)) {
      const title = (card?.title?.runs || []).map((r) => r.text || '').join('').trim();
      const subtitleParts = (card?.subtitle?.runs || [])
        .map((r) => (r.text || '').trim())
        .filter((t) => t && t !== '•' && t !== 'Song' && t !== 'Video');
      const thumbs = card?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
      const bestThumb = upgradeArtworkUrl(thumbs[thumbs.length - 1]?.url);
      if (title && bestThumb) {
        seen.add(cardId);
        const artist = subtitleParts[0] || 'YouTube Music';
        results.push({
          id: cardId,
          title,
          artist,
          genre: inferGenre(`${title} ${artist}`, fallbackGenre),
          thumbnail: bestThumb,
          source,
        });
      }
    }

    const items = sec.musicShelfRenderer?.contents || [];
    for (const item of items) {
      const r = item.musicResponsiveListItemRenderer;
      const videoId = r?.playlistItemData?.videoId;
      if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId) || seen.has(videoId)) continue;

      const title = (r?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [])
        .map((run) => run.text || '')
        .join('')
        .trim();
      if (!title) continue;

      const metaRuns =
        r?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
      let artist = '';
      let album = '';
      let duration = '';

      for (const run of metaRuns) {
        const txt = (run.text || '').trim();
        if (!txt || txt === '•' || txt === '&' || txt === ',' || txt === 'Song' || txt === 'Video') {
          continue;
        }
        const pageType =
          run.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs
            ?.browseEndpointContextMusicConfig?.pageType;
        if (pageType === 'MUSIC_PAGE_TYPE_ARTIST' && !artist) {
          artist = txt;
        } else if (pageType === 'MUSIC_PAGE_TYPE_ALBUM' && !album) {
          album = txt;
        } else if (/^\d+:\d{2}(:\d{2})?$/.test(txt)) {
          duration = txt;
        } else if (!artist && !/views|plays|likes/i.test(txt)) {
          artist = txt;
        }
      }

      const thumbs = r?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
      const bestThumb = upgradeArtworkUrl(thumbs[thumbs.length - 1]?.url);

      seen.add(videoId);
      results.push({
        id: videoId,
        title,
        artist: artist || 'YouTube Music',
        album: album || undefined,
        duration: duration || undefined,
        durationSec: parseDurationToSec(duration),
        genre: inferGenre(`${title} ${artist} ${album}`, fallbackGenre),
        thumbnail: bestThumb || toProxyArtworkUrl(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`),
        source,
      });

      if (results.length >= 20) return results;
    }
  }

  return results;
}

async function fetchYouTubeMusicSearch(
  query: string,
  fallbackGenre: MusicGenre = 'Ambient',
  source: 'search' | 'catalog' = 'search'
): Promise<SearchTrackResult[]> {
  let primaryError: unknown = null;

  // 1. Primary: Songs-filtered search strictly on music.youtube.com
  try {
    const data = await fetchYtmJson<unknown>(
      `${YTM_ORIGIN}/youtubei/v1/search?prettyPrint=false`,
      {context: {}, query, params: YTM_SONGS_FILTER},
      4500
    );
    const songs = parseMusicShelfResults(data, fallbackGenre, source);
    if (songs.length > 0) return songs;
  } catch (err) {
    primaryError = err;
  }

  // 2. Fallback: unfiltered search strictly on music.youtube.com
  try {
    const data2 = await fetchYtmJson<unknown>(
      `${YTM_ORIGIN}/youtubei/v1/search?prettyPrint=false`,
      {context: {}, query},
      4500
    );
    return parseMusicShelfResults(data2, fallbackGenre, source);
  } catch (err) {
    throw primaryError || err;
  }
}

async function fetchYouTubeMusicTrack(videoId: string): Promise<SearchTrackResult | null> {
  const data = await fetchYtmJson<{
    contents?: {
      singleColumnMusicWatchNextResultsRenderer?: {
        tabbedRenderer?: {
          watchNextTabbedResultsRenderer?: {
            tabs?: Array<{
              tabRenderer?: {
                content?: {
                  musicQueueRenderer?: {
                    content?: {
                      playlistPanelRenderer?: {
                        contents?: Array<{
                          playlistPanelVideoRenderer?: {
                            videoId?: string;
                            title?: {runs?: Array<{text?: string}>};
                            shortBylineText?: {runs?: Array<{text?: string}>};
                            longBylineText?: {runs?: Array<{text?: string}>};
                            lengthText?: {runs?: Array<{text?: string}>};
                            thumbnail?: {thumbnails?: Array<{url?: string}>};
                          };
                        }>;
                      };
                    };
                  };
                };
              };
            }>;
          };
        };
      };
    };
  }>(`${YTM_ORIGIN}/youtubei/v1/next?prettyPrint=false`, {context: {}, videoId}, 8000);

  const item =
    data.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer
      ?.watchNextTabbedResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.musicQueueRenderer
      ?.content?.playlistPanelRenderer?.contents?.[0]?.playlistPanelVideoRenderer;
  if (!item?.videoId) return null;

  const title = (item.title?.runs || []).map((r) => r.text || '').join('').trim();
  const artist = (item.shortBylineText?.runs || []).map((r) => r.text || '').join('').trim();
  const albumCandidate = item.longBylineText?.runs?.[2]?.text?.trim();
  const duration = (item.lengthText?.runs || []).map((r) => r.text || '').join('').trim();
  const thumbs = item.thumbnail?.thumbnails || [];
  const bestThumb = upgradeArtworkUrl(thumbs[thumbs.length - 1]?.url);

  return {
    id: item.videoId,
    title: title || `Track (${videoId})`,
    artist: artist || 'YouTube Music',
    album: albumCandidate && albumCandidate !== duration ? albumCandidate : undefined,
    duration: duration || undefined,
    durationSec: parseDurationToSec(duration),
    genre: inferGenre(`${title} ${artist}`, 'Ambient'),
    thumbnail: bestThumb || toProxyArtworkUrl(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`),
    source: 'search',
  };
}

async function fetchYouTubeMusicNextQueue(videoId: string): Promise<SearchTrackResult[]> {
  const data = await fetchYtmJson<{
      contents?: {
        singleColumnMusicWatchNextResultsRenderer?: {
          tabbedRenderer?: {
            watchNextTabbedResultsRenderer?: {
              tabs?: Array<{
                tabRenderer?: {
                  content?: {
                    musicQueueRenderer?: {
                      content?: {
                        playlistPanelRenderer?: {
                          contents?: Array<{
                            playlistPanelVideoRenderer?: {
                              videoId?: string;
                              title?: {runs?: Array<{text?: string}>};
                              shortBylineText?: {runs?: Array<{text?: string}>};
                              longBylineText?: {runs?: Array<{text?: string}>};
                              lengthText?: {runs?: Array<{text?: string}>};
                              thumbnail?: {thumbnails?: Array<{url?: string}>};
                            };
                          }>;
                        };
                      };
                    };
                  };
                };
              }>;
            };
          };
        };
      };
    }>(
      `${YTM_ORIGIN}/youtubei/v1/next?prettyPrint=false`,
      {
        context: {},
        videoId,
        playlistId: `RDAMVM${videoId}`,
        isAudioOnly: true,
      },
      9000
    );

    const contents =
      data.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer
        ?.watchNextTabbedResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.musicQueueRenderer
        ?.content?.playlistPanelRenderer?.contents || [];

    const results: SearchTrackResult[] = [];
    const seen = new Set<string>([videoId]);

    for (const entry of contents) {
      const item = entry.playlistPanelVideoRenderer;
      const id = item?.videoId;
      if (!id || !/^[a-zA-Z0-9_-]{11}$/.test(id) || seen.has(id)) continue;

      const title = (item.title?.runs || []).map((r) => r.text || '').join('').trim();
      if (!title) continue;
      const artist = (item.shortBylineText?.runs || []).map((r) => r.text || '').join('').trim();
      const albumCandidate = item.longBylineText?.runs?.[2]?.text?.trim();
      const duration = (item.lengthText?.runs || []).map((r) => r.text || '').join('').trim();
      const thumbs = item.thumbnail?.thumbnails || [];
      const bestThumb = upgradeArtworkUrl(thumbs[thumbs.length - 1]?.url);

      seen.add(id);
      results.push({
        id,
        title,
        artist: artist || 'YouTube Music',
        album: albumCandidate && albumCandidate !== duration ? albumCandidate : undefined,
        duration: duration || undefined,
        durationSec: parseDurationToSec(duration),
        genre: inferGenre(`${title} ${artist}`, 'Ambient'),
        thumbnail: bestThumb || toProxyArtworkUrl(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`),
        source: 'catalog',
      });

      if (results.length >= 24) break;
    }

    return results;
}

interface HomeChip {
  label: string;
  params: string;
}

interface HomeItem {
  id: string;
  title: string;
  subtitle: string;
  thumbnail: string;
  kind: 'track' | 'collection';
  videoId?: string;
  browseId?: string;
  duration?: string;
  durationSec?: number;
}

interface HomeShelf {
  title: string;
  layout: 'carousel' | 'list';
  items: HomeItem[];
}

function parseHomeSections(sections: unknown[]): HomeShelf[] {
  const shelves: HomeShelf[] = [];

  for (const raw of sections) {
    const sec = raw as {
      musicCarouselShelfRenderer?: {
        header?: {
          musicCarouselShelfBasicHeaderRenderer?: {
            title?: {runs?: Array<{text?: string}>};
          };
        };
        contents?: Array<{
          musicTwoRowItemRenderer?: {
            title?: {runs?: Array<{text?: string}>};
            subtitle?: {runs?: Array<{text?: string}>};
            navigationEndpoint?: {
              watchEndpoint?: {videoId?: string};
              browseEndpoint?: {browseId?: string};
            };
            thumbnailRenderer?: {
              musicThumbnailRenderer?: {
                thumbnail?: {thumbnails?: Array<{url?: string}>};
              };
            };
          };
          musicResponsiveListItemRenderer?: {
            playlistItemData?: {videoId?: string};
            flexColumns?: Array<{
              musicResponsiveListItemFlexColumnRenderer?: {
                text?: {runs?: Array<{text?: string}>};
              };
            }>;
            thumbnail?: {
              musicThumbnailRenderer?: {
                thumbnail?: {thumbnails?: Array<{url?: string}>};
              };
            };
          };
        }>;
      };
    };

    const cr = sec.musicCarouselShelfRenderer;
    if (!cr) continue;

    const rawTitle = (cr.header?.musicCarouselShelfBasicHeaderRenderer?.title?.runs || [])
      .map((r) => r.text || '')
      .join('')
      .trim();
    if (!rawTitle) continue;
    // Keep it pure music (skip podcast shelves)
    if (/podcast/i.test(rawTitle)) continue;

    const contents = cr.contents || [];
    const items: HomeItem[] = [];
    const seen = new Set<string>();
    let hasList = false;

    for (const c of contents) {
      if (c.musicTwoRowItemRenderer) {
        const it = c.musicTwoRowItemRenderer;
        const videoId = it.navigationEndpoint?.watchEndpoint?.videoId;
        const browseId = it.navigationEndpoint?.browseEndpoint?.browseId;
        const title = (it.title?.runs || []).map((r) => r.text || '').join('').trim();
        const subtitle = (it.subtitle?.runs || [])
          .map((r) => r.text || '')
          .join('')
          .replace(/^\s*•\s*|\s*•\s*$/g, '')
          .trim();
        const thumbs = it.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        const thumb = upgradeArtworkUrl(thumbs[thumbs.length - 1]?.url);

        if (!title || (!videoId && !browseId)) continue;
        // Skip artist profile browse pages that aren't directly playable collections
        if (!videoId && browseId && browseId.startsWith('UC')) continue;

        const key = videoId || browseId || title;
        if (seen.has(key)) continue;
        seen.add(key);

        items.push({
          id: key,
          title,
          subtitle,
          thumbnail: thumb || (videoId ? toProxyArtworkUrl(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`) : ''),
          kind: videoId ? 'track' : 'collection',
          videoId: videoId || undefined,
          browseId: browseId || undefined,
        });
      } else if (c.musicResponsiveListItemRenderer) {
        hasList = true;
        const r = c.musicResponsiveListItemRenderer;
        const videoId = r.playlistItemData?.videoId;
        if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId) || seen.has(videoId)) continue;

        const title = (r.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [])
          .map((run) => run.text || '')
          .join('')
          .trim();
        const subtitle = (r.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [])
          .map((run) => run.text || '')
          .join('')
          .replace(/\s*•\s*[\d.,]+[KMB]?\s*plays?/i, '')
          .trim();
        const thumbs = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        const thumb = upgradeArtworkUrl(thumbs[thumbs.length - 1]?.url);

        if (!title) continue;
        seen.add(videoId);

        items.push({
          id: videoId,
          title,
          subtitle,
          thumbnail: thumb || toProxyArtworkUrl(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`),
          kind: 'track',
          videoId,
        });
      }
    }

    if (items.length > 0) {
      shelves.push({
        title: rawTitle,
        layout: hasList ? 'list' : 'carousel',
        items: items.slice(0, 16),
      });
    }
  }

  return shelves;
}

async function fetchYouTubeMusicHome(chipParams?: string): Promise<{
  chips: HomeChip[];
  shelves: HomeShelf[];
}> {
  const body: Record<string, unknown> = {
    context: {},
    browseId: 'FEmusic_home',
  };
  if (chipParams) {
    body.params = chipParams;
  }

  const data = await fetchYtmJson<{
    contents?: {
      singleColumnBrowseResultsRenderer?: {
        tabs?: Array<{
          tabRenderer?: {
            content?: {
              sectionListRenderer?: {
                header?: {
                  chipCloudRenderer?: {
                    chips?: Array<{
                      chipCloudChipRenderer?: {
                        text?: {runs?: Array<{text?: string}>};
                        navigationEndpoint?: {browseEndpoint?: {params?: string}};
                      };
                    }>;
                  };
                };
                contents?: unknown[];
                continuations?: Array<{nextContinuationData?: {continuation?: string}}>;
              };
            };
          };
        }>;
      };
    };
  }>(`${YTM_ORIGIN}/youtubei/v1/browse?prettyPrint=false`, body, 10000);

  const slr =
    data.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content
      ?.sectionListRenderer;

  const chips: HomeChip[] = (slr?.header?.chipCloudRenderer?.chips || [])
    .map((c) => ({
      label: (c.chipCloudChipRenderer?.text?.runs || []).map((r) => r.text || '').join('').trim(),
      params: c.chipCloudChipRenderer?.navigationEndpoint?.browseEndpoint?.params || '',
    }))
    .filter((c) => c.label && c.params && !/podcast/i.test(c.label));

  const shelves = parseHomeSections(slr?.contents || []);

  // Fetch up to 2 continuation batches so home mirrors official YT Music density
  let cont = slr?.continuations?.[0]?.nextContinuationData?.continuation;
  for (let page = 0; page < 2 && cont && shelves.length < 6; page += 1) {
    try {
      const dc = await fetchYtmJson<{
        continuationContents?: {
          sectionListContinuation?: {
            contents?: unknown[];
            continuations?: Array<{nextContinuationData?: {continuation?: string}}>;
          };
        };
      }>(
        `${YTM_ORIGIN}/youtubei/v1/browse?ctoken=${encodeURIComponent(cont)}&continuation=${encodeURIComponent(cont)}&prettyPrint=false`,
        {context: {}},
        7000
      );
      const more = parseHomeSections(dc.continuationContents?.sectionListContinuation?.contents || []);
      const existingTitles = new Set(shelves.map((s) => s.title));
      for (const s of more) {
        if (!existingTitles.has(s.title)) shelves.push(s);
      }
      cont =
        dc.continuationContents?.sectionListContinuation?.continuations?.[0]?.nextContinuationData
          ?.continuation;
    } catch {
      break;
    }
  }

  // When anonymous FEmusic_home returns fewer than 4 shelves on the default tab,
  // supplement from official FEmusic_explore (music-only: skip videos & genres grid).
  if (!chipParams && shelves.length < 4) {
    try {
      const expData = await fetchYtmJson<{
        contents?: {
          singleColumnBrowseResultsRenderer?: {
            tabs?: Array<{
              tabRenderer?: {
                content?: {
                  sectionListRenderer?: {contents?: unknown[]};
                };
              };
            }>;
          };
        };
      }>(
        `${YTM_ORIGIN}/youtubei/v1/browse?prettyPrint=false`,
        {context: {}, browseId: 'FEmusic_explore'},
        8000
      );
      const expContents =
        expData.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content
          ?.sectionListRenderer?.contents || [];
      const expShelves = parseHomeSections(expContents).filter(
        (s) => !/music video|mood|genre|episode|podcast/i.test(s.title)
      );
      const existingTitles = new Set(shelves.map((s) => s.title.toLowerCase()));
      for (const s of expShelves) {
        if (!existingTitles.has(s.title.toLowerCase())) {
          shelves.push(s);
          existingTitles.add(s.title.toLowerCase());
        }
      }
    } catch {
      // Keep FEmusic_home shelves if explore request fails
    }
  }

  return {chips, shelves};
}

async function fetchYouTubeMusicBrowseCollection(browseId: string): Promise<{
  title: string;
  subtitle: string;
  thumbnail: string;
  tracks: SearchTrackResult[];
} | null> {
  const data = await fetchYtmJson<{
      header?: {
        musicDetailHeaderRenderer?: {
          title?: {runs?: Array<{text?: string}>};
          subtitle?: {runs?: Array<{text?: string}>};
          thumbnail?: {
            croppedSquareThumbnailRenderer?: {
              thumbnail?: {thumbnails?: Array<{url?: string}>};
            };
          };
        };
      };
      contents?: {
        twoColumnBrowseResultsRenderer?: {
          tabs?: Array<{
            tabRenderer?: {
              content?: {
                sectionListRenderer?: {
                  contents?: Array<{
                    musicResponsiveHeaderRenderer?: {
                      title?: {runs?: Array<{text?: string}>};
                      subtitle?: {runs?: Array<{text?: string}>};
                      thumbnail?: {
                        musicThumbnailRenderer?: {
                          thumbnail?: {thumbnails?: Array<{url?: string}>};
                        };
                      };
                    };
                  }>;
                };
              };
            };
          }>;
          secondaryContents?: {
            sectionListRenderer?: {
              contents?: Array<{
                musicPlaylistShelfRenderer?: {contents?: unknown[]};
                musicShelfRenderer?: {contents?: unknown[]};
              }>;
            };
          };
        };
        singleColumnBrowseResultsRenderer?: {
          tabs?: Array<{
            tabRenderer?: {
              content?: {
                sectionListRenderer?: {
                  contents?: Array<{
                    musicPlaylistShelfRenderer?: {contents?: unknown[]};
                    musicShelfRenderer?: {contents?: unknown[]};
                  }>;
                };
              };
            };
          }>;
        };
      };
    }>(
      `${YTM_ORIGIN}/youtubei/v1/browse?prettyPrint=false`,
      {context: {}, browseId},
      9000
    );

    const twoColHeader =
      data.contents?.twoColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content
        ?.sectionListRenderer?.contents?.[0]?.musicResponsiveHeaderRenderer;
    const detailHeader = data.header?.musicDetailHeaderRenderer;

    const title = (twoColHeader?.title?.runs || detailHeader?.title?.runs || [])
      .map((r) => r.text || '')
      .join('')
      .trim();
    const subtitle = (twoColHeader?.subtitle?.runs || detailHeader?.subtitle?.runs || [])
      .map((r) => r.text || '')
      .join('')
      .trim();
    const hThumbs =
      twoColHeader?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
      detailHeader?.thumbnail?.croppedSquareThumbnailRenderer?.thumbnail?.thumbnails ||
      [];
    const colThumb = upgradeArtworkUrl(hThumbs[hThumbs.length - 1]?.url);

    const shelfItems =
      data.contents?.twoColumnBrowseResultsRenderer?.secondaryContents?.sectionListRenderer
        ?.contents?.[0]?.musicPlaylistShelfRenderer?.contents ||
      data.contents?.twoColumnBrowseResultsRenderer?.secondaryContents?.sectionListRenderer
        ?.contents?.[0]?.musicShelfRenderer?.contents ||
      data.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content
        ?.sectionListRenderer?.contents?.[0]?.musicPlaylistShelfRenderer?.contents ||
      data.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content
        ?.sectionListRenderer?.contents?.[0]?.musicShelfRenderer?.contents ||
      [];

    const tracks: SearchTrackResult[] = [];
    const seen = new Set<string>();

    for (const raw of shelfItems) {
      const r = (
        raw as {
          musicResponsiveListItemRenderer?: {
            playlistItemData?: {videoId?: string};
            flexColumns?: Array<{
              musicResponsiveListItemFlexColumnRenderer?: {
                text?: {runs?: Array<{text?: string}>};
              };
            }>;
            fixedColumns?: Array<{
              musicResponsiveListItemFixedColumnRenderer?: {
                text?: {runs?: Array<{text?: string}>};
              };
            }>;
            thumbnail?: {
              musicThumbnailRenderer?: {
                thumbnail?: {thumbnails?: Array<{url?: string}>};
              };
            };
          };
        }
      ).musicResponsiveListItemRenderer;
      const videoId = r?.playlistItemData?.videoId;
      if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId) || seen.has(videoId)) continue;

      const tTitle = (r?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [])
        .map((run) => run.text || '')
        .join('')
        .trim();
      if (!tTitle) continue;

      const tArtist = (r?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [])
        .map((run) => run.text || '')
        .join('')
        .split('•')[0]
        .trim();
      const dur = (r?.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text?.runs || [])
        .map((run) => run.text || '')
        .join('')
        .trim();
      const thumbs = r?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
      const bestThumb = upgradeArtworkUrl(thumbs[thumbs.length - 1]?.url);

      seen.add(videoId);
      tracks.push({
        id: videoId,
        title: tTitle,
        artist: tArtist || 'YouTube Music',
        album: title || undefined,
        duration: dur || undefined,
        durationSec: parseDurationToSec(dur),
        genre: inferGenre(`${tTitle} ${tArtist} ${title}`, 'Ambient'),
        thumbnail: bestThumb || colThumb || toProxyArtworkUrl(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`),
        source: 'catalog',
      });

      if (tracks.length >= 60) break;
    }

    return {
      title: title || 'Playlist',
      subtitle,
      thumbnail: colThumb || tracks[0]?.thumbnail || '',
      tracks,
    };
}

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const homeCache = createResilientCache<{chips: HomeChip[]; shelves: HomeShelf[]}>({
  freshMs: 10 * MINUTE,
  staleMs: DAY,
  maxEntries: 24,
  isCacheable: (v) => v.shelves.length > 0,
});

const browseCache = createResilientCache<{
  title: string;
  subtitle: string;
  thumbnail: string;
  tracks: SearchTrackResult[];
}>({
  freshMs: 30 * MINUTE,
  staleMs: 7 * DAY,
  maxEntries: 80,
  isCacheable: (v) => v.tracks.length > 0,
});

const searchCache = createResilientCache<SearchTrackResult[]>({
  freshMs: 15 * MINUTE,
  staleMs: DAY,
  maxEntries: 120,
  isCacheable: (v) => v.length > 0,
});

const discoverCache = createResilientCache<SearchTrackResult[]>({
  freshMs: 30 * MINUTE,
  staleMs: 7 * DAY,
  maxEntries: 16,
  isCacheable: (v) => v.length > 0,
});

const trackCache = createResilientCache<SearchTrackResult>({
  freshMs: HOUR,
  staleMs: 7 * DAY,
  maxEntries: 200,
});

const nextQueueCache = createResilientCache<SearchTrackResult[]>({
  freshMs: 30 * MINUTE,
  staleMs: 7 * DAY,
  maxEntries: 120,
  isCacheable: (v) => v.length > 0,
});

const artworkCache = createResilientCache<{contentType: string; data: Buffer}>({
  freshMs: 6 * HOUR,
  staleMs: 7 * DAY,
  maxEntries: 180,
  isCacheable: (v) => v.data.length > 0,
});

const ytScriptCache = createResilientCache<string>({
  freshMs: 12 * HOUR,
  staleMs: 7 * DAY,
  maxEntries: 8,
  isCacheable: (v) => v.length > 100,
});

const MAX_ARTWORK_BYTES = 3 * 1024 * 1024;

async function fetchArtworkBuffer(targetUrl: URL): Promise<{contentType: string; data: Buffer}> {
  let currentUrl: URL = targetUrl;
  for (let hop = 0; hop < 3; hop += 1) {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(currentUrl.toString(), {
        method: 'GET',
        credentials: 'omit',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': YTM_HEADERS['User-Agent'],
          Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) throw new UpstreamError('Invalid redirect', 502);
        const nextUrl = isAllowedArtworkUrl(new URL(loc, currentUrl).toString());
        if (!nextUrl) throw new UpstreamError('Disallowed artwork redirect host', 403);
        currentUrl = nextUrl;
        continue;
      }

      if (!res.ok) {
        throw new UpstreamError(`Artwork upstream returned ${res.status}`, res.status);
      }

      const contentType = (res.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
      if (!contentType.startsWith('image/')) {
        throw new UpstreamError('Invalid artwork content type', 502);
      }

      const arrayBuf = await res.arrayBuffer();
      if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > MAX_ARTWORK_BYTES) {
        throw new UpstreamError('Artwork size out of bounds', 502);
      }

      return {
        contentType,
        data: Buffer.from(arrayBuf),
      };
    } finally {
      clearTimeout(t);
    }
  }
  throw new UpstreamError('Too many redirects', 502);
}

async function fetchPublicScriptText(url: string): Promise<string> {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'omit',
      redirect: 'manual',
      signal: controller.signal,
      headers: {
        'User-Agent': YTM_HEADERS['User-Agent'],
        Accept: 'application/javascript,text/javascript,*/*;q=0.8',
      },
    });
    if (!res.ok) throw new UpstreamError(`Script upstream returned ${res.status}`, res.status);
    return await res.text();
  } finally {
    clearTimeout(t);
  }
}

function setCacheHeaders(res: express.Response, status: CacheStatus, maxAgeSec: number) {
  res.setHeader('X-Dyne-Cache', status);
  if ((status === 'hit' || status === 'miss') && maxAgeSec > 0) {
    res.setHeader('Cache-Control', `public, max-age=${maxAgeSec}`);
  } else {
    res.setHeader('Cache-Control', 'no-store');
  }
}

async function createServer() {
  const app = express();
  app.disable('x-powered-by');

  // Strict privacy & anti-tracking HTTP response headers on all origin traffic
  app.use((req, res, next) => {
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Permissions-Policy',
      'browsing-topics=(), interest-cohort=(), attribution-reporting=(), run-ad-auction=(), join-ad-interest-group=(), idle-detection=(), camera=(), microphone=(), geolocation=()'
    );
    if (!req.path.startsWith('/api/')) {
      res.setHeader(
        'Content-Security-Policy',
        [
          "default-src 'self'",
          "script-src 'self' 'unsafe-inline'",
          "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
          "font-src 'self' data: https://fonts.gstatic.com",
          "img-src 'self' data: blob:",
          "media-src 'self' blob: data:",
          "connect-src 'self' https://sponsor.ajay.app",
          'frame-src https://www.youtube-nocookie.com https://www.youtube.com',
          "worker-src 'self'",
          "manifest-src 'self'",
          "object-src 'none'",
          "base-uri 'self'",
        ].join('; ')
      );
    }
    next();
  });

  // Same-origin SSRF-allowlisted artwork proxy (zero cookies, zero client IP leak to ytimg/googleusercontent)
  app.get('/api/artwork', async (req, res) => {
    const raw = typeof req.query.u === 'string' ? req.query.u.trim() : '';
    const parsed = isAllowedArtworkUrl(raw);
    if (!parsed) {
      res.status(400).json({error: 'Invalid artwork URL'});
      return;
    }
    const cacheKey = parsed.toString();
    try {
      const {value: img, status, maxAgeSec} = await artworkCache.get(cacheKey, () =>
        fetchArtworkBuffer(parsed)
      );
      res.setHeader('Content-Type', img.contentType);
      res.setHeader('X-Dyne-Cache', status);
      res.setHeader(
        'Cache-Control',
        status === 'hit' || status === 'miss'
          ? `public, max-age=${Math.max(3600, maxAgeSec)}`
          : 'no-store'
      );
      res.send(img.data);
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      res.status(502).end();
    }
  });

  // Same-origin proxy for YouTube IFrame Player API loader + widget script
  // (prevents direct browser GETs / cookies to www.youtube.com on player init)
  app.get('/api/yt-iframe-api.js', async (req, res) => {
    const useNocookie = req.query.nocookie !== '0';
    const cacheKey = `iframe_api:${useNocookie ? 'nocookie' : 'std'}`;
    try {
      const {value: script, status, maxAgeSec} = await ytScriptCache.get(cacheKey, async () => {
        const raw = await fetchPublicScriptText('https://www.youtube.com/iframe_api');
        let rewritten = raw
          .replace(
            /https:\\?\/\\?\/www\.youtube\.com\\?\/s\\?\/player\\?\/([a-zA-Z0-9_-]+)\\?\/www-widgetapi\.vflset\\?\/www-widgetapi\.js/g,
            '/api/yt-widget-api.js?v=$1'
          )
          .replace(
            /https:\/\/www\.youtube\.com\/s\/player\/([a-zA-Z0-9_-]+)\/www-widgetapi\.vflset\/www-widgetapi\.js/g,
            '/api/yt-widget-api.js?v=$1'
          );
        if (useNocookie) {
          rewritten = rewritten.replace(
            /"host":"https:\/\/www\.youtube\.com"/g,
            '"host":"https://www.youtube-nocookie.com"'
          );
        }
        return rewritten;
      });
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      setCacheHeaders(res, status, maxAgeSec);
      res.send(script);
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      res.status(502).type('application/javascript').send('// unavailable');
    }
  });

  app.get('/api/yt-widget-api.js', async (req, res) => {
    const ver = typeof req.query.v === 'string' ? req.query.v.trim() : '';
    if (!/^[a-zA-Z0-9_-]{4,24}$/.test(ver)) {
      res.status(400).type('application/javascript').send('// invalid version');
      return;
    }
    const cacheKey = `widget:${ver}`;
    try {
      const {value: script, status, maxAgeSec} = await ytScriptCache.get(cacheKey, () =>
        fetchPublicScriptText(
          `https://www.youtube.com/s/player/${encodeURIComponent(ver)}/www-widgetapi.vflset/www-widgetapi.js`
        )
      );
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      setCacheHeaders(res, status, maxAgeSec);
      res.send(script);
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      res.status(502).type('application/javascript').send('// unavailable');
    }
  });

  // Official music.youtube.com Home feed (FEmusic_home) + mood chips
  app.get('/api/home', async (req, res) => {
    const chipParams = typeof req.query.params === 'string' ? req.query.params.trim() : undefined;
    const forceRefresh = req.query.refresh === '1';
    const key = chipParams || '__default__';
    try {
      const {value: home, status, maxAgeSec} = await homeCache.get(
        key,
        () => fetchYouTubeMusicHome(chipParams),
        forceRefresh
      );
      setCacheHeaders(res, status, home.shelves.length > 0 ? maxAgeSec : 0);
      res.json({
        source: 'music.youtube.com',
        stale: status === 'stale' || status === 'stale-revalidate',
        ...home,
      });
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      res.status(502).json({error: 'music.youtube.com home unavailable', chips: [], shelves: []});
    }
  });

  // Browse official YouTube Music playlist / album / mix
  app.get('/api/browse', async (req, res) => {
    const browseId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    if (!browseId || browseId.length > 140 || !/^[a-zA-Z0-9_-]+$/.test(browseId)) {
      res.status(400).json({error: 'Invalid browse ID'});
      return;
    }
    try {
      const {value: collection, status, maxAgeSec} = await browseCache.get(browseId, async () => {
        const result = await fetchYouTubeMusicBrowseCollection(browseId);
        if (!result) throw new UpstreamError('Collection not found', 404);
        return result;
      });
      setCacheHeaders(res, status, maxAgeSec);
      res.json({
        source: 'music.youtube.com',
        stale: status === 'stale' || status === 'stale-revalidate',
        ...collection,
      });
    } catch (err) {
      res.setHeader('Cache-Control', 'no-store');
      if (err instanceof UpstreamError && err.status === 404) {
        res.status(404).json({error: 'Collection not found'});
        return;
      }
      res.status(502).json({error: 'music.youtube.com browse unavailable'});
    }
  });

  // Strictly fetch search results from music.youtube.com only (zero cookies, zero tracking)
  app.get('/api/search', async (req, res) => {
    const raw = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!raw || raw.length > 160) {
      res.status(400).json({error: 'Invalid search query', results: []});
      return;
    }
    const key = raw.toLowerCase().replace(/\s+/g, ' ');
    try {
      const {value: results, status, maxAgeSec} = await searchCache.get(key, () =>
        fetchYouTubeMusicSearch(raw, 'Ambient', 'search')
      );
      setCacheHeaders(res, status, results.length > 0 ? maxAgeSec : 0);
      res.json({
        source: 'music.youtube.com',
        stale: status === 'stale' || status === 'stale-revalidate',
        results,
      });
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      res.status(502).json({error: 'music.youtube.com search unavailable', results: []});
    }
  });

  // Strictly fetch curated genre tracks from music.youtube.com only
  app.get('/api/discover', async (req, res) => {
    const genreParam = typeof req.query.genre === 'string' ? req.query.genre.trim() : 'All';
    const key = genreParam in GENRE_QUERIES ? genreParam : 'All';
    const query = GENRE_QUERIES[key];
    const fallbackGenre: MusicGenre =
      key !== 'All' ? (key as MusicGenre) : 'Lo-Fi';
    try {
      const {value: results, status, maxAgeSec} = await discoverCache.get(key, () =>
        fetchYouTubeMusicSearch(query, fallbackGenre, 'catalog')
      );
      setCacheHeaders(res, status, results.length > 0 ? maxAgeSec : 0);
      res.json({
        source: 'music.youtube.com',
        stale: status === 'stale' || status === 'stale-revalidate',
        results,
      });
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      res.status(502).json({error: 'music.youtube.com catalog unavailable', results: []});
    }
  });

  // Strictly fetch single track metadata from music.youtube.com only
  app.get('/api/track/:id', async (req, res) => {
    const id = req.params.id;
    if (!/^[a-zA-Z0-9_-]{11}$/.test(id)) {
      res.status(400).json({error: 'Invalid track ID'});
      return;
    }
    try {
      const {value: track, status, maxAgeSec} = await trackCache.get(id, async () => {
        const result = await fetchYouTubeMusicTrack(id);
        if (!result) throw new UpstreamError('Track not found', 404);
        return result;
      });
      setCacheHeaders(res, status, maxAgeSec);
      res.json({
        source: 'music.youtube.com',
        stale: status === 'stale' || status === 'stale-revalidate',
        track,
      });
    } catch (err) {
      res.setHeader('Cache-Control', 'no-store');
      if (err instanceof UpstreamError && err.status === 404) {
        res.status(404).json({error: 'Track not found on music.youtube.com'});
        return;
      }
      res.status(502).json({error: 'music.youtube.com metadata unavailable'});
    }
  });

  // Strictly fetch Up Next related tracks from music.youtube.com only
  app.get('/api/next/:id', async (req, res) => {
    const id = req.params.id;
    if (!/^[a-zA-Z0-9_-]{11}$/.test(id)) {
      res.status(400).json({error: 'Invalid track ID', tracks: []});
      return;
    }
    try {
      const {value: tracks, status, maxAgeSec} = await nextQueueCache.get(id, () =>
        fetchYouTubeMusicNextQueue(id)
      );
      setCacheHeaders(res, status, tracks.length > 0 ? maxAgeSec : 0);
      res.json({
        source: 'music.youtube.com',
        stale: status === 'stale' || status === 'stale-revalidate',
        tracks,
      });
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      res.status(502).json({error: 'music.youtube.com up next unavailable', tracks: []});
    }
  });

  if (!isProd) {
    process.env.DISABLE_HMR = 'true';
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });

    // Serve a clean no-WebSocket /@vite/client stub so dev mode never attempts
    // unreachable HMR WebSocket connections behind the Cloud Run proxy while
    // keeping CSS injection and Vite module transforms intact.
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const {search, hash} = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Dyne Music server running on http://localhost:${PORT}`);
  });
}

void createServer();
