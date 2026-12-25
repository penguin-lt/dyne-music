import {useState} from 'react';
import {CheckCircle2, Download, MoreVertical, Share, X} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';
import {haptic} from '../lib/haptics';
import {DyneLogo} from './DyneLogo';

interface PWAInstallButtonProps {
  variant?: 'header' | 'full';
}

export function PWAInstallButton({variant = 'header'}: PWAInstallButtonProps) {
  const {isInstallable, isInstalled, isIOS, isAndroid, install} = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    if (variant === 'full') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--qt-accent)]">
          <CheckCircle2 className="h-4 w-4" />
          <span>Installed</span>
        </span>
      );
    }
    return null;
  }

  const handleClick = async () => {
    haptic('medium');
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  if (variant === 'header' && !isInstallable && !isIOS) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={
          variant === 'full'
            ? 'qt-btn-primary inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-xs font-semibold'
            : 'qt-chip inline-flex min-h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium'
        }
      >
        <Download className="h-3.5 w-3.5" strokeWidth={2} />
        <span>{variant === 'header' ? 'Install' : isInstallable ? 'Install app' : 'Add to home'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-title"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="qt-surface animate-qt-sheet-up w-full max-w-md rounded-t-[28px] p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] shadow-2xl sm:rounded-[28px] sm:pb-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[var(--qt-ink)]/20 sm:hidden" />
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <DyneLogo className="h-10 w-10" />
                <div>
                  <h3
                    id="pwa-install-title"
                    className="font-display text-lg font-bold tracking-[-0.02em] text-[var(--qt-ink)]"
                  >
                    Install Dyne Music
                  </h3>
                  <p className="text-xs text-[var(--qt-muted)]">
                    {isIOS ? 'Safari on iOS' : isAndroid ? 'Chrome on Android' : 'Desktop & Mobile PWA'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close instructions"
                className="flex h-10 w-10 -mr-2 -mt-1 items-center justify-center rounded-full text-[var(--qt-muted)] hover:bg-[var(--qt-surface-alt)] hover:text-[var(--qt-ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-5 space-y-3 text-sm leading-relaxed text-[var(--qt-muted)]">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono-num text-[var(--qt-ink)]">1.</span>
                  <span>
                    Tap <Share className="mx-0.5 inline h-3.5 w-3.5 text-[var(--qt-ink)]" /> Share in Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono-num text-[var(--qt-ink)]">2.</span>
                  <span>
                    Select <strong className="font-medium text-[var(--qt-ink)]">Add to Home Screen</strong>.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="mt-5 space-y-3 text-sm leading-relaxed text-[var(--qt-muted)]">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono-num text-[var(--qt-ink)]">1.</span>
                  <span>
                    Open the Chrome menu{' '}
                    <MoreVertical className="mx-0.5 inline h-3.5 w-3.5 text-[var(--qt-ink)]" /> at top right.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono-num text-[var(--qt-ink)]">2.</span>
                  <span>
                    Tap <strong className="font-medium text-[var(--qt-ink)]">Add to Home screen</strong> or{' '}
                    <strong className="font-medium text-[var(--qt-ink)]">Install app</strong>.
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="qt-btn-primary mt-6 min-h-[46px] w-full rounded-full px-4 py-2 text-sm font-semibold"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
}
