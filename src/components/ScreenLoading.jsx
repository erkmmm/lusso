import { useEffect, useState } from 'react';
import { LONG_SCREEN_WAIT_MS, screenLoadingCopy } from '../lib/screenLoading';
import '../styles/screen-loading.css';

export default function ScreenLoading(props) {
  return <ScreenLoadingForDestination key={props.destination} {...props} />;
}

function ScreenLoadingForDestination({ fullPage = false, stage = false, compact = false, destination, status, className = '' }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (status) return;
    const timer = window.setTimeout(() => setSlow(true), LONG_SCREEN_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [status]);
  const copy = screenLoadingCopy({ destination, status, slow });
  return <div role="status" aria-atomic="true" className={`lusso-loading ${fullPage ? 'min-h-screen' : stage ? 'lusso-loading-stage' : compact ? '' : 'min-h-48'} ${className}`}>
    <svg width={compact ? 22 : 30} height={compact ? 22 : 30} viewBox="0 0 32 32" fill="none" aria-hidden="true" className="lusso-loading-art">
      <g className="lusso-load-blinds">
        <path d="M5 6h22" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        {[10, 16, 22].map(y => <rect key={y} x="6" y={y} width="20" height="3.5" rx="1.4" fill="currentColor" />)}
      </g>
      <g className="lusso-load-curtain">
        <path d="M4 6h24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <path className="lusso-load-curtain-left" d="M5 8h11v17c-5-2-7 2-11 1V8Z" fill="currentColor" />
        <path className="lusso-load-curtain-right" d="M16 8h11v18c-4 1-6-3-11-1V8Z" fill="currentColor" opacity=".72" />
      </g>
      <g className="lusso-load-roller">
        <rect x="5" y="5" width="22" height="4" rx="2" fill="currentColor" />
        <g className="lusso-load-roller-fabric">
          <rect x="7" y="9" width="18" height="16" fill="currentColor" opacity=".56" />
          <path d="M7 25h18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </g>
      </g>
    </svg>
    <span className="lusso-loading-copy" aria-hidden="true">
      <span className="lusso-loading-title">{copy.title}</span>
      {copy.detail && <span className="lusso-loading-detail">{copy.detail}</span>}
    </span>
    <span className="sr-only">{copy.announcement}</span>
  </div>;
}
