import { Bell, Briefcase, Check, ChevronRight, CircleAlert, Eye, FileText, Inbox, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { activityTime } from '../lib/activityFeed';

const appearance = {
  Quotes: [FileText, 'bg-amber-50 text-amber-700'],
  Inbox: [Inbox, 'bg-violet-50 text-violet-700'],
  Leads: [Sparkles, 'bg-sky-50 text-sky-700'],
  Jobs: [Briefcase, 'bg-slate-100 text-slate-700'],
  System: [Bell, 'bg-slate-100 text-slate-700'],
};
const styles = {
  quote_accepted: [Check, 'bg-emerald-50 text-emerald-700'],
  quote_declined: [CircleAlert, 'bg-rose-50 text-rose-700'],
  comms_undelivered: [CircleAlert, 'bg-rose-50 text-rose-700'],
  quote_first_opened: [Eye, 'bg-sky-50 text-sky-700'],
};
export function ActivityRow({ row, unread, compact, onOpen, children }) {
  const [Icon, colors] = styles[row.kind] || appearance[row.category] || appearance.System;
  return <li className="group">
    <div className={`transition-colors hover:bg-slate-50 ${unread ? 'bg-amber-50/35' : ''}`}>
      <Link to={row.href} onClick={onOpen} className={`grid grid-cols-[auto_minmax(0,1fr)_auto] gap-3 text-left ${compact ? 'px-5 py-3' : 'px-4 py-3.5 sm:px-5'} focus-visible:outline-2 focus-visible:outline-amber-600`}>
        <span className={`mt-0.5 grid h-8 w-8 place-items-center rounded-lg ${colors}`}><Icon size={16} aria-hidden="true" /></span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-slate-900 [overflow-wrap:anywhere]">
            {unread && <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-amber-500" aria-label="Unread" />}
            {row.title}{row.titleSuffix ? ` · ${row.titleSuffix}` : ''}
          </span>
          {(row.detail || row.actor) && <span className="mt-0.5 block text-xs text-slate-600">{[row.detail, row.actor].filter(Boolean).join(' · ')}</span>}
          {!compact && row.body && <span className="mt-1 line-clamp-2 text-sm text-slate-600 [overflow-wrap:anywhere]">{row.body}</span>}
          {!compact && row.details && <span className="mt-1 block text-xs text-slate-500">{row.details}</span>}
        </span>
        <span className="flex flex-col items-end gap-1 whitespace-nowrap text-xs text-slate-500">
          <time dateTime={row.at}>{activityTime.format(new Date(row.at))}</time>
          <span className="flex items-center gap-0.5 text-slate-700">{!compact && row.action}<ChevronRight aria-hidden="true" size={14} /></span>
        </span>
      </Link>
      {children && <div className="flex flex-wrap items-center gap-2 px-4 pb-3 pl-[3.75rem] text-xs sm:px-5 sm:pl-16">{children}</div>}
    </div>
  </li>;
}
