import { useEffect } from 'react';
import { fieldScreenLoaders } from '../screens';
import { canWarmFieldScreens } from '../lib/screenLoading';

// Give navigation and the first paint a clear run. This is best-effort with
// the normal browser cache; it is not a new offline caching or sync policy.
export function useWarmFieldScreens() {
  useEffect(() => {
    let next = 0;
    let cancelled = false;
    let busy = false;
    let enabled = false;
    let idleId;
    let fallbackId;
    const eligible = () => canWarmFieldScreens({
      online: navigator.onLine, visibility: document.visibilityState, connection: navigator.connection,
    });
    const queue = () => {
      if (!enabled || cancelled || busy || next >= fieldScreenLoaders.length || !eligible()) return;
      busy = true;
      const run = async () => {
        if (!cancelled && eligible()) {
          const load = fieldScreenLoaders[next++];
          try { await load(); } catch { /* Real navigation can retry a failed warm-up. */ }
        }
        busy = false;
        queue();
      };
      if (typeof window.requestIdleCallback === 'function') idleId = window.requestIdleCallback(run);
      else fallbackId = window.setTimeout(run, 1250);
    };
    const initial = window.setTimeout(() => { enabled = true; queue(); }, 15_000);
    document.addEventListener('visibilitychange', queue);
    window.addEventListener('online', queue);
    return () => {
      cancelled = true;
      window.clearTimeout(initial);
      window.clearTimeout(fallbackId);
      if (idleId !== undefined) window.cancelIdleCallback?.(idleId);
      document.removeEventListener('visibilitychange', queue);
      window.removeEventListener('online', queue);
    };
  }, []);
}
