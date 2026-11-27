import { ChevronRight } from 'lucide-react';
import { Sparkline } from './DashboardCharts';
import { useDashPrivacy } from './PrivacyFig';

export default function DashboardStatCard({ icon: Icon, label, value, raw, format, valueTitle, delta, caption, footer, spark, sparkColor = 'var(--brand-500)', onClick, delay = 0 }) {
  const privateMode = useDashPrivacy();
  return (
    <button type="button" onClick={onClick}
      style={{ animationDelay: `${delay}ms` }}
      className="dash-mail-stat text-left"
    >
      <span className="dash-mail-stat-icon"><Icon size={17} aria-hidden="true" /></span>
      <span className="dash-mail-stat-label">
        <span className="dash-mail-stat-title">{label}</span>
        {!privateMode && caption && <span className="dash-mail-stat-caption">{caption}</span>}
      </span>
      <span className="dash-mail-stat-number">
        <span className="dash-mail-value" title={privateMode ? undefined : valueTitle}>
          {privateMode ? <span className="dash-mail-mask" aria-label="Figure hidden">••••</span>
            : raw !== undefined ? (format ? format(raw) : raw) : value}
        </span>
        {!privateMode && delta && <span className="dash-mail-stat-delta">{delta}</span>}
      </span>
      <ChevronRight size={15} className="dash-mail-stat-chevron" aria-hidden="true" />
      {!privateMode && footer && <div className="dash-mail-stat-extra">{footer}</div>}
      {!privateMode && spark && spark.length > 1 && <div className="dash-mail-stat-extra">
        <Sparkline values={spark} color={sparkColor} height={32} />
      </div>}
    </button>
  );
}
