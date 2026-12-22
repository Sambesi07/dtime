/** Service Worker anmelden und neue Versionen melden. Geladen wird erst auf Tipp. */
import { useEffect, useState } from 'preact/hooks';

let registration: ServiceWorkerRegistration | null = null;
let ready = false;
let accepted = false;
const listeners = new Set<() => void>();
const setReady = () => {
  ready = true;
  for (const fn of listeners) fn();
};

/**
 * Ein Update liegt nur vor, wenn schon eine andere Version aktiv ist. Bei der ersten Einrichtung ist das nie so.
 * Auf `controller` ist dafür kein Verlass: Safari setzt ihn teils früher, als es die Ereignisse meldet.
 */
function watch(reg: ServiceWorkerRegistration): void {
  if (reg.waiting && reg.active) setReady();
  reg.addEventListener('updatefound', () => {
    const sw = reg.installing;
    if (!sw || !reg.active) return;
    sw.addEventListener('statechange', () => {
      if (sw.state === 'installed') setReady();
    });
  });
}

export async function registerWorker(): Promise<void> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  // In einem anderen Fenster aktualisiert: hier bleibt der Hinweis stehen, nichts wird unterbrochen
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (accepted) location.reload();
  });
  registration = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
  watch(registration);
  let last = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || Date.now() - last < 3_600_000) return;
    last = Date.now();
    registration?.update().catch(() => {});
  });
}

export function applyUpdate(): void {
  accepted = true;
  const waiting = registration?.waiting;
  if (waiting) waiting.postMessage('SKIP_WAITING');
  else location.reload();
}

export async function checkForUpdate(): Promise<string> {
  if (!registration) return 'Updates gibt es nur in der veröffentlichten App';
  try {
    await registration.update();
  } catch {
    return 'Keine Verbindung. Versuche es später noch einmal';
  }
  return ready || registration.installing || registration.waiting ? 'Neue Version gefunden' : 'Du hast die neueste Version';
}

export function useUpdateReady(): boolean {
  const [v, set] = useState(ready);
  useEffect(() => {
    const fn = () => set(ready);
    fn();
    listeners.add(fn);
    return () => void listeners.delete(fn);
  }, []);
  return v;
}

export const isStandalone = (): boolean =>
  matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
export const isIos = (): boolean => /iPhone|iPad|iPod/.test(navigator.userAgent);
