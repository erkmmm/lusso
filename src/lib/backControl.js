export function shellBackVisibility(isHome, claims) {
  const all = claims.includes('all');
  return {
    desktop: !isHome && !all,
    tablet: !isHome && !all,
    phone: !isHome && !all && !claims.includes('phone'),
  };
}

export function inboxBackScope(mode, hasInnerView) {
  return mode === 'thread' && hasInnerView ? 'phone' : null;
}
