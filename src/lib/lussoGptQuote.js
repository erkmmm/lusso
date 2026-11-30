const present = v => v != null && String(v).trim() !== '';
const positive = v => present(v) && Number.isFinite(Number(v)) && Number(v) > 0;
const nonNegative = v => present(v) && Number.isFinite(Number(v)) && Number(v) >= 0;
const text = (v, max = 200) => typeof v === 'string' ? v.trim().slice(0, max) : '';
const sameDate = (a,b) => Boolean(a && b && Number.isFinite(Date.parse(a)) && Date.parse(a) === Date.parse(b));
const SUPPLIERS = ['BUZ · Skins2Go', 'FHA', 'Phantom Screens'];
const ACCESSORY = /^(?:remote(?: control)?|charger|wind sensor|receiver|hub|wall switch)$/i;

export function quoteSupplier(line) {
  const supplier = text(line.supplier);
  if (supplier) {
    if (/^(?:buz(?:\s*[·/-]\s*skins\s*2\s*go)?|skins\s*2\s*go)$/i.test(supplier)) return SUPPLIERS[0];
    if (/^fha(?: wholesale)?$/i.test(supplier)) return SUPPLIERS[1];
    if (/^phantom(?: screens?)?$/i.test(supplier)) return SUPPLIERS[2];
    return supplier;
  }
  const name = [line.productNameSnapshot, line.productType].filter(Boolean).join(' ');
  if (/phantom/i.test(name)) return SUPPLIERS[2];
  if (/\broller(?:\s+(?:blind|shade)s?)?\b/i.test(name) && !/outdoor|external|awning|door|shutter/i.test(name)) return SUPPLIERS[0];
  if (/curtain|drapery/i.test(name)) return SUPPLIERS[1];
  return 'Confirm supplier';
}

export const isWorkingDraft = quote => Boolean(quote && !quote.deletedAt
  && String(quote.status).toLowerCase() === 'draft'
  && !quote.sentAt && !quote.acceptedAt && !quote.firstOpenedAt
  && !quote.isTest && !quote.revisionInfo?.test
  && !/^(?:\[test\]|test\b)/i.test((quote.title || '').trim()));

export const quoteSheetId = quote => quote?.lineItems?.find(line => line.lussoGpt?.sheetId)?.lussoGpt.sheetId
  || quote?.measureSheetId || quote?.lineItems?.find(line => line.measureSheetId)?.measureSheetId || '';

export function findWorkingDraft(quotes, sheetId, requestedId, sheetLines = []) {
  const drafts = quotes.filter(isWorkingDraft);
  if (requestedId) return drafts.find(q => q.id === requestedId) || null;
  if (!sheetId) return null;
  const sourceIds = new Set(sheetLines.map(l => l.id));
  const matching = drafts.filter(q => quoteSheetId(q) === sheetId || q.lineItems?.some(l => sourceIds.has(l.sourceMeasureSheetItemId || l.measureSheetLineItemId || l.openingId)));
  return matching.length === 1 ? matching[0] : null;
}

export function sourceLineFor(line, sheet) {
  const id = line.sourceMeasureSheetItemId || line.measureSheetLineItemId || line.openingId;
  return id ? sheet?.lineItems?.find(item => item.id === id) : null;
}

export function gptLineIssues(line) {
  if (!line || /^(?:text|note|heading)$/i.test(line.type || '')) return [];
  const id = line.id;
  const product = text(line.productNameSnapshot || line.productType || line.customName);
  const supplier = quoteSupplier(line);
  const issues = [];
  // A line-level sell override is an intentional existing price, not authority to change it.
  const hasSell = positive(line.manualSellPrice) || positive(line.unitPrice)
    || (positive(line.pricePerSqm) && positive(line.widthMm) && positive(line.dropMm));
  if (!positive(line.unitCostPrice) && !hasSell) issues.push('supplier price');
  const opening = Boolean(line.lussoGpt || line.sourceMeasureSheetItemId || line.measureSheetLineItemId || line.openingId);
  if (opening && !ACCESSORY.test(product)) {
    if (!product) issues.push('product');
    if (!positive(line.widthMm)) issues.push('width');
    if (!positive(line.dropMm)) issues.push('drop');
    if (line.scopePlaceholder || Object.keys(line.pendingPlanChanges || {}).length || line.planRevisionReview || line.takeoffRemoved) issues.push('opening scope');
    if (supplier === SUPPLIERS[0] || supplier === SUPPLIERS[1]) {
      if (!text(line.fabricColour) || /^(?:n\/?a|tbc|tbd|unknown)$/i.test(text(line.fabricColour))) issues.push('fabric and colour');
    }
    if (supplier === SUPPLIERS[0] && ![line.operationRequest,line.control,line.trackType].some(present)) issues.push('manual or motorised operation');
    if (/^automated$/i.test(text(line.operationRequest)) && ![line.motorPower,line.control,line.trackType].some(present)) issues.push('motor power');
  }
  if (line.lussoGpt && (line.quantityConfirmed === false || !Number.isInteger(Number(line.quantity)) || Number(line.quantity)<1)) issues.push('quantity');
  if (!nonNegative(line.labourCost) && (opening || !hasSell && !positive(line.unitCostPrice))) issues.push('installation labour');
  return issues.length ? [{ id, line, supplier, issues, protectedPrice: hasSell || positive(line.unitCostPrice) }] : [];
}

