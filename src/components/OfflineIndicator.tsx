import {WifiOff} from 'lucide-react';
import {useOnlineStatus} from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="qt-glass-dock fixed left-1/2 top-[calc(3.75rem+env(safe-area-inset-top,0px))] z-50 flex -translate-x-1/2 items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium text-[var(--qt-ink)] whitespace-nowrap"
    >
      <WifiOff className="h-3.5 w-3.5 text-[var(--qt-accent)]" strokeWidth={2} />
      <span>Offline</span>
    </div>
  );
}
