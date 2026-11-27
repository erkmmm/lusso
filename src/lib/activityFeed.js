import { quoteVersion } from './quoteVersions.js';

export const categories = ['Quotes', 'Inbox', 'Leads', 'Jobs', 'System'];
const ts = s => Date.parse(s) || 0;
const clean = (s, limit = 220) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, limit);
const encoded = value => encodeURIComponent(value);
const quotePath = q => q.jobId
  ? `/jobs/${encoded(q.jobId)}?section=quote&mode=review&quote=${encoded(q.id)}`
  : `/quotes/${encoded(q.id)}`;
export const safePath = path => typeof path === 'string' && /^\/(?![\\/])[^\\\r\n]*$/.test(path) ? path : '/today';

const kinds = {
  quote_sent: ['Quotes', 'Quote sent', 'Open quote'],
  quote_published: ['Quotes', 'Quote link published', 'Open quote'],
  quote_first_opened: ['Quotes', 'Quote opened', 'Open quote'],
  quote_accepted: ['Quotes', 'Quote accepted', 'Open quote'],
  quote_declined: ['Quotes', 'Quote declined', 'Open quote', true],
  comm_inbound: ['Inbox', 'New message', 'Reply', true],
  comm_outbound: ['Inbox', 'Message sent', 'Open conversation'],
  comms_undelivered: ['Inbox', 'Delivery issue', 'Open message', true],
  web_enquiry: ['Leads', 'New lead', 'Open lead', true],
  install_accepted: ['Jobs', 'Installation accepted', 'Open project'],
  install_declined: ['Jobs', 'Installation declined', 'Open project', true],
  needs_booking: ['Jobs', 'Booking needed', 'Open project', true],
  review_ready: ['Jobs', 'Ready for review', 'Open project'],
  task_assigned: ['Jobs', 'Task assigned', 'Open task'],
  task_due: ['Jobs', 'Task due', 'Open task'],
};
function item(kind, data) {
  const [category, label, action, required = false] = kinds[kind] || [data.category || 'System', 'Update', 'Open'];
  return { category, label, title: label, action, required, kind, ...data, href: safePath(data.href) };
}

