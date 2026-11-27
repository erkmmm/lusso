// Reuse a successful preload (or an import already in flight) on navigation.
// A background prefetch failure must not poison the real visit to that screen.
export function createScreenLoader(importScreen) {
  let pending;
  return () => pending ??= Promise.resolve().then(importScreen).catch(cause => {
    pending = undefined;
    const error = new Error('This screen could not be loaded.', { cause });
    error.code = 'LUSSO_SCREEN_LOAD';
    throw error;
  });
}

export function canWarmFieldScreens({ online, visibility, connection }) {
  return online && visibility === 'visible' && !connection?.saveData
    && !['slow-2g', '2g'].includes(connection?.effectiveType);
}
