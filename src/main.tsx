import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

interface EarlyInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{outcome: 'accepted' | 'dismissed'; platform: string}>;
}

declare global {
  interface Window {
    __qtDeferredInstallPrompt?: EarlyInstallPromptEvent | null;
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    window.__qtDeferredInstallPrompt = e as EarlyInstallPromptEvent;
    window.dispatchEvent(new CustomEvent('qt:installprompt-ready'));
  });

  window.addEventListener('appinstalled', () => {
    window.__qtDeferredInstallPrompt = null;
  });

  if ('serviceWorker' in navigator) {
    registerSW({
      immediate: true,
      onOfflineReady() {
        window.dispatchEvent(new CustomEvent('qt:offline-ready'));
      },
    });
  }
}

createRoot(document.getElementById('root')!).render(<App />);
