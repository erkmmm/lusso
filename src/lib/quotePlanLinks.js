export const planLocationKey = value => String(value || '')
  .replace(/\s+—\s+\d+\s+of\s+\d+$/, '')
  .trim().replace(/\s+/g, ' ').toLowerCase();

export function indexQuotePlanItems(lineItems) {
  const byId = new Map();
  const byLocation = new Map();
  const byOpening = new Map();
  const append = (map, key, line) => {
    if (!key) return;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(line);
  };
  for (const line of lineItems) {
    byId.set(line.id, line);
    append(byLocation, planLocationKey(line.location), line);
    for (const key of new Set([line.openingId, line.measureSheetLineItemId, line.sourceMeasureSheetItemId])) {
      append(byOpening, key, line);
    }
  }
  return { byId, byLocation, byOpening };
}

function byPlanLocation(entry, index) {
  return index.byLocation.get(planLocationKey(entry.quoteLocation)) ||
    index.byLocation.get(planLocationKey(entry.label)) || [];
}

export function quotePlanItems(entry, index) {
  if (Array.isArray(entry.quoteLineIds)) return entry.quoteLineIds.map(id => index.byId.get(id)).filter(Boolean);
  return byPlanLocation(entry, index);
}

export function retainQuotePlanLinks(snapshot, lineItems, previousQuote) {
  if (!snapshot?.schedule?.length) return snapshot;
  const index = indexQuotePlanItems(lineItems);
  const previous = indexQuotePlanItems(previousQuote?.lineItems || []);
  const previousPlan = previousQuote?.planSnapshot;
  const samePlan = Boolean(previousPlan && previousPlan.takeoffId === snapshot.takeoffId);
  const priorEntries = new Map(samePlan ? (previousPlan.schedule || []).filter(entry => entry.key).map(entry => [entry.key, entry]) : []);

  return {
    ...snapshot,
    schedule: snapshot.schedule.map(entry => {
      const prior = priorEntries.get(entry.key);
      const openingLines = (entry.sheetOpeningIds || []).flatMap(id => index.byOpening.get(id) || []);
      const linkedIds = entry.quoteLineIds ?? prior?.quoteLineIds;
      const ids = new Set([...openingLines.map(line => line.id), ...(linkedIds || [])]);
      if (ids.size || Array.isArray(linkedIds)) {
        return { ...entry, quoteLineIds: [...ids].filter(id => index.byId.has(id)) };
      }
      const savedIds = prior ? byPlanLocation(prior, previous).map(line => line.id).filter(id => index.byId.has(id)) : [];
      const matching = savedIds.length ? savedIds : byPlanLocation(entry, index).map(line => line.id);
      return matching.length ? { ...entry, quoteLineIds: matching } : entry;
    }),
  };
}
