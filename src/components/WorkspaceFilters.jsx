import { useEffect, useId, useRef, useState } from 'react';
import { Check, ListFilter } from 'lucide-react';
import '../styles/workspace-mail.css';

export function WorkspaceFilters({ label = 'Filter', icon: Icon = ListFilter, activeLabel = 'Filter active', header = false, children, active }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const button = useRef(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const initial = ref.current?.querySelector('[data-workspace-initial-focus]');
    const selected = ref.current?.querySelector('.mail-filter-option[aria-pressed="true"]');
    (initial || selected || ref.current?.querySelector('.mail-filter-option'))?.focus({ preventScroll: true });
    const dismiss = event => { if (!ref.current?.contains(event.target)) setOpen(false); };
    const escape = event => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
        button.current?.focus();
      }
    };
    const focusOutside = event => { if (!ref.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', focusOutside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', focusOutside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  const close = () => setOpen(false);
  return <div ref={ref} className={header ? "mail-filter-anchor mail-filter-anchor-header" : "mail-filter-anchor"}>
    <button ref={button} type="button" className="mail-header-button" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => setOpen(x => !x)}>
      <Icon size={17} aria-hidden="true" /><span>{label}</span>
      {active && <i className="mail-filter-dot" role="img" aria-label={activeLabel} />}
    </button>
    {open && <div id={id} role="group" aria-label={label === "Filter" ? "Filter options" : label} className="mail-filter-popover">{children(close)}</div>}
  </div>;
}

export function WorkspaceFilterOption({ icon: Icon, label, selected, onClick }) {
  return <button type="button" className="mail-filter-option" aria-pressed={!!selected} onClick={onClick}>
    {Icon && <Icon size={17} aria-hidden="true" />}<span>{label}</span>
    {selected && <Check size={16} className="mail-filter-check" aria-hidden="true" />}
  </button>;
}
