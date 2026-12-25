import {useState} from 'react';
import {Check, Plus, Trash2} from 'lucide-react';
import {
  deriveMutedColor,
  deriveSurfaceAlt,
  getContrastText,
  getLuminance,
  PRESET_THEMES,
} from '../lib/themes';
import type {ThemeTokens} from '../types';

interface ThemesViewProps {
  activeThemeId: string;
  customThemes: ThemeTokens[];
  onSelectTheme: (theme: ThemeTokens) => void;
  onSaveCustomTheme: (theme: ThemeTokens) => void;
  onDeleteCustomTheme: (id: string) => void;
}

export function ThemesView({
  activeThemeId,
  customThemes,
  onSelectTheme,
  onSaveCustomTheme,
  onDeleteCustomTheme,
}: ThemesViewProps) {
  const [name, setName] = useState('Evening Ink');
  const [bg, setBg] = useState('#14171A');
  const [surface, setSurface] = useState('#1C2126');
  const [ink, setInk] = useState('#ECEEEB');
  const [accent, setAccent] = useState('#D46A4E');

  const previewMode: 'light' | 'dark' = getLuminance(bg) < 0.28 ? 'dark' : 'light';
  const previewMuted = deriveMutedColor(ink, bg);
  const previewSurfaceAlt = deriveSurfaceAlt(surface, previewMode);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    const theme: ThemeTokens = {
      id: `custom-${Date.now()}`,
      name: trimmed,
      mode: previewMode,
      bg,
      surface,
      surfaceAlt: previewSurfaceAlt,
      ink,
      muted: previewMuted,
      accent,
      accentInk: getContrastText(accent),
      custom: true,
    };
    onSaveCustomTheme(theme);
    setName('');
  };

  const renderSwatchCard = (theme: ThemeTokens) => {
    const selected = activeThemeId === theme.id;
    return (
      <div
        key={theme.id}
        className={`relative rounded-xl border p-4 transition-colors ${
          selected ? 'border-[var(--qt-accent)]' : 'border-[var(--qt-border)]'
        }`}
        style={{backgroundColor: theme.surface}}
      >
        <button
          type="button"
          onClick={() => onSelectTheme(theme)}
          className="w-full text-left"
        >
          {/* Minimal visual palette preview */}
          <div
            className="mb-3.5 flex h-16 flex-col justify-between rounded-lg border p-2.5"
            style={{
              backgroundColor: theme.bg,
              borderColor:
                theme.mode === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)',
            }}
          >
            <div className="flex items-center justify-between">
              <span
                className="h-1.5 w-14 rounded-full"
                style={{backgroundColor: theme.ink, opacity: 0.85}}
              />
              <span
                className="h-3 w-3 rounded-full"
                style={{backgroundColor: theme.accent}}
              />
            </div>
            <span
              className="h-1.5 w-24 rounded-full"
              style={{backgroundColor: theme.muted, opacity: 0.65}}
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[14px] font-medium" style={{color: theme.ink}}>
                {theme.name}
              </p>
              <p className="text-[11.5px] capitalize" style={{color: theme.muted}}>
                {theme.mode} · {theme.accent}
              </p>
            </div>
            {selected && (
              <span
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
                style={{backgroundColor: theme.accent, color: theme.accentInk}}
                aria-label="Active theme"
              >
                <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
              </span>
            )}
          </div>
        </button>

        {theme.custom && (
          <button
            type="button"
            onClick={() => onDeleteCustomTheme(theme.id)}
            aria-label={`Delete ${theme.name} theme`}
            className="mt-3 inline-flex items-center gap-1 text-[11.5px] opacity-70 hover:opacity-100"
            style={{color: theme.muted}}
          >
            <Trash2 className="h-3 w-3" />
            <span>Remove</span>
          </button>
        )}
      </div>
    );
  };

  return (
    <section className="space-y-7 sm:space-y-9">
      <h1 className="font-display text-[28px] font-bold leading-none tracking-[-0.03em] text-[var(--qt-ink)] sm:text-[34px]">
        Themes
      </h1>

      {/* Built-in minimalist presets */}
      <div className="space-y-4">
        <h2 className="text-sm font-medium text-[var(--qt-ink)]">Presets</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {PRESET_THEMES.map(renderSwatchCard)}
        </div>
      </div>

      {/* Saved custom themes */}
      {customThemes.length > 0 && (
        <div className="space-y-3.5">
          <h2 className="text-[13px] font-medium text-[var(--qt-muted)]">Custom</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {customThemes.map(renderSwatchCard)}
          </div>
        </div>
      )}

      {/* Custom Theme Builder */}
      <div className="qt-surface rounded-2xl p-4 sm:p-6">
        <div className="grid grid-cols-1 gap-7 lg:grid-cols-2 lg:items-start lg:gap-8">
          <form onSubmit={handleSave} className="space-y-5">
            <h2 className="text-[15px] font-semibold text-[var(--qt-ink)]">New theme</h2>

            <div className="space-y-1.5">
              <label htmlFor="theme-name" className="text-xs font-medium text-[var(--qt-ink)]">
                Theme name
              </label>
              <input
                id="theme-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Nordic Dusk"
                className="qt-surface min-h-[44px] w-full rounded-lg px-3 text-sm text-[var(--qt-ink)] placeholder:text-[var(--qt-muted)] focus:border-[var(--qt-border-strong)] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
              {[
                {label: 'Canvas', value: bg, setter: setBg},
                {label: 'Surface', value: surface, setter: setSurface},
                {label: 'Text ink', value: ink, setter: setInk},
                {label: 'Accent', value: accent, setter: setAccent},
              ].map((field) => (
                <label
                  key={field.label}
                  className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-[var(--qt-border)] px-2.5 py-2 sm:px-3"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-[var(--qt-ink)]">{field.label}</div>
                    <div className="font-mono-num truncate text-[11px] uppercase text-[var(--qt-muted)]">
                      {field.value}
                    </div>
                  </div>
                  <input
                    type="color"
                    value={field.value}
                    onChange={(e) => field.setter(e.target.value)}
                    aria-label={`${field.label} color`}
                    className="h-8 w-8 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                </label>
              ))}
            </div>

            <button
              type="submit"
              disabled={!name.trim()}
              className="qt-btn-primary inline-flex min-h-[44px] items-center gap-2 rounded-lg px-5 text-sm font-medium disabled:opacity-45"
            >
              <Plus className="h-4 w-4" />
              <span>Save theme</span>
            </button>
          </form>

          {/* Live theme preview card */}
          <div className="space-y-2">
            <span className="text-xs font-medium text-[var(--qt-muted)]">Live preview</span>
            <div
              className="rounded-xl border p-5"
              style={{
                backgroundColor: bg,
                borderColor:
                  previewMode === 'dark' ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.09)',
              }}
            >
              <div
                className="rounded-lg border p-4"
                style={{
                  backgroundColor: surface,
                  borderColor:
                    previewMode === 'dark' ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.09)',
                }}
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="font-display text-base font-semibold" style={{color: ink}}>
                      {name || 'Untitled Theme'}
                    </p>
                    <p className="mt-0.5 text-xs" style={{color: previewMuted}}>
                      Lofi Girl · 1:01:14 · Lo-Fi
                    </p>
                  </div>
                  <span
                    className="rounded-lg px-3.5 py-2 text-xs font-medium"
                    style={{backgroundColor: accent, color: getContrastText(accent)}}
                  >
                    Play
                  </span>
                </div>
                <div
                  className="mt-4 h-1 w-full overflow-hidden rounded-full"
                  style={{backgroundColor: previewSurfaceAlt}}
                >
                  <div className="h-full w-2/5 rounded-full" style={{backgroundColor: accent}} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
