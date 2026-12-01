import { Search, X } from 'lucide-react';
import { WorkspaceFilters } from './WorkspaceFilters';

export function HeaderSearch({ label, placeholder, value, onChange }) {
  return <label className="mail-header-search workspace-header-search">
    <Search size={16} aria-hidden="true" />
    <input type="search" aria-label={label} placeholder={placeholder || label + '…'} value={value}
      onChange={event => onChange(event.target.value)} />
    {value && <button type="button" aria-label={'Clear ' + label.toLowerCase()} onClick={() => onChange('')}>
      <X size={16} aria-hidden="true" />
    </button>}
  </label>;
}

export function HeaderFilterSelect({ label, value, onChange, children, first = false }) {
  return <label className="workspace-filter-field">
    <span>{label}</span>
    <select aria-label={label} value={value} onChange={event => onChange(event.target.value)}
      data-workspace-initial-focus={first || undefined}>{children}</select>
  </label>;
}

export function HeaderFilters({ label, icon, active, children, reset }) {
  return <WorkspaceFilters header label={label} icon={icon} active={active}>{close => <>
    <div className="workspace-filter-fields">{children}</div>
    <div className="workspace-filter-footer">
      {reset && <button type="button" className="mail-filter-option" onClick={reset}>Reset filters</button>}
      <button type="button" className="mail-filter-option" onClick={close}>Done</button>
    </div>
  </>}</WorkspaceFilters>;
}
