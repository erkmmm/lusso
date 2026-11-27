import { ArrowRight, Check, CircleAlert, Eye, Pin, PinOff } from 'lucide-react';
import { Link } from 'react-router-dom';
import { activityTime } from '../lib/activityFeed';
import { categoryIcons } from '../lib/activityIcons';

const appearance = {
  Quotes: [categoryIcons.Quotes, 'bg-amber-50 text-amber-800'],
  Inbox: [categoryIcons.Inbox, 'bg-violet-50 text-violet-800'],
  Leads: [categoryIcons.Leads, 'bg-sky-50 text-sky-800'],
  Jobs: [categoryIcons.Jobs, 'bg-slate-100 text-slate-700'],
  System: [categoryIcons.System, 'bg-slate-100 text-slate-700'],
};
const styles = {
  quote_accepted: [Check, 'bg-emerald-50 text-emerald-800'],
  quote_declined: [CircleAlert, 'bg-rose-50 text-rose-800'],
  comms_undelivered: [CircleAlert, 'bg-rose-50 text-rose-800'],
  quote_first_opened: [Eye, 'bg-sky-50 text-sky-800'],
};

export function ActivityRow({ row, unread, compact, onOpen, mailList, pinned, onPin, children }) {
  const [Icon, colors] = styles[row.kind] || appearance[row.category] || appearance.System;
  const person = row.titleSuffix;
  const event = person ? row.title : row.label === 'Update' ? row.category === 'Jobs' ? 'Project update' : 'Notification' : row.label;
  const headline = person || row.title;
  const summary = person && row.label === 'Update' ? row.title : row.body;
  const meta = [row.detail, row.actor].filter(Boolean).join(' · ');
  if (mailList) return <li className="mail-activity-entry relative">
    <Link to={row.href} onClick={onOpen} className={`flex items-start gap-3 px-3 py-2.5 focus-visible:outline-2 focus-visible:outline-sky-700 sm:px-4 ${onPin ? 'pr-12 sm:pr-12' : ''}`}>
      <span className={`relative mt-0.5 grid size-9 shrink-0 place-items-center rounded-full ${colors}`}>
        <Icon size={17} aria-hidden="true" />
        {unread && <span className="mail-inbox-unread" role="img" aria-label="Unread" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className={`min-w-0 flex-1 truncate text-sm text-slate-950 ${unread ? 'font-bold' : 'font-semibold'}`}>{headline}</span>
          <time dateTime={row.at} className="shrink-0 whitespace-nowrap text-[11px] text-slate-600">{activityTime.format(new Date(row.at))}</time>
        </span>
        {person && <span className="mt-0.5 block truncate text-[13px] text-slate-800">{row.title}</span>}
        {(meta || (row.body && row.body !== row.title)) && <span className="mt-0.5 line-clamp-1 text-xs leading-5 text-slate-600">{[meta, row.body && row.body !== row.title ? row.body : null].filter(Boolean).join(' · ')}</span>}
        <span className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-sky-800">{row.action} <ArrowRight size={12} aria-hidden="true" /></span>
      </span>
    </Link>
    {onPin && <button type="button" onClick={onPin} aria-pressed={!!pinned} title={pinned ? 'Unpin activity' : 'Pin activity'}
      aria-label={`${pinned ? 'Unpin' : 'Pin'} ${row.title}${person ? ` for ${person}` : ''}`}
      className={`absolute right-1 top-1 grid size-10 place-items-center rounded-lg focus-visible:outline-2 focus-visible:outline-sky-700 ${pinned ? 'text-sky-800' : 'text-slate-500 hover:bg-sky-50'}`}>
      {pinned ? <PinOff size={15} aria-hidden="true" /> : <Pin size={15} aria-hidden="true" />}
    </button>}
    {row.details && <details className="ml-[3.75rem] mr-3 pb-1.5 text-xs text-slate-600 sm:ml-16">
      <summary className="w-fit cursor-pointer font-medium">View details</summary><p className="pt-1">{row.details}</p>
    </details>}
    {children && <div className="ml-[3.75rem] mr-3 flex flex-wrap items-center gap-2 pb-2 text-xs empty:hidden sm:ml-16">{children}</div>}
  </li>;
  return <li className="relative rounded-xl border border-slate-200 bg-white shadow-xs transition-colors hover:border-slate-300">
    <Link to={row.href} onClick={onOpen} className={`block rounded-xl ${compact ? 'p-2.5' : 'p-3 sm:px-4'} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600`}>
      <div className="flex min-w-0 items-start justify-between gap-2" style={onPin ? { paddingRight: 36 } : undefined}>
        <span className={`inline-flex min-w-0 items-center gap-1 rounded-md px-1.5 py-1 text-[11px] leading-tight font-semibold ${colors}`}>
          <Icon size={12} aria-hidden="true" className="shrink-0" />
          <span className="line-clamp-2 [overflow-wrap:anywhere]">{person && row.label === 'Update' ? 'Project update' : event}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5 pt-1 text-xs text-slate-600">
          {unread && <span className="h-1.5 w-1.5 rounded-full bg-amber-600" role="img" aria-label="Unread" />}
          <time dateTime={row.at}>{activityTime.format(new Date(row.at))}</time>
        </span>
      </div>
      <div className="mt-1.5 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-[15px] font-semibold leading-snug text-slate-950 [overflow-wrap:anywhere]">{headline}</span>
        {meta && <span className="text-xs text-slate-600 [overflow-wrap:anywhere]">{meta}</span>}
      </div>
      {summary && <p className={`mt-1 text-sm text-slate-600 [overflow-wrap:anywhere] ${row.kind === 'quote_declined' ? 'line-clamp-2' : 'line-clamp-1'}`}>{summary}</p>}
      <span className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-slate-800">
        {row.action} <ArrowRight size={13} aria-hidden="true" />
      </span>
    </Link>
    {onPin && <button type="button" onClick={onPin} aria-pressed={!!pinned}
      title={pinned ? 'Unpin activity' : 'Pin activity'}
      aria-label={`${pinned ? 'Unpin' : 'Pin'} ${row.title}${person ? ` for ${person}` : ''}`}
      className={`absolute right-1.5 top-1.5 grid size-9 place-items-center rounded-lg outline-offset-0 focus-visible:outline-2 focus-visible:outline-amber-600 ${pinned ? 'bg-amber-50 text-amber-800 hover:bg-amber-100' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'}`}>
      {pinned ? <PinOff size={16} aria-hidden="true" /> : <Pin size={16} aria-hidden="true" />}
    </button>}
    {!compact && row.details && <details className="mx-3 mb-2 text-xs text-slate-600 sm:mx-4">
      <summary className="w-fit cursor-pointer py-1 font-medium">View details</summary>
      <p className="pb-1">{row.details}</p>
    </details>}
    {children && <div className="flex flex-wrap items-center gap-2 px-3 pb-2.5 text-xs empty:hidden sm:px-4">{children}</div>}
  </li>;
}
