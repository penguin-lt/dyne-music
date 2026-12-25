import type {Track} from '../types';
import {formatTime} from './youtube';

const DB_NAME = 'dyne-music-offline';
const DB_VERSION = 1;
const STORE_NAME = 'tracks';

interface StoredLocalTrack {
  id: string;
  title: string;
  artist: string;
  album?: string;
  duration?: string;
  durationSec?: number;
  genre: Track['genre'];
  mimeType: string;
  fileSize: number;
  addedAt: number;
  blob: Blob;
}

const AUDIO_EXTENSIONS = /\.(mp3|m4a|aac|wav|flac|ogg|opus|webm)$/i;

export function isLocalTrack(track: Pick<Track, 'id' | 'source'> | null | undefined): boolean {
  if (!track) return false;
  return track.source === 'local' || track.id.startsWith('local-');
}

export function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Offline storage is unavailable in this browser.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, {keyPath: 'id'});
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Unable to open offline storage.'));
  });
}

function parseFilenameMeta(filename: string): {title: string; artist: string} {
  const base = filename.replace(AUDIO_EXTENSIONS, '').replace(/_/g, ' ').trim();
  const dashParts = base.split(/\s+-\s+/);
  if (dashParts.length >= 2) {
    return {
      artist: dashParts[0].trim() || 'Local file',
      title: dashParts.slice(1).join(' - ').trim() || base,
    };
  }
  return {
    title: base || 'Untitled track',
    artist: 'Offline file',
  };
}

function probeAudioDuration(file: File): Promise<number | undefined> {
  return new Promise((resolve) => {
    if (typeof Audio === 'undefined' || typeof URL === 'undefined') {
      resolve(undefined);
      return;
    }
    const url = URL.createObjectURL(file);
    const probe = new Audio();
    probe.preload = 'metadata';

    let settled = false;
    const finish = (dur?: number) => {
      if (settled) return;
      settled = true;
      probe.src = '';
      URL.revokeObjectURL(url);
      resolve(dur && Number.isFinite(dur) && dur > 0 ? dur : undefined);
    };

    const timer = window.setTimeout(() => finish(undefined), 3000);
    probe.onloadedmetadata = () => {
      window.clearTimeout(timer);
      finish(probe.duration);
    };
    probe.onerror = () => {
      window.clearTimeout(timer);
      finish(undefined);
    };
    probe.src = url;
  });
}

function recordToTrack(rec: StoredLocalTrack): Track {
  return {
    id: rec.id,
    title: rec.title,
    artist: rec.artist,
    album: rec.album,
    duration: rec.duration,
    durationSec: rec.durationSec,
    genre: rec.genre,
    addedAt: rec.addedAt,
    fileSize: rec.fileSize,
    mimeType: rec.mimeType,
    source: 'local',
  };
}

function makeLocalId(): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `local-${Date.now().toString(36)}-${rand}`;
}

export async function listLocalTracks(): Promise<Track[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const rows = (req.result as StoredLocalTrack[]) || [];
      rows.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
      resolve(rows.map(recordToTrack));
      db.close();
    };
    req.onerror = () => {
      reject(req.error || new Error('Failed to load offline tracks.'));
      db.close();
    };
  });
}

export async function saveLocalAudioFiles(files: File[]): Promise<Track[]> {
  const validFiles = files.filter(
    (f) => f.type.startsWith('audio/') || AUDIO_EXTENSIONS.test(f.name)
  );
  if (validFiles.length === 0) return [];

  const records: StoredLocalTrack[] = [];
  for (const file of validFiles) {
    const {title, artist} = parseFilenameMeta(file.name);
    const durationSec = await probeAudioDuration(file);
    records.push({
      id: makeLocalId(),
      title,
      artist,
      duration: durationSec ? formatTime(durationSec) : undefined,
      durationSec: durationSec ? Math.round(durationSec) : undefined,
      genre: 'Ambient',
      mimeType: file.type || 'audio/mpeg',
      fileSize: file.size,
      addedAt: Date.now(),
      blob: file,
    });
  }

  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const rec of records) {
      store.put(rec);
    }
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Unable to save audio files offline. Storage may be full.'));
    };
  });

  return records.map(recordToTrack);
}

export async function getLocalAudioBlobUrl(id: string): Promise<string | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(id);
    req.onsuccess = () => {
      const rec = req.result as StoredLocalTrack | undefined;
      db.close();
      if (!rec?.blob) {
        resolve(null);
        return;
      }
      resolve(URL.createObjectURL(rec.blob));
    };
    req.onerror = () => {
      db.close();
      reject(req.error || new Error('Unable to read offline track.'));
    };
  });
}

export async function deleteLocalTrack(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to remove offline track.'));
    };
  });
}

export async function clearAllLocalTracks(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to clear offline storage.'));
    };
  });
}
