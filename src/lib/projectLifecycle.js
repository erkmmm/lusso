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
