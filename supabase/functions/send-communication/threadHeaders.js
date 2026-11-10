export function threadHeaders(parent, context) {
  if (!parent || parent.channel !== 'email' || parent.direction !== 'inbound') return {};
  if ((parent.job_id || null) !== (context.jobId || null)
    || (parent.customer_id || null) !== (context.customerId || null)
    || (parent.enquiry_id || null) !== (context.enquiryId || null)) throw new Error('Reply does not belong to this conversation');
  const sender = (parent.from_address?.match(/<([^<>]+)>/)?.[1] || parent.from_address || '').trim().toLowerCase();
  if (sender !== String(context.to).trim().toLowerCase()) return {};
  const id = parent.external_id;
  // Provider UUIDs are not RFC Message-IDs. Never insert arbitrary headers.
  if (typeof id !== 'string' || !/^<[^<>\s@]+@[^<>\s@]+>$/.test(id)) return {};
  return { 'In-Reply-To': id, References: id };
}
