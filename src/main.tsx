import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Prevent stale service worker caches from serving outdated state or intercepting API/WS traffic
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.DEV) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
    if ('caches' in window) {
      window.caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((k) => k.includes('workbox') || k.includes('precache') || k.includes('vite'))
              .map((k) => window.caches.delete(k))
          )
        )
        .catch(() => {});
    }
  } else {
    // In production, listen for updated service worker activations and reload cleanly when needed
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // New SW took control with updated assets
    });
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
