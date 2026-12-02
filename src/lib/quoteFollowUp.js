const DAY = 86400000;
export const FOLLOW_UP_TEMPLATES = [
  { stage: 'unopened', key: 'quoteFollowUpUnopened', label: 'Unopened', body: 'Just checking you received the quote for {project}. I’ve included the link below. Let me know if you have any trouble opening it.' },
  { stage: 'viewedOnce', key: 'quoteFollowUpViewedOnce', label: 'Viewed once', body: 'Do you have any questions about the quote for {project}, or the options we discussed? I’m happy to talk through the details.' },
  { stage: 'viewedMultiple', key: 'quoteFollowUpViewedMultiple', label: 'Viewed multiple times', body: 'Would it help to talk through the options for {project} or revisit the samples before you decide? Let me know what would make the decision easier.' },
  { stage: 'quiet', key: 'quoteFollowUpQuiet', label: 'Previously viewed, now quiet', body: 'Is {project} still on the cards? If timing, budget or the selections have changed, I’m happy to help adjust the quote.' },
  { stage: 'expiring', key: 'quoteFollowUpExpiring', label: 'Expiring soon', body: 'Your quote for {project} is valid until {expiry}. Would you like to talk anything through before then?' },
  { stage: 'expired', key: 'quoteFollowUpExpired', label: 'Expired', body: 'If you’re still considering {project}, I can check the current pricing and refresh your quote. Would you like me to do that?' },
  { stage: 'unknown', key: 'quoteFollowUpUnknown', label: 'Viewing history unavailable', body: 'Do you have any questions about the quote for {project}? If you’d like to talk through the options or make any changes, I’m happy to help.' },
];
export const DEFAULT_FOLLOW_UP_PRESETS = Object.fromEntries(FOLLOW_UP_TEMPLATES.map(t => [t.key, t.body]));
export function canFollowUpQuote(q) {
  return !!q?.sentAt && !q.deletedAt && !q.acceptedAt && ['Sent', 'Viewed', 'Waiting', 'Expired'].includes(q.status);
}
// An open count can include refreshes. Count visits separated by 30 minutes
// using the event timestamps instead; a heartbeat never counts as a visit.
export function quoteFollowUpVisits(events) {
  const times = events.filter(e => ['quote_first_opened', 'quote_viewed'].includes(e.event_type))
    .map(e => Date.parse(e.created_at)).filter(Number.isFinite).sort((a, b) => a - b);
  let visits = 0, previous = -Infinity;
  for (const time of times) { if (time - previous >= 30 * 60000) visits++; previous = time; }
  return visits;
}
export function quoteFollowUpStage(q, { now = Date.now(), visits } = {}) {
  if (!canFollowUpQuote(q)) return null;
  const expiry = Date.parse(q.expiryDate);
  if (q.status === 'Expired' || (Number.isFinite(expiry) && expiry < now)) return 'expired';
  if (Number.isFinite(expiry) && expiry - now <= 14 * DAY) return 'expiring';
  const first = Date.parse(q.firstOpenedAt || q.viewedAt);
  const last = Date.parse(q.lastViewedAt || q.firstOpenedAt || q.viewedAt);
  const opened = Number.isFinite(first) || Number(q.viewCount) > 0 || q.status === 'Viewed' || visits > 0;
  if (opened && Number.isFinite(last) && now - last >= 7 * DAY) return 'quiet';
  if (opened) return visits > 1 ? 'viewedMultiple' : 'viewedOnce';
  const imported = q.source === 'Quotient Import' || /^QNT-/.test(q.quoteNumber || '');
  return imported ? 'unknown' : 'unopened';
}
export function quoteFollowUpMessage(q, presets = {}, options = {}) {
  const stage = quoteFollowUpStage(q, options);
  const template = FOLLOW_UP_TEMPLATES.find(t => t.stage === stage);
  if (!template) return null;
  const values = {
    project: String(q.title || 'your window furnishings'),
    expiry: Number.isFinite(Date.parse(q.expiryDate)) ? new Date(q.expiryDate).toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Australia/Brisbane' }) : '',
  };
  const body = String(presets[template.key] ?? template.body).replace(/\{(project|expiry)\}/g, (_, key) => values[key]);
  return { stage, label: template.label, body };
}
