import type {ThemeTokens} from '../types';

export const PRESET_THEMES: ThemeTokens[] = [
  {
    id: 'obsidian',
    name: 'Obsidian',
    mode: 'dark',
    bg: '#09090B',
    surface: '#131316',
    surfaceAlt: '#1C1C21',
    ink: '#F5F4F0',
    muted: '#93928F',
    accent: '#EF5A43',
    accentInk: '#FFFFFF',
  },
  {
    id: 'slate',
    name: 'Slate',
    mode: 'dark',
    bg: '#0A0F14',
    surface: '#121921',
    surfaceAlt: '#1B2531',
    ink: '#EEF2F6',
    muted: '#8A9AAC',
    accent: '#64A8E6',
    accentInk: '#091016',
  },
  {
    id: 'paper',
    name: 'Paper',
    mode: 'light',
    bg: '#F7F6F2',
    surface: '#FFFFFF',
    surfaceAlt: '#EDEAE3',
    ink: '#151513',
    muted: '#61605A',
    accent: '#C9412E',
    accentInk: '#FFFFFF',
  },
  {
    id: 'sage',
    name: 'Sage',
    mode: 'light',
    bg: '#F1F4F0',
    surface: '#FAFCF9',
    surfaceAlt: '#E2E9E0',
    ink: '#18211B',
    muted: '#4E5F54',
    accent: '#2D6248',
    accentInk: '#FFFFFF',
  },
  {
    id: 'sepia',
    name: 'Sepia',
    mode: 'light',
    bg: '#F4EDE1',
    surface: '#FBF7F0',
    surfaceAlt: '#E6DCCB',
    ink: '#261E16',
    muted: '#6E5F4F',
    accent: '#9E4D28',
    accentInk: '#FFFFFF',
  },
];

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [22, 22, 20];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function getLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function getContrastText(hex: string): string {
  return getLuminance(hex) > 0.45 ? '#161614' : '#FFFFFF';
}

export function deriveMutedColor(ink: string, bg: string): string {
  const [ir, ig, ib] = hexToRgb(ink);
  const [br, bgc, bb] = hexToRgb(bg);
  const mix = (a: number, b: number) => Math.round(a * 0.62 + b * 0.38);
  return `#${[mix(ir, br), mix(ig, bgc), mix(ib, bb)]
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('')}`;
}

export function deriveSurfaceAlt(surface: string, mode: 'light' | 'dark'): string {
  const [r, g, b] = hexToRgb(surface);
  const shift = mode === 'dark' ? 14 : -14;
  const clamp = (v: number) => Math.max(0, Math.min(255, v + shift));
  return `#${[clamp(r), clamp(g), clamp(b)]
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('')}`;
}

export function applyThemeToDocument(theme: ThemeTokens): void {
  const root = document.documentElement;
  const isDark = theme.mode === 'dark' || getLuminance(theme.bg) < 0.28;
  const [ir, ig, ib] = hexToRgb(theme.ink);
  const [br, bgc, bb] = hexToRgb(theme.bg);
  const [ar, ag, ab] = hexToRgb(theme.accent);

  root.classList.toggle('dark', isDark);
  root.style.setProperty('--qt-bg', theme.bg);
  root.style.setProperty('--qt-surface', theme.surface);
  root.style.setProperty('--qt-surface-alt', theme.surfaceAlt);
  root.style.setProperty('--qt-ink', theme.ink);
  root.style.setProperty('--qt-muted', theme.muted);
  root.style.setProperty('--qt-accent', theme.accent);
  root.style.setProperty('--qt-accent-ink', theme.accentInk);
  root.style.setProperty('--qt-accent-rgb', `${ar}, ${ag}, ${ab}`);
  root.style.setProperty('--qt-ink-rgb', `${ir}, ${ig}, ${ib}`);
  root.style.setProperty('--qt-border', `rgba(${ir}, ${ig}, ${ib}, ${isDark ? 0.08 : 0.08})`);
  root.style.setProperty('--qt-border-strong', `rgba(${ir}, ${ig}, ${ib}, ${isDark ? 0.16 : 0.15})`);
  root.style.setProperty('--qt-scrim', `rgba(${br}, ${bgc}, ${bb}, ${isDark ? 0.72 : 0.78})`);

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', theme.bg);
  }
  const appleBar = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (appleBar) {
    appleBar.setAttribute('content', isDark ? 'black-translucent' : 'default');
  }
}
