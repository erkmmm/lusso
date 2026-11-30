import {quoteFamilies,sentVersion} from './quoteVersions.js';

// Keep stored stage codes compatible with existing supplier/acceptance triggers.
export const projectStatusLabel = status => ({
  'Quote Required': 'Draft quote',
  'Approved': 'Accepted',
  'Awaiting Approval': 'Quoted — awaiting response',
}[status] || status);
export function projectTitle(customer, address) {
  return [customer?.name?.trim(), address?.trim() || customer?.address?.trim()].filter(Boolean).join(' — ') || 'New project';
}
export function canAdvanceProject(current, next, stages) {
  if (['Completed', 'Cancelled', 'Lost'].includes(current)) return false;
  const from = stages.indexOf(current), to = stages.indexOf(next);
  return from >= 0 && to > from;
}
export function hasRecordedMeasurements(sheet) {
  return ['Submitted','Completed'].includes(sheet.status) || (sheet.lineItems || []).some(line => Number(line.widthMm) > 0 || Number(line.dropMm) > 0);
}


// Quote tracking is the source of truth for this display stage. Don't write it
// into jobs.status: a read event must not compete with acceptance, manual
// project updates or delivery status on a different device.
export const QUOTE_VIEWED_PROJECT_STATUS = 'Quote viewed';
const VIEW_STAGE_BASES = new Set(['Quote Required','Quoted','Awaiting Approval']);
const CUSTOMER_QUOTE_STATUSES = new Set(['Sent','Viewed','Waiting']);

export function projectDisplayStatus(job, quotes = [], now = Date.now()) {
  if (!job || job.deletedAt || !VIEW_STAGE_BASES.has(job.status)) return job?.status;
  const families = quoteFamilies(quotes.filter(quote => quote?.jobId === job.id));
  if (families.some(family => family.some(quote => quote.status === 'Accepted' || quote.acceptedAt))) return job.status;
  return families.map(sentVersion).some(quote =>
    quote && CUSTOMER_QUOTE_STATUSES.has(quote.status) &&
    (quote.firstOpenedAt || quote.status === 'Viewed') &&
    (!quote.expiryDate || !(Date.parse(quote.expiryDate) < now))
  ) ? QUOTE_VIEWED_PROJECT_STATUS : job.status;
}

export function projectsWithQuoteStatus(jobs, quotes) {
  const byJob = new Map();
  for (const quote of quotes) {
    if (!quote?.jobId) continue;
    if (!byJob.has(quote.jobId)) byJob.set(quote.jobId, []);
    byJob.get(quote.jobId).push(quote);
  }
  const now = Date.now();
  return jobs.map(job => {
    const status = projectDisplayStatus(job,byJob.get(job.id),now);
    return status === job.status ? job : {...job,status};
  });
}
