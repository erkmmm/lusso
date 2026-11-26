export const planPageLabel = page => page?.label?.trim() || `Page ${page?.pageNumber}`;
export function planPageDescription(page) {
  const label=planPageLabel(page);
  return /\bplan$/i.test(label) ? label : `${label} plan`;
}
export const planEntryKey = e => `${e.pageNumber}:${e.number}`;
export const clampZoom = z => Math.max(1, Math.min(8, z));

/** A crop in normalized page coordinates around the complete set of quoted runs. */
export function planPreviewCrop(entries) {
  const points = entries.flatMap(({ geometry }) => [...(geometry?.points || []), geometry?.anchor])
    .filter(p => p && Number.isFinite(p.u) && Number.isFinite(p.v));
  if (points.length === 0) return null;

  const axis = (key, minimum, context) => {
    const values = points.map(p => p[key]);
    const first = Math.min(...values);
    const last = Math.max(...values);
    const span = last - first;
    const size = Math.min(1, Math.max(minimum, span + 2 * Math.max(0.035, span * context)));
    return { start: Math.max(0, Math.min(1 - size, (first + last - size) / 2)), size };
  };
  const horizontal = axis('u', 0.25, 0.16);
  const vertical = axis('v', 0.25, 0.48);
  return { u: horizontal.start, v: vertical.start, width: horizontal.size, height: vertical.size };
}

export function zoomAt(view, zoom, point = { x: 0, y: 0 }) {
  const z = clampZoom(zoom), ratio = z / view.zoom;
  return { zoom: z, x: point.x - (point.x - view.x) * ratio, y: point.y - (point.y - view.y) * ratio };
}
export function focusPlanEntry(entry, size, fit) {
  const p = entry.geometry?.anchor || entry.geometry?.points?.[0];
  if (!p) return { zoom: 1, x: 0, y: 0 };
  const points = entry.geometry?.points || [];
  const span = points.length > 1 ? Math.max(
    (Math.max(...points.map(p => p.u)) - Math.min(...points.map(p => p.u))) * size.width * fit,
    (Math.max(...points.map(p => p.v)) - Math.min(...points.map(p => p.v))) * size.height * fit,
  ) : size.width * fit * 0.06;
  const zoom = clampZoom(Math.max(3, 140 / Math.max(1, span)));
  return { zoom, x: (0.5 - p.u) * size.width * fit * zoom, y: (0.5 - p.v) * size.height * fit * zoom };
}

/** Pick the closest visible pin/run, rather than whichever overlapping SVG hit area was drawn last. */
export function hitPlanEntry(entries, pageNumber, point, size, fit, view) {
  const scale = fit * view.zoom;
  const screen = p => ({ x: view.x + (p.u - 0.5) * size.width * scale, y: view.y + (p.v - 0.5) * size.height * scale });
  const distance = p => Math.hypot(point.x - p.x, point.y - p.y);
  const segmentDistance = (a, b) => {
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return distance({ x: a.x + t * dx, y: a.y + t * dy });
  };
  const candidates = entries.filter(e => e.pageNumber === pageNumber && e.geometry);
  const nearest = (measure, limit) => candidates.map(entry => ({ entry, distance: measure(entry.geometry) })).filter(c => c.distance <= limit).sort((a, b) => a.distance - b.distance)[0]?.entry || null;
  return nearest(g => g.anchor ? distance(screen(g.anchor)) : Infinity, 20)
    || nearest(g => {
      const points = (g.points || []).map(screen);
      return Math.min(...points.slice(1).map((p, i) => segmentDistance(points[i], p)));
    }, 14);
}

/** Resolve by page + pin identity, including entries not yet marked on their plan. */
export function planDestination(entries, pages, key) {
  const entry = entries.find(e => planEntryKey(e) === key);
  const page = entry && pages.find(p => p.pageNumber === entry.pageNumber);
  return page ? { entry, page } : null;
}
