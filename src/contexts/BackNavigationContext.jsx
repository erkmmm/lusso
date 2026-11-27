import { createContext, useContext, useLayoutEffect } from 'react';

// A route that already supplies a more useful Back (to a conversation list,
// prior wizard step, or containing project) can take precedence over app
// history. Breakpoint-scoped ownership preserves the sidebar Back on desktop.
export const BackNavigationContext = createContext(null);

export function useOwnBackControl(scope) {
  const claim = useContext(BackNavigationContext);
  useLayoutEffect(() => {
    if (scope && claim) return claim(scope);
  }, [claim, scope]);
}
