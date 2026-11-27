import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { getActivity, getCustomers, getJobs, getNotifications, getQuotes } from '../store/data';
import { buildActivityFeed } from '../lib/activityFeed';
import { NO_PINS, pinTargets, READ_ALL_EVENT } from '../lib/activityPreferences';

const empty = { leads: [], messages: [], notifications: [], action: [], reads: [] };
const local = () => ({ quotes: getQuotes(), customers: getCustomers(), jobs: getJobs(), activity: getActivity() });

export function useActivityFeed({ limit = 80, userId, compact = false, pins = NO_PINS } = {}) {
  const [data, setData] = useState(empty);
  const [base, setBase] = useState(local);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [stateReady, setStateReady] = useState(false);
  const loadRef = useRef(() => {});
  useEffect(() => {
    const sync = () => setBase(local());
    window.addEventListener('lusso:data-changed', sync);
    return () => window.removeEventListener('lusso:data-changed', sync);
  }, []);
  useEffect(() => {
    if (!supabase || !userId) return;
    let dead = false, running = false, queued = false, timer;
    const load = async () => {
      if (dead) return;
      if (running) { queued = true; return; }
      running = true;
      try {
        const take = Math.min(1000, limit);
        const latest = (table, columns) => supabase.from(table).select(columns)
          .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(take);
        const msgColumns = 'id,channel,direction,status,customer_id,job_id,enquiry_id,subject,body,from_address,to_address,created_at,customers!left(name,deleted_at),jobs!left(job_number,deleted_at)';
        const leadColumns = 'id,name,interest,suburb,message,source,status,created_at,deleted_at';
        const noticeColumns = 'id,type,title,message,link,job_id,created_at,dedupe_key';
        const targets = pinTargets(pins);
        const none = () => Promise.resolve({ data: [] });
        const pinned = (table, columns, ids) => ids.length ? supabase.from(table).select(columns).in('id', ids) : none();
        const [msg, lead, notice, action, reads, olderMessages, olderLeads, olderNotices, cutoff] = await Promise.all([
          latest('communications', msgColumns),
          latest('web_enquiries', leadColumns).is('deleted_at', null),
          latest('notifications', noticeColumns).neq('type', 'quote_viewed'),
          compact ? Promise.resolve({ data: [] }) : supabase.from('staff_activity_actions').select('event_id,assignee,assignee_name,handled_at,handled_name').order('updated_at',{ascending:false}).limit(1000),
          compact ? Promise.resolve({ data: [] }) : supabase.from('staff_activity_reads').select('event_id').eq('user_id', userId).order('read_at',{ascending:false}).limit(1000),
          pinned('communications', msgColumns, targets.messages),
          pinned('web_enquiries', leadColumns, targets.leads),
          pinned('notifications', noticeColumns, targets.notifications),
          compact ? none() : supabase.from('staff_activity_reads').select('read_at').eq('user_id', userId).eq('event_id', READ_ALL_EVENT).maybeSingle(),
        ]);
        if (dead) return;
        const failures = [msg.error && 'messages', lead.error && 'leads', notice.error && 'notifications'].filter(Boolean);
        setError(failures.length ? `Couldn’t refresh ${failures.join(', ')}. Showing the latest available activity.` : '');
        if (!compact && !action.error && !reads.error) setStateReady(true);
        const merge = (recent, saved, previous) => [...new Map([...(recent.data ?? previous), ...(saved.data ?? [])].map(row => [row.id, row])).values()];
        setData(prev => ({
          messages: merge(msg, olderMessages, prev.messages),
          leads: merge(lead, olderLeads, prev.leads).filter(row => !row.deleted_at),
          notifications: merge(notice, olderNotices, prev.notifications.length ? prev.notifications : getNotifications()),
          action: action.data ?? prev.action, reads: reads.data ?? prev.reads,
          readThrough: cutoff.error ? prev.readThrough : Date.parse(cutoff.data?.read_at) || 0,
          more: [msg,lead,notice].some(x => x.data?.length === take),
        }));
        setBase(local());
      } catch {
        if (!dead) setError('Couldn’t refresh activity. Check your connection and try again.');
      } finally {
        running = false;
        if (!dead) setLoading(false);
        if (queued && !dead) { queued = false; schedule(); }
      }
    };
    function schedule() { clearTimeout(timer); timer = setTimeout(load, 350); }
    const handleVisible = () => { if (document.visibilityState === 'visible') schedule(); };
    loadRef.current = schedule;
    load();
    const channel = supabase.channel(compact ? 'dashboard-activity' : 'staff-activity-feed');
    for (const table of ['communications', 'web_enquiries', 'notifications', 'quotes', 'activity', ...(!compact ? ['staff_activity_actions', 'staff_activity_reads'] : [])]) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, schedule);
    }
    channel.subscribe();
    const poll = setInterval(handleVisible, 25000);
    document.addEventListener('visibilitychange', handleVisible);
    return () => {
      dead = true;
      loadRef.current = () => {};
      clearTimeout(timer);
      clearInterval(poll);
      document.removeEventListener('visibilitychange', handleVisible);
      supabase.removeChannel(channel);
    };
  }, [limit, userId, compact, pins]);
  const rows = useMemo(() => buildActivityFeed({ ...base, ...data }), [base, data]);
  const actions = useMemo(() => Object.fromEntries(data.action.map(a => [a.event_id, a])), [data.action]);
  const reads = useMemo(() => new Set(data.reads.map(x => x.event_id)), [data.reads]);
  const patchAction = row => setData(prev => ({ ...prev, action: [row, ...prev.action.filter(item => item.event_id !== row.event_id)] }));
  return { rows, actions, reads, readThrough: data.readThrough || 0, patchAction, stateReady, loading, error, more: data.more && limit < 1000, refresh: () => loadRef.current() };
}
