import { mergeMessages } from './conversation.js';
import { splitEmailAddresses } from './customerEmails.js';

const id = value => value == null ? '' : String(value);
export const conversationEmail = value => {
  const email = String(value || '').trim().toLowerCase();
  return email && !email.endsWith('@lusso.com.au') ? email : '';
};
export const conversationPhone = value => {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length >= 9 ? digits.slice(-9) : '';
};
const name = value => String(value || '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();
const addresses = customer => [...new Set([customer.email, ...splitEmailAddresses(customer.secondaryEmail)].map(conversationEmail).filter(Boolean))];
export function leadIdentityKey(lead) {
  return `web:${conversationEmail(lead.email) || conversationPhone(lead.phone) || lead.id}`;
}

export function leadOwners(customers, jobs, leads, messages) {
  const byId = new Map(customers.map(c => [id(c.id), c]));
  const byEmail = new Map();
  const jobsById = new Map(jobs.map(j => [id(j.id), id(j.customerId)]));
  for (const c of customers) for (const email of addresses(c)) {
    byEmail.set(email, [...(byEmail.get(email) || []), c]);
  }
  const owners = new Map();
  for (const m of messages || []) {
    if (!m.enquiry_id) continue;
    const key = id(m.enquiry_id);
    const set = owners.get(key) || new Set();
    [id(m.customer_id), id(m.jobs?.customer_id) || jobsById.get(id(m.job_id))].filter(Boolean).forEach(x => set.add(x));
    if (set.size) owners.set(key, set);
  }
  const result = new Map();
  for (const lead of leads || []) {
    if (lead.deleted_at) continue;
    const explicit = owners.get(id(lead.id));
    if (explicit?.size) {
      if (explicit.size === 1) {
        const customer = byId.get([...explicit][0]);
        if (customer) result.set(id(lead.id), customer);
      }
      continue; // conflicting explicit owners must never be joined by guesswork
    }
    const phone = conversationPhone(lead.phone);
    const leadName = name(lead.name);
    const matches = (byEmail.get(conversationEmail(lead.email)) || []).filter(c =>
      (phone && phone === conversationPhone(c.phone)) || (leadName && leadName === name(c.name)));
    if (matches.length === 1) result.set(id(lead.id), matches[0]);
  }
  return result;
}

export function enquiryMessage(lead, customer, first = false) {
  return {
    id: `enq-${lead.id}`, enquiry_id: lead.id, customer_id: customer?.id ?? null,
    job_id: null, channel: 'web', direction: 'inbound', from_address: lead.name || customer?.name,
    subject: first ? 'Initial web enquiry' : 'Web enquiry',
    body: lead.message?.trim() || (lead.interest ? `Enquiry about ${lead.interest}` : 'New website enquiry'),
    created_at: lead.created_at, read_at: lead.created_at, synthetic: true,
    customers: customer ? { name: customer.name, phone: customer.phone, email: customer.email } : null,
  };
}

export function replyScope(messages, target, channel, defaults = {}) {
  const parent = channel === target.channel && messages.find(m => m.id === target.messageId && !m.synthetic);
  if (!parent) return { jobId: defaults.jobId ?? null, customerId: defaults.customerId ?? null, enquiryId: defaults.enquiryId ?? null };
  // Routing metadata is distinct from a display-only customer inferred for a job/lead.
  return { jobId: parent.job_id ?? null,
    customerId: ('originalCustomerId' in parent ? parent.originalCustomerId : parent.customer_id) ?? null,
    enquiryId: parent.enquiry_id ?? null, replyToId: parent.id };
}

const fields = '*,jobs!left(job_number,deleted_at,customer_id),customers!left(name,phone,email,deleted_at)';
const chunks = (values, size = 60) => Array.from({ length: Math.ceil(values.length / size) }, (_, i) => values.slice(i * size, (i + 1) * size));
async function pages(query) {
  const out = [];
  for (let offset = 0; ; offset += 400) {
    const { data, error } = await query().range(offset, offset + 399);
    if (error) throw error;
    out.push(...(data || []));
    if ((data || []).length < 400) return out;
  }
}
const pattern = value => value.replace(/[\\%_*]/g, '\\$&');
export async function loadCustomerConversation(db, { customer, customers, jobs }) {
  const customerId = id(customer.id);
  const ownJobs = jobs.filter(j => id(j.customerId) === customerId).map(j => id(j.id));
  const comms = () => db.from('communications').select(fields).order('created_at').order('id');
  const leadQuery = () => db.from('web_enquiries').select('id,name,email,phone,message,interest,created_at,deleted_at').is('deleted_at',null).order('created_at').order('id');
  const [waves, emailCandidates] = await Promise.all([
    Promise.all([
      pages(() => comms().eq('customer_id', customerId)),
      ...chunks(ownJobs).map(ids => pages(() => comms().in('job_id', ids).is('customer_id', null))),
    ]),
    Promise.all(addresses(customer).map(email => pages(() => leadQuery().ilike('email', pattern(email))))),
  ]);
  const direct = mergeMessages([], waves.flat()).filter(m => !m.customers?.deleted_at && !m.jobs?.deleted_at
    && (!m.jobs?.customer_id || id(m.jobs.customer_id) === customerId));
  const referencedIds = [...new Set(direct.map(m => id(m.enquiry_id)).filter(Boolean))];
  const moreLeads = await Promise.all(chunks(referencedIds).map(ids => pages(() => leadQuery().in('id',ids))));
  const candidates = mergeMessages([], [...emailCandidates.flat(), ...moreLeads.flat()]);
  const candidateIds = candidates.map(l => id(l.id));
  const byEnquiry = (await Promise.all(chunks(candidateIds).map(ids => pages(() => comms().in('enquiry_id', ids))))).flat();
  // Read the whole prospective lead thread before assigning it, not just the
  // rows that happen to belong to the customer being viewed.
  const ownership = leadOwners(customers, jobs, candidates, [...direct, ...byEnquiry]);
  const related = candidates.filter(l => id(ownership.get(id(l.id))?.id) === customerId);
  const relatedIds = new Set(related.map(l => id(l.id)));
  const extras = byEnquiry.filter(m => relatedIds.has(id(m.enquiry_id)) && !m.customers?.deleted_at && !m.jobs?.deleted_at
    && (!m.customer_id || id(m.customer_id) === customerId)
    && (!m.jobs?.customer_id || id(m.jobs.customer_id) === customerId));
  return mergeMessages(direct, [...extras, ...related.map((l,i) => enquiryMessage(l,customer,i===0))]);
}
