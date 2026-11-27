export const READ_ALL_EVENT = '@activity-read-through';
export const NO_PINS = Object.freeze([]);
export function isActivityUnread(row, individual, readThrough) {
  const at = Date.parse(row.at);
  return !individual.has(row.id) && !(Number.isFinite(at) && at <= readThrough);
}

export function pinTargets(ids) {
  const targets = { messages: [], leads: [], notifications: [] };
  const lookup = { message: 'messages', lead: 'leads', notification: 'notifications' };
  for (const key of ids) {
    const i = key.indexOf(':');
    if (i < 1) continue;
    const prefix = key.slice(0, i);
    const type = Object.hasOwn(lookup, prefix) ? lookup[prefix] : null;
    const sourceId = key.slice(i + 1);
    if (!type || !/^[A-Za-z0-9_-]{1,128}$/.test(sourceId)) continue;
    targets[type].push(sourceId);
  }
  return targets;
}

export function splitPinned(rows, pins) {
  const byId = new Map(rows.map(row => [row.id, row]));
  const allPins = new Set(pins);
  return {
    pinned: pins.map(key => byId.get(key)).filter(Boolean),
    timeline: rows.filter(row => !allPins.has(row.id)),
  };
}

export const activitySubfilters = Object.freeze({
  Quotes: [
    ['sent', 'Sent'], ['opened', 'First opened'], ['accepted', 'Accepted'],
    ['declined', 'Declined'], ['follow-up', 'Follow-ups'],
  ],
  Inbox: [['received', 'Received'], ['sent', 'Sent'], ['issues', 'Delivery issues'], ['calls-notes', 'Calls & notes']],
  Leads: [['new', 'New'], ['contacted', 'Contacted'], ['converted', 'Converted'], ['archived', 'Archived']],
  Jobs: [['created', 'Created'], ['status', 'Status changes'], ['measures', 'Measures'], ['installations', 'Installations'], ['tasks', 'Tasks']],
  System: [['briefings', 'Briefings'], ['other', 'Other alerts']],
});

export function activitySubtype(row) {
  switch (row.category) {
    case 'Quotes':
      return {
        quote_sent: 'sent', quote_published: 'sent', quote_first_opened: 'opened', quote_accepted: 'accepted',
        quote_declined: 'declined', quote_followed_up: 'follow-up', quote_resent: 'follow-up',
      }[row.kind];
    case 'Inbox':
      if (row.kind === 'comms_undelivered') return 'issues';
      if (['call', 'note'].includes(row.channel)) return 'calls-notes';
      return row.kind === 'comm_inbound' ? 'received' : row.kind === 'comm_outbound' ? 'sent' : undefined;
    case 'Leads': return row.leadStatus;
    case 'Jobs':
      if (['job_created', 'created'].includes(row.kind)) return 'created';
      if (row.kind === 'status_change') return 'status';
      if (/^measure/.test(row.kind)) return 'measures';
      if (/^(install|needs_booking)/.test(row.kind)) return 'installations';
      if (/^task_/.test(row.kind)) return 'tasks';
      break;
    case 'System': return row.kind === 'morning_brief' ? 'briefings' : 'other';
  }
}
