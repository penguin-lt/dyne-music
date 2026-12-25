export type ActiveView = 'explore' | 'playing' | 'library' | 'themes' | 'privacy';

export type MusicGenre =
  | 'All'
  | 'Lo-Fi'
  | 'Ambient'
  | 'Jazz'
  | 'Classical'
  | 'Electronic'
  | 'Acoustic';

export type RepeatMode = 'off' | 'all' | 'one';

export interface Track {
  id: string;
  title: string;
  artist: string;
  album?: string;
  duration?: string;
  durationSec?: number;
  genre: Exclude<MusicGenre, 'All'>;
  thumbnail?: string;
  addedAt?: number;
  source?: 'catalog' | 'url' | 'search' | 'local';
  fileSize?: number;
  mimeType?: string;
}

export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: number;
}

export interface HistoryEntry {
  track: Track;
  playedAt: number;
  progressSec: number;
  durationSec: number;
}

export interface ThemeTokens {
  id: string;
  name: string;
  mode: 'light' | 'dark';
  bg: string;
  surface: string;
  surfaceAlt: string;
  ink: string;
  muted: string;
  accent: string;
  accentInk: string;
  custom?: boolean;
}

export type SponsorCategory =
  | 'music_offtopic'
  | 'sponsor'
  | 'selfpromo'
  | 'interaction'
  | 'intro'
  | 'outro';

export interface SponsorSegment {
  segment: [number, number];
  UUID: string;
  category: SponsorCategory;
  actionType: string;
}

export interface PrivacySettings {
  nocookieEmbed: boolean;
  stripReferrer: boolean;
  pauseHistory: boolean;
  sponsorBlockEnabled: boolean;
  sponsorCategories: SponsorCategory[];
  gestureControlsEnabled: boolean;
  autoPlayNext: boolean;
  resumePosition: boolean;
}

export interface HomeChip {
  label: string;
  params: string;
}

export interface HomeItem {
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

export interface HomeShelf {
  title: string;
  layout: 'carousel' | 'list';
  items: HomeItem[];
}

export interface HomeFeed {
  chips: HomeChip[];
  shelves: HomeShelf[];
}

