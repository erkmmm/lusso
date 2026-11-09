// Keep the existing customer columns so older records and clients remain compatible.
export function splitEmailAddresses(value) {
  return String(value || '').split(/[,;\n]+/).map(email => email.trim()).filter(Boolean);
}

export const isCustomerEmail = value => typeof value === 'string'
  && /^[^@\s,;:<>]+@[^@\s.,;:<>]+\.[^@\s,;:<>]+$/.test(value.trim());

export function customerEmailFields(customer = {}) {
  const primary = String(customer.email || '').trim();
  if (primary && !isCustomerEmail(primary)) throw new Error('Enter one valid primary email address.');
  const additional = splitEmailAddresses(customer.secondaryEmail);
  const invalid = additional.find(email => !isCustomerEmail(email));
  if (invalid) throw new Error(`Check this email address: ${invalid}`);
  if (!primary && additional.length) throw new Error('Enter a primary email address first.');
  const seen = new Set(primary ? [primary.toLowerCase()] : []);
  return {
    email: primary,
    secondaryEmail: additional.filter(email => {
      const key = email.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).join(', '),
  };
}

export function customerQuoteCc(customer = {}) {
  return splitEmailAddresses(customerEmailFields(customer).secondaryEmail);
}

// Display the customer profile's full list without making legacy data prevent rendering.
export function customerEmailAddresses(customer = {}) {
  const seen = new Set();
  return [...splitEmailAddresses(customer.email), ...splitEmailAddresses(customer.secondaryEmail)]
    .filter(email => {
      const key = email.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}
