import type {Track} from '../types';
import {getThumbnailUrl, proxyArtworkUrl} from './youtube';

/**
 * Generates a 1.5s 8kHz mono PCM WAV containing an inaudible 16 Hz infrasound
 * carrier (-66 dBFS after 0.05 volume scaling). Unlike all-zero silence, a
 * non-zero waveform keeps Chromium's AudioPowerMonitor in an audible media
 * state so Android Chrome maintains the MediaPlayback Foreground Service and
 * lock-screen MediaSession controls when backgrounded.
 */
let keepAliveWavUrl: string | null = null;
let keepAliveAudio: HTMLAudioElement | null = null;

function getKeepAliveWavUrl(): string {
  if (keepAliveWavUrl) return keepAliveWavUrl;
  const sampleRate = 8000;
  const numSamples = 12000; // 1.5s (exact integer 24 cycles of 16 Hz)
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  // 16 Hz infrasound sine wave at low amplitude (completely inaudible at 0.05 volume)
  const freq = 16;
  const amp = 320;
  for (let i = 0; i < numSamples; i++) {
    const sample = Math.round(amp * Math.sin((2 * Math.PI * freq * i) / sampleRate));
    view.setInt16(44 + i * 2, sample, true);
  }

  const blob = new Blob([buffer], {type: 'audio/wav'});
  keepAliveWavUrl = URL.createObjectURL(blob);
  return keepAliveWavUrl;
}

function ensureKeepAliveElement(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!keepAliveAudio) {
    const audio = new Audio(getKeepAliveWavUrl());
    audio.loop = true;
    audio.preload = 'auto';
    audio.setAttribute('playsinline', '');
    audio.setAttribute('aria-hidden', 'true');
    audio.volume = 0.05;
    keepAliveAudio = audio;
  }
  return keepAliveAudio;
}

export function startBackgroundKeepAlive(): void {
  const audio = ensureKeepAliveElement();
  if (!audio) return;
  if (audio.paused) {
    const promise = audio.play();
    if (promise && typeof promise.catch === 'function') {
      promise.catch(() => {
        // Autoplay blocked outside user gesture
      });
    }
  }
}

export function stopBackgroundKeepAlive(): void {
  if (keepAliveAudio && !keepAliveAudio.paused) {
    keepAliveAudio.pause();
  }
}

export function syncMediaMetadata(track: Track): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  try {
    const isLocal = track.source === 'local' || track.id.startsWith('local-');
    const artwork = isLocal
      ? [
          {src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png'},
          {src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png'},
        ]
      : [
          {
            src: proxyArtworkUrl(track.thumbnail) || getThumbnailUrl(track.id, 'hq'),
            sizes: '544x544',
            type: 'image/jpeg',
          },
          {src: getThumbnailUrl(track.id, 'hq'), sizes: '480x360', type: 'image/jpeg'},
        ];
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: track.album || (isLocal ? 'Offline Library' : 'Dyne Music'),
      artwork,
    });
  } catch {
    // Ignore unsupported MediaMetadata shapes
  }
}

export function syncMediaPlaybackState(isPlaying: boolean): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
  } catch {
    // ignore
  }
}

export function syncMediaPosition(
  positionSec: number,
  durationSec: number,
  playbackRate: number
): void {
  if (
    typeof navigator === 'undefined' ||
    !('mediaSession' in navigator) ||
    typeof navigator.mediaSession.setPositionState !== 'function'
  ) {
    return;
  }
  if (!Number.isFinite(durationSec) || durationSec <= 0) return;
  try {
    navigator.mediaSession.setPositionState({
      duration: durationSec,
      playbackRate: Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1,
      position: Math.max(0, Math.min(durationSec, Number.isFinite(positionSec) ? positionSec : 0)),
    });
  } catch {
    // Ignore out-of-range position updates during track switches
  }
}

export function clearMediaSession(): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.metadata = null;
    navigator.mediaSession.playbackState = 'none';
  } catch {
    // ignore
  }
}
