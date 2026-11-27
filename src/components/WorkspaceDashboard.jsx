import '../styles/workspace-mail.css';
import '../styles/workspace-dashboard.css';

export function DashboardHeader({ title, icon: Icon, subtitle, actions, children }) {
  return <header className="mail-workspace-header workspace-dashboard-header">
    <div className="workspace-dashboard-toolbar">
      <div className="mail-header-title">
        {Icon && <span className="mail-title-icon"><Icon size={18} aria-hidden="true" /></span>}
        <div className="min-w-0">
          <h1>{title}</h1>
          {subtitle && <div className="workspace-dashboard-subtitle">{subtitle}</div>}
        </div>
      </div>
      {actions && <div className="workspace-dashboard-actions">{actions}</div>}
    </div>
    {children}
  </header>;
}

export function DashboardViews({ label, views, value, onChange, fixed = false }) {
  return <nav className="mail-segments workspace-dashboard-views" data-fixed={fixed || undefined} aria-label={label}>
    {views.map(([id, name, Icon]) => (
      <button type="button" key={id} aria-pressed={value === id} onClick={() => onChange(id)}>
        {Icon && <Icon size={14} aria-hidden="true" />}{name}
      </button>
    ))}
  </nav>;
}
