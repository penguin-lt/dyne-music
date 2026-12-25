import {useEffect, useRef, useState} from 'react';
import {Download, HardDrive, Trash2, Upload} from 'lucide-react';
import {SPONSOR_CATEGORY_LABELS} from '../data/catalog';
import type {PrivacySettings, SponsorCategory} from '../types';
import {PWAInstallButton} from './PWAInstallButton';

interface PrivacyViewProps {
  settings: PrivacySettings;
  likedCount: number;
  playlistCount: number;
  historyCount: number;
  onChangeSettings: (next: PrivacySettings) => void;
  onExportData: () => void;
  onImportData: (jsonText: string) => {ok: boolean; message: string};
  onClearAllData: () => void;
}

function ToggleRow({
  title,
  hint,
  checked,
  onToggle,
}: {
  title: string;
  hint?: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-3.5">
      <div className="min-w-0 flex-1">
        <p className="text-[14.5px] font-medium text-[var(--qt-ink)]">{title}</p>
        {hint && <p className="mt-0.5 text-[12px] text-[var(--qt-muted)]">{hint}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        onClick={onToggle}
        className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-200 ${
          checked ? 'bg-[var(--qt-accent)]' : 'bg-[var(--qt-border-strong)]'
        }`}
      >
        <span
          className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );
}

export function PrivacyView({
  settings,
  likedCount,
  playlistCount,
  historyCount,
  onChangeSettings,
  onExportData,
  onImportData,
  onClearAllData,
}: PrivacyViewProps) {
  const [cacheCount, setCacheCount] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const inspectCaches = async () => {
    if (!('caches' in window)) {
      setCacheCount(0);
      return;
    }
    try {
      const names = await caches.keys();
      let total = 0;
      for (const name of names) {
        const cache = await caches.open(name);
        const keys = await cache.keys();
        total += keys.length;
      }
      setCacheCount(total);
    } catch {
      setCacheCount(0);
    }
  };

  useEffect(() => {
    void inspectCaches();
  }, []);

  const clearOfflineCache = async () => {
    if (!('caches' in window)) return;
    const names = await caches.keys();
    await Promise.all(names.map((n) => caches.delete(n)));
    setCacheCount(0);
    setNotice('Cache cleared');
  };

  const toggleSponsorCategory = (cat: SponsorCategory) => {
    const exists = settings.sponsorCategories.includes(cat);
    const nextCats = exists
      ? settings.sponsorCategories.filter((c) => c !== cat)
      : [...settings.sponsorCategories, cat];
    onChangeSettings({...settings, sponsorCategories: nextCats});
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = onImportData(String(reader.result || ''));
      setNotice(result.message);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <section className="max-w-2xl space-y-8">
      <div className="space-y-1">
        <h1 className="font-display text-[30px] font-bold leading-none tracking-[-0.03em] text-[var(--qt-ink)] sm:text-[34px]">
          Privacy
        </h1>
        <p className="font-mono-num text-xs text-[var(--qt-muted)]">
          Local only · {likedCount} liked · {playlistCount} lists · {historyCount} recent
        </p>
      </div>

      {/* App & Offline Cache */}
      <div className="qt-surface flex items-center justify-between gap-4 rounded-2xl px-4 py-3.5">
        <div className="min-w-0">
          <p className="text-[14.5px] font-medium text-[var(--qt-ink)]">App install</p>
          <p className="mt-0.5 text-[12px] text-[var(--qt-muted)]">Standalone & offline</p>
        </div>
        <PWAInstallButton variant="full" />
      </div>

      {/* Core toggles */}
      <div>
        <h2 className="border-b border-[var(--qt-border)] pb-2 text-[13px] font-medium text-[var(--qt-muted)]">
          Playback
        </h2>
        <div className="divide-y divide-[var(--qt-border)]">
          <ToggleRow
            title="Cookie-free embeds"
            hint="youtube-nocookie.com"
            checked={settings.nocookieEmbed}
            onToggle={() =>
              onChangeSettings({...settings, nocookieEmbed: !settings.nocookieEmbed})
            }
          />
          <ToggleRow
            title="Strip referrers"
            checked={settings.stripReferrer}
            onToggle={() =>
              onChangeSettings({...settings, stripReferrer: !settings.stripReferrer})
            }
          />
          <ToggleRow
            title="Pause history"
            checked={settings.pauseHistory}
            onToggle={() =>
              onChangeSettings({...settings, pauseHistory: !settings.pauseHistory})
            }
          />
          <ToggleRow
            title="Touch gestures"
            checked={settings.gestureControlsEnabled}
            onToggle={() =>
              onChangeSettings({
                ...settings,
                gestureControlsEnabled: !settings.gestureControlsEnabled,
              })
            }
          />
          <ToggleRow
            title="Auto-play next"
            checked={settings.autoPlayNext}
            onToggle={() =>
              onChangeSettings({...settings, autoPlayNext: !settings.autoPlayNext})
            }
          />
        </div>
      </div>

      {/* SponsorBlock */}
      <div className="space-y-3">
        <div className="border-t border-[var(--qt-border)]">
          <ToggleRow
            title="SponsorBlock"
            hint="Anonymous hash-prefix skip"
            checked={settings.sponsorBlockEnabled}
            onToggle={() =>
              onChangeSettings({
                ...settings,
                sponsorBlockEnabled: !settings.sponsorBlockEnabled,
              })
            }
          />
        </div>

        {settings.sponsorBlockEnabled && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {(Object.keys(SPONSOR_CATEGORY_LABELS) as SponsorCategory[]).map((cat) => {
              const info = SPONSOR_CATEGORY_LABELS[cat];
              const active = settings.sponsorCategories.includes(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => toggleSponsorCategory(cat)}
                  className={`flex min-h-[42px] items-center justify-between gap-2 rounded-2xl border px-3 text-left text-xs font-medium transition-colors ${
                    active
                      ? 'border-[var(--qt-accent)] bg-[var(--qt-surface)] text-[var(--qt-ink)]'
                      : 'border-[var(--qt-border)] bg-transparent text-[var(--qt-muted)] hover:text-[var(--qt-ink)]'
                  }`}
                >
                  <span className="truncate">{info.label}</span>
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      active ? 'bg-[var(--qt-accent)]' : 'bg-[var(--qt-border-strong)]'
                    }`}
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Storage & Offline */}
      <div className="space-y-4 border-t border-[var(--qt-border)] pt-6">
        <h2 className="text-[13px] font-medium text-[var(--qt-muted)]">Storage</h2>

        <div className="qt-surface flex items-center justify-between gap-4 rounded-2xl px-4 py-3.5">
          <div className="flex items-center gap-3">
            <HardDrive className="h-4 w-4 shrink-0 text-[var(--qt-muted)]" />
            <span className="font-mono-num text-xs text-[var(--qt-ink)]">
              {cacheCount === null ? '...' : `${cacheCount} cached`}
            </span>
          </div>
          <button
            type="button"
            onClick={clearOfflineCache}
            className="qt-btn-subtle inline-flex min-h-[38px] items-center rounded-full px-3.5 text-xs font-medium whitespace-nowrap"
          >
            Clear cache
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onExportData}
            className="qt-btn-subtle inline-flex min-h-[42px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="qt-btn-subtle inline-flex min-h-[42px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Import</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={handleFileChange}
            className="hidden"
          />

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium text-[var(--qt-accent)] hover:bg-[var(--qt-surface-alt)]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onClearAllData();
                  setConfirmReset(false);
                  setNotice('Cleared');
                }}
                className="qt-btn-primary inline-flex min-h-[38px] items-center rounded-lg px-3 text-xs font-medium"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="qt-btn-subtle inline-flex min-h-[38px] items-center rounded-lg px-3 text-xs font-medium"
              >
                Cancel
              </button>
            </div>
          )}
        </div>

        {notice && (
          <p className="text-xs font-medium text-[var(--qt-accent)]" role="status">
            {notice}
          </p>
        )}
      </div>
    </section>
  );
}
