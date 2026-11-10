export function mergeMessages(previous = [], incoming = []) {
  return [...new Map([...(previous || []), ...incoming].map(m => [m.id, m])).values()]
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
}
export function replyTarget(messages, selectedId, contact = {}) {
  const inbound = messages.filter(m => m.direction === 'inbound' && ['email', 'sms'].includes(m.channel));
  const message = inbound.find(m => m.id === selectedId) || inbound.at(-1);
  const channel = message?.channel || (contact.email ? 'email' : 'sms');
  const raw = message?.from_address || '';
  const address = channel === 'email' ? (raw.match(/<([^<>]+)>/)?.[1] || raw).trim() : raw.trim();
  const subject = message?.subject ? (/^re:\s*/i.test(message.subject) ? message.subject : `Re: ${message.subject}`) : 'Your enquiry with Lusso';
  return { channel, to: address || (channel === 'email' ? contact.email : contact.phone), subject, messageId: message?.id };
}
