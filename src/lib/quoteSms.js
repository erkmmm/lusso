// Quote SMS uses Lusso's conversational number, not a broadcast sender.
export function quoteSmsMobile(customer) {
  for (const value of [customer?.mobile, customer?.phone]) {
    const raw = String(value ?? '').trim();
    if (!/^[+\d\s().-]+$/.test(raw)) continue;
    const digits = raw.replace(/\D/g, '');
    if (/^04\d{8}$/.test(digits)) return '+61' + digits.slice(1);
    if (/^614\d{8}$/.test(digits)) return '+' + digits;
    if (/^00614\d{8}$/.test(digits)) return '+' + digits.slice(2);
  }
  return '';
}

export const DEFAULT_QUOTE_DELIVERY_SMS = "Hi {name}, it's {sender} from Lusso. I've emailed your Lusso quote. You can also view it here: {link}\n\nIf you have any questions, please let me know. You can reply to this text or to the quote email.\n\nThanks,\n{sender}";
const TEAM_QUOTE_DELIVERY_SMS = "Hi {name}, this is the Lusso team. We've emailed your Lusso quote. You can also view it here: {link}\n\nIf you have any questions, please let us know. You can reply to this text or to the quote email.\n\nThanks,\nThe Lusso team";

export function quoteSmsTemplateError(template) {
  const value = typeof template === 'string' ? template.trim() : '';
  const tokens = value.match(/\{[^{}]*\}/g) || [];
  if (!value) return 'Enter a message or reset to the default.';
  if (tokens.filter(token => token === '{link}').length !== 1) return 'Include {link} once so the customer can open the quote.';
  const unknown = tokens.find(token => !['{link}', '{name}', '{sender}'].includes(token));
  if (unknown || /[{}]/.test(value.replace(/\{(?:link|name|sender)\}/g, ''))) {
    return 'Use only {name}, {sender} and {link} as placeholders.';
  }
  return '';
}

export function effectiveQuoteSmsTemplate(template) {
  return quoteSmsTemplateError(template) ? DEFAULT_QUOTE_DELIVERY_SMS : template.trim();
}

export function quoteSmsText(customer, salesperson, link, template) {
  const first = String(customer?.name || '').trim().split(/\s+/)[0];
  const sender = String(salesperson || '').trim().split(/\s+/)[0];
  const named = sender && !/^(admin|system|staff|lusso)$/i.test(sender);
  const copy = effectiveQuoteSmsTemplate(template);
  const values = { name: first || 'there', sender: named ? sender : 'the Lusso team', link };
  return (!named && copy === DEFAULT_QUOTE_DELIVERY_SMS ? TEAM_QUOTE_DELIVERY_SMS : copy)
    .replace(/\{(name|sender|link)\}/g, (_, token) => values[token]);
}

export function quoteDeliveryNotice(result, reference) {
  const { customer, unconfirmed, sms } = result;
  const title = `Quote ${reference || ''}`.trim();
  const email = unconfirmed ? `${title}: email submission could not be confirmed.` : `${title} emailed to ${customer.email}.`;
  if (!sms) return email;
  if (sms.status === 'submitted') return `${email} SMS submitted to ${sms.mobile}.`;
  if (sms.status === 'unknown') return `${email} SMS status couldn’t be confirmed. Check Inbox before sending another text.`;
  if (sms.status === 'skipped') return `${email} No SMS sent. ${sms.reason}`;
  return `${email} SMS wasn’t sent. ${sms.reason || 'Check the mobile number or send the link from Inbox.'}`;
}

export function quoteSmsEndpoint(base = import.meta.env?.VITE_SUPABASE_URL) {
  return base ? `${base.replace(/\/$/, '')}/functions/v1/send-communication` : '';
}

export async function submitQuoteSms({ request, endpoint, accessToken, quote, customer, mobile, salesperson, link, template }) {
  if (!endpoint || !accessToken) return { status: 'skipped', reason: 'Sign in again to text the link from Inbox.' };
  try {
    const res = await request(endpoint, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channel: 'sms', customerId: customer.id, jobId: quote.jobId || null, to: mobile,
        body: quoteSmsText(customer, salesperson, link, template),
      }),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.success === true && data?.communication?.external_id) return { status: 'submitted', mobile };
    // The server sends before saving the communication row. A network or
    // database error is therefore NOT proof the SMS failed. Never auto-retry.
    if (res.status >= 400 && res.status < 500 && data?.error) {
      return { status: 'failed', reason: 'Check the mobile number or send the link from Inbox.' };
    }
    return { status: 'unknown' };
  } catch {
    return { status: 'unknown' };
  }
}