export function buildActivityFeed({ quotes = [], customers = [], jobs = [], activity = [], notifications = [], messages = [], leads = [] } = {}) {
  const quotesById = new Map(quotes.map(x => [x.id, x]));
  const byCustomer = new Map(customers.map(x => [x.id, x]));
  const byJob = new Map(jobs.map(x => [x.id, x]));
  const byLead = new Map(leads.map(x => [String(x.id), x]));
  const byMsg = new Map(messages.map(x => [String(x.id), x]));
  const sentLog = new Map();
  const quoteRows = [];
  const outboundQuoteLogged = new Set();
  for (const a of activity) {
    if (a.type !== 'quote_sent') continue;
    const number = String(a.message || '').match(/^Quote (\S+) sent\b/i)?.[1];
    if (!number) continue;
    const key = `${a.jobId}:${number}`;
    const existing = sentLog.get(key) || [];
    existing.push(a);
    sentLog.set(key, existing);
  }
  for (const q of quotes) {
    if (q.deletedAt || /^test\b/i.test(q.title || '')) continue;
    const { reference, revision } = quoteVersion(q);
    const order = reference ? `${reference} · v${revision}` : `Version ${revision}`;
    const name = byCustomer.get(q.customerId)?.name || q.contactName || 'Customer';
    const base = { titleSuffix: name, detail: order, href: quotePath(q), subject: q.title, quoteId: q.id };
    const put = (kind, at, extra = {}) => {
      if (!ts(at)) return;
      quoteRows.push(item(kind, { ...base, id: `${kind}:${q.id}`, at, ...extra }));
    };
    const logKey = `${q.jobId}:${q.quoteNumber}`;
    const log = (sentLog.get(logKey) || []).find(x => Math.abs(ts(x.createdAt) - ts(q.sentAt)) < 120000);
    if (log) outboundQuoteLogged.add(log.id);
    const localSend = (q.activity || []).find(x => x.type === 'sent' && Math.abs(ts(x.createdAt) - ts(q.sentAt)) < 120000);
    // A public link may be published without emailing it. Do not imply supply-chain or delivery confirmation.
    put(q.sentAt && !log && !localSend && !q.contactEmail ? 'quote_published' : 'quote_sent', q.sentAt,
      { actor: log?.user || localSend?.user });
    put('quote_first_opened', q.firstOpenedAt || q.viewedAt,
      { details: q.viewCount > 1 ? `${q.viewCount} recorded opens · latest ${ts(q.lastViewedAt) ? new Intl.DateTimeFormat('en-AU',{dateStyle:'medium',timeStyle:'short',timeZone:'Australia/Brisbane'}).format(new Date(q.lastViewedAt)) : 'not recorded'}` : '' });
    put('quote_accepted', q.acceptedAt);
    put('quote_declined', q.declinedAt || (q.status === 'Declined' && q.statusChangedAt),
      { body: clean(q.declineReason), required: q.status === 'Declined' });
  }
  const comms = messages.filter(x => !x.customers?.deleted_at && !x.jobs?.deleted_at && !x.web_enquiries?.deleted_at);
  const thread = (m, outbound) => {
    // Match like the Inbox: lead or customer first, then channel+counterparty.
    return m.enquiry_id ? `lead:${m.enquiry_id}` : m.customer_id ? `customer:${m.customer_id}`
      : `${m.channel}:${String(outbound ? m.to_address || '' : m.from_address || '').trim().toLowerCase()}`;
  };
  const replies = new Map();
  for (const m of comms) {
    if (m.direction !== 'outbound' || !['sms', 'email', 'mms'].includes(m.channel)
      || !['sent','delivered','received'].includes(m.status)) continue;
    // An auto reply or a document sent from another workflow is not a staff
    // reply to this thread. Only correlate enquiries through their explicit status.
    if (!m.enquiry_id && !/^(quote|purchase order)\b/i.test(m.subject || '') && (m.customer_id || m.to_address)) {
      const k = thread(m, true);
      replies.set(k, Math.max(replies.get(k) || 0, ts(m.created_at)));
    }
  }
  const inbox = comms.map(m => {
    const inbound = m.direction === 'inbound';
    const channel = { sms: 'SMS', email: 'Email', mms: 'MMS', call: 'Call', note: 'Note' }[m.channel] || 'Message';
    const name = m.customers?.name || byCustomer.get(m.customer_id)?.name || m.web_enquiries?.name || byLead.get(String(m.enquiry_id))?.name || (inbound ? m.from_address : m.to_address) || 'Contact';
    return item(inbound ? 'comm_inbound' : 'comm_outbound', {
      id: `message:${m.id}`, at: m.created_at, channel: m.channel,
      title: inbound ? `Incoming ${channel.toLowerCase() === 'sms' || channel === 'MMS' ? channel : channel.toLowerCase()}` : channel === 'Note' ? 'Note added' : `${channel} sent`,
      titleSuffix: clean(name, 90), detail: m.jobs?.job_number || (m.enquiry_id ? 'Lead conversation' : ''),
      body: clean(m.subject || m.body), required: inbound && ['sms', 'email', 'mms'].includes(m.channel) && (replies.get(thread(m, false)) || 0) <= ts(m.created_at),
      href: `/inbox?message=${encoded(m.id)}`,
    });
  });
  const leadRows = leads.filter(x => !x.deleted_at).map(x => item('web_enquiry', {
    id: `lead:${x.id}`, at: x.created_at, titleSuffix: clean(x.name || 'New contact', 90),
    body: clean([x.interest, x.suburb, x.message].filter(Boolean).join(' · ')),
    detail: clean(x.source || 'Website', 45), leadStatus: x.status || 'new', required: (x.status || 'new') === 'new',
    href: `/inbox?lead=${encoded(x.id)}`,
  }));
  const represented = new Map();
  for (const row of quoteRows) {
    const k = `${row.kind}:${row.quoteId}`;
    represented.set(k, row);
  }
  const notices = notifications.flatMap(n => {
    const type = n.type;
    if (type === 'quote_viewed') return []; // repeat opens are shown on the first-open entry
    const dedupe = n.dedupe_key ?? n.dedupeKey ?? '';
    const path = n.link || '';
    const qid = path.match(/^\/quotes\/([^/?#]+)/)?.[1] || new URLSearchParams(path.split('?')[1] || '').get('quote');
    if ((type === 'comm_inbound' && dedupe.startsWith('comm:') && byMsg.has(dedupe.slice(5))) ||
      (type === 'web_enquiry' && dedupe.startsWith('web_enquiry:') && byLead.has(dedupe.slice(12)))) return [];
    const when = n.created_at || n.createdAt;
    const project = n.job_id || n.jobId;
    // Older quote notices had only job id. Suppress them only when the
    // timestamp/type/project and quote reference identify the canonical event.
    const duplicate = qid ? represented.get(`${type}:${qid}`) : /^quote_/.test(type) && project &&
      quoteRows.find(row => row.kind === type && row.href.startsWith(`/jobs/${encoded(project)}?`) &&
        Math.abs(ts(row.at) - ts(when)) < 60000 && String(n.message || '').includes(row.detail.split(' · ')[0]));
    if (duplicate) return [];
    const deliveryMsg = type === 'comms_undelivered' && dedupe.match(/^(?:comms_undelivered|comms?|undelivered|delivery)[-_:]([^:]+):/i)?.[1];
    const href = deliveryMsg && byMsg.has(deliveryMsg) ? `/inbox?message=${encoded(deliveryMsg)}`
      : path || (type === 'web_enquiry' || type === 'comm_inbound' ? '/inbox' : project ? `/jobs/${encoded(project)}` : '/today');
    return [item(type, { id: `notification:${n.id}`, at: when, title: clean(n.title, 120) || 'Notification',
      body: clean(n.message), href, detail: byJob.get(project)?.jobNumber || '' })];
  });
  const quoteJobsWithSentNear = new Map();
  for (const row of quoteRows) {
    if (!['quote_sent','quote_published'].includes(row.kind)) continue;
    const jobId = quotesById.get(row.quoteId)?.jobId;
    if (!jobId) continue;
    const times = quoteJobsWithSentNear.get(jobId) || [];
    times.push(ts(row.at));
    quoteJobsWithSentNear.set(jobId, times);
  }
  const jobRows = activity.flatMap(a => {
    const job = byJob.get(a.jobId);
    if (!job || outboundQuoteLogged.has(a.id) || a.type?.startsWith('activity_feed_')) return [];
    const duplicateQuoteStatus = a.type === 'status_change' && /^status changed to quoted$/i.test(a.message || '')
      && (quoteJobsWithSentNear.get(a.jobId) || []).some(at => Math.abs(at - ts(a.createdAt)) < 90000);
    const routine = duplicateQuoteStatus || /^(plan scale set|takeoff plan scale set)\b/i.test(a.message || '');
    return [item(a.type, { category: /^quote_/.test(a.type || '') ? 'Quotes' : 'Jobs',
      id: `job:${a.id}`, at: a.createdAt, routine, title: clean(a.message, 180) || 'Project updated',
      titleSuffix: byCustomer.get(job.customerId)?.name, actor: a.user,
      detail: job.jobNumber, href: `/jobs/${encoded(job.id)}`, action: 'Open project' })];
  });
  return [...new Map([...quoteRows, ...inbox, ...leadRows, ...notices, ...jobRows]
    .filter(x => ts(x.at)).map(x => [x.id, x])).values()]
    .sort((a, b) => ts(b.at) - ts(a.at) || a.id.localeCompare(b.id));
}

const isoDay = new Intl.DateTimeFormat('en-CA', { dateStyle: 'short', timeZone: 'Australia/Brisbane' });
const localDayLabel = new Intl.DateTimeFormat('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Australia/Brisbane' });
export const activityTime = new Intl.DateTimeFormat('en-AU', { hour: 'numeric', minute: '2-digit', timeZone: 'Australia/Brisbane' });
export function activityDate(value, now = Date.now()) {
  const d = new Date(value);
  const day = isoDay.format(d);
  return day === isoDay.format(now) ? 'Today' : day === isoDay.format(now - 86400000)
    ? 'Yesterday' : localDayLabel.format(d);
}