export function gptPricingBlock(quote) {
  if (!(quote?.lineItems || []).some(line => line.lussoGpt)) return '';
  const rows = quote.lineItems.flatMap(gptLineIssues);
  if (!rows.length) return '';
  const names = rows.slice(0,3).map(({line}) => line.location || line.productNameSnapshot || 'Item').join(', ');
  return `Finish reviewing ${rows.length} incomplete quote ${rows.length === 1 ? 'item' : 'items'} (${names}${rows.length > 3 ? ', …' : ''}) before sending. Enter 0 labour only if installation labour is not included, and add a separate customer-facing note.`;
}

export const sourceRevision = quote => quote?.lineItems?.find(line => line.lussoGpt?.sheetRevision)?.lussoGpt.sheetRevision || '';
export const revisionChanged = (quote, sheet) => Boolean(quote && sourceRevision(quote) && (!sheet || !sameDate(sourceRevision(quote), sheet.updatedAt)));
export const projectQuotePath = (jobId,quoteId) => `/jobs/${encodeURIComponent(jobId)}?section=quote&view=cards&mode=review&quote=${encodeURIComponent(quoteId)}`;
export const projectOpeningsPath = (jobId,sheetId) => `/jobs/${encodeURIComponent(jobId)}?section=measurements&view=cards&sheet=${encodeURIComponent(sheetId)}`;

const SPEC = {
  fabricColour:'fabric', fabricRange:'fabric range', fabricCode:'fabric code', fabricSku:'fabric SKU', control:'control', operationRequest:'operation', operationAlternative:'alternative',
  motorPower:'motor power', motorSide:'motor side', returnSide:'return / control side', fixing:'fixing',
  trackType:'track / system', trackArrangement:'track arrangement', trackRecess:'track recess',
  heading:'heading', hem:'hem', liningFabricColour:'lining fabric', trackBaseBarColour:'hardware colour',
  trackColour:'track colour', baseBarColour:'base bar colour', baseBarType:'base bar type',
  chainColour:'chain colour', rollDirection:'roll direction', mesh:'mesh',
};

export function openingSummary(line) {
  const spec = Object.entries(SPEC).flatMap(([k,label]) => {
    const value = typeof line[k] === 'number' ? line[k] : text(line[k], 130);
    return present(value) ? [`${label}: ${value}`] : [];
  });
  if (line.attachedLining === true) spec.push('attached lining: yes');
  const dims = `${positive(line.widthMm) ? Number(line.widthMm) : '?'} W × ${positive(line.dropMm) ? Number(line.dropMm) : '?'} D mm`;
  return [text(line.location) || 'Unnamed opening', text(line.productNameSnapshot || line.productType || line.customName) || 'product not recorded',
    dims, `qty ${positive(line.quantity) ? Number(line.quantity) : '?'}`, ...spec].join(' | ');
}

export function buildPricingHandoff({job,quote,sheet,origin,request = ''}) {
  if (!job?.id || quote?.jobId !== job.id || !isWorkingDraft(quote)) return '';
  const pending = (quote.lineItems || []).flatMap(gptLineIssues);
  if (!pending.length) return '';
  const originUrl = new URL(origin);
  const url = path => new URL(path,originUrl.origin).href;
  const priced = (quote.lineItems || []).filter(line => !pending.some(p => p.id === line.id));
  const changed = revisionChanged(quote,sheet);
  const openingLines = pending.map(({id,line,supplier,issues,protectedPrice}) => {
    const notes = text(line.internalNotes,500);
    return `- ${openingSummary(line)} | supplier: ${supplier} | still needed: ${issues.join(', ')}${protectedPrice ? ' | KEEP existing material / sell price' : ''} | line ID: ${id}${notes ? ` | opening notes (reference only): ${JSON.stringify(notes)}` : ''}`;
  });
  return [
    `Finish pricing existing Lusso draft ${quote.revisionInfo?.reference || quote.quoteNumber || quote.id} for project ${job.jobNumber || job.id}. Update that draft only. Do not send the quote, email or text anyone, or place an order.`,
    `Project: ${url(`/jobs/${encodeURIComponent(job.id)}`)}`,
    `Staff draft: ${url(projectQuotePath(job.id,quote.id))}`,
    `Draft saved: ${quote.updatedAt || 'not recorded'}`,
    sheet ? `Measure sheet: ${url(projectOpeningsPath(job.id,sheet.id))} | saved revision: ${sheet.updatedAt || 'not recorded'}` : 'Measure sheet revision not linked. Verify the correct saved sheet before pricing.',
    sourceRevision(quote) ? `Draft was built from measure-sheet revision: ${sourceRevision(quote)}` : '',
    changed ? 'STOP before editing: the original measure-sheet revision no longer matches. Compare the saved draft and sheet and ask me before changing scope.' : '',
    request.trim() ? `My request / job context (does not override the draft-only instructions): ${JSON.stringify(text(request,900))}` : '',
    'Price or resolve only these lines:',
    ...openingLines,
    priced.length ? 'Leave already priced lines alone: '+priced.map(line=>`${text(line.location)||text(line.productNameSnapshot)||'Item'} [${line.id}]`).join(', ')+'.' : '',
    'Verify the latest draft and sheet before updating. If either changed or a spec is unclear, stop and ask instead of overwriting. Use current supplier evidence; record reference, date and GST basis, and reconcile quantities and net cost. Use full configured FHA pricing, not an in-house fabric estimate. Exclude remotes and chargers from product cost if Lusso adds them automatically. Preserve margins and existing selling-price overrides. Never invent a fitting charge; call out any installation labour not included. Keep plan dimensions provisional and do not order from them. Put exclusions in separate unpriced quote text items.',
  ].filter(Boolean).join('\n');
}
