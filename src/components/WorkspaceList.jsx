import { DashboardHeader } from './WorkspaceDashboard';
import '../styles/workspace-list.css';

export default function WorkspaceList({ title, icon, subtitle, actions, views, children, width = 'max-w-6xl' }) {
  return <div className={`workspace-dashboard workspace-list mail-workspace ${width}`}>
    <DashboardHeader title={title} icon={icon} subtitle={subtitle} actions={actions}>{views}</DashboardHeader>
    <div className="workspace-dashboard-body workspace-list-body">{children}</div>
  </div>;
}

export function ListAvatar({ children }) {
  return <span className="workspace-list-avatar" aria-hidden="true">{children}</span>;
}

export function ImportBatchRows({ batches, formatDate, showType = false }) {
  return <div className="workspace-list-inner">
    {batches.map(batch => (
      <div key={(batch.importType || '') + ':' + batch.id} className="workspace-list-row-main">
        <ListAvatar>↑</ListAvatar>
        <div className="min-w-0 flex-1">
          <span className="workspace-list-title">{batch.fileName || 'Unnamed import'}</span>
          <span className="workspace-list-meta">
            {[showType && batch.importType, showType && (batch.uploadedBy || 'Admin'), formatDate(batch.completedAt || batch.createdAt)].filter(Boolean).join(' · ')}
          </span>
          <span className="workspace-list-meta">{batch.status} · {batch.totalRows || 0} rows</span>
          <span className="workspace-list-meta">
            {batch.importedCount || 0} imported · {batch.updatedCount || 0} updated · {batch.duplicateCount || 0} duplicates · {batch.errorCount || 0} errors
            {showType && (' · ' + (batch.skippedCount || 0) + ' skipped')}
          </span>
        </div>
      </div>
    ))}
  </div>;
}
