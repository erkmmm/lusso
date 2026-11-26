import {customerEmailFields} from './customerEmails.js';

export const projectContactFields = {
  name:'Customer name', phone:'Phone', address:'Billing / contact address',
  siteAddress:'Installation address for this project', email:'Primary email', secondaryEmail:'Additional emails',
};

export function projectContactSnapshot(customer, job) {
  return {
    name:customer?.name || '', phone:customer?.phone || '', address:customer?.address || '',
    siteAddress:job?.siteAddress || customer?.address || '', email:customer?.email || '',
    secondaryEmail:customer?.secondaryEmail || '',
  };
}

export function projectContactChanges(base, edits, current) {
  const fields = Object.keys(projectContactFields).filter(key => edits[key] !== base[key]);
  const conflicts = fields.filter(key => current[key] !== base[key] && current[key] !== edits[key]);
  if (conflicts.length) return {conflicts, customer:{}, job:{}};

  const customer = Object.fromEntries(fields.filter(key => key !== 'siteAddress').map(key => [key, edits[key]]));
  if ('name' in customer && !customer.name.trim()) throw new Error('Enter the customer name.');
  if ('email' in customer || 'secondaryEmail' in customer) {
    Object.assign(customer, customerEmailFields({...current,...customer}));
  }
  return {conflicts, customer, job:fields.includes('siteAddress') ? {siteAddress:edits.siteAddress} : {}};
}
