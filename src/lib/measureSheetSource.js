export const MEASUREMENT_SOURCES = {
  lusso: 'Measured by Lusso',
  customer: 'Customer-supplied sizes',
  plan: 'From plans',
};

export function measureSheetSource(sheet) {
  const source=sheet?.measurementSource;
  if (Object.hasOwn(MEASUREMENT_SOURCES,source)) return source;
  // Older takeoffs carry their origin on the openings, even after a site check.
  return (sheet?.lineItems || []).some(line =>
    line?.source==='takeoff' || line?.measureSource==='plan' || Object.keys(line?.planSources || {}).length
  ) ? 'plan' : '';
}

export function hasUncheckedPlanSize(line, sheetSource) {
  return sheetSource === 'plan' && line?.measureSource !== 'site' &&
    (Number(line?.widthMm)>0 || Number(line?.dropMm)>0);
}
