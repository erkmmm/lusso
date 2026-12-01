import {useCallback,useEffect,useState,useId} from 'react';
import {supabase} from '../lib/supabase';

export function useCalendarInvitations(userId, eventId = null) {
  const subscriptionId = useId();
  const [rows, setRows] = useState([]);
  const [error, setError] = useState(false);
  const load = useCallback(async () => {
    if (!supabase || !userId) return null;
    const query = supabase.from('calendar_invitations')
      .select('event_id,attendee_id,title,starts_at,response,created_at,read_at,responded_at');
    return eventId ? query.eq('event_id', eventId) : query.eq('attendee_id', userId).order('created_at', {ascending:false}).limit(60);
  }, [userId,eventId]);
  useEffect(() => {
    if (!supabase || !userId) return;
    let active = true, generation = 0;
    const refresh = async () => {
      const sequence = ++generation;
      try {
        const result = await load();
        if (!active || sequence !== generation) return;
        setError(Boolean(result?.error));
        if (!result?.error) setRows(result?.data || []);
      } catch { if (active && sequence === generation) setError(true); }
    };
    refresh();
    const channel = supabase.channel(`calendar-rsvp:${userId}:${eventId || 'self'}:${subscriptionId}`)
      .on('postgres_changes',{event:'*',schema:'public',table:'calendar_invitations',
        filter: eventId ? `event_id=eq.${eventId}` : `attendee_id=eq.${userId}`},refresh)
      .subscribe();
    const onFocus = () => { if (!document.hidden) refresh(); };
    const fallback = window.setInterval(onFocus, 45000);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    window.addEventListener('lusso:calendar-rsvp', refresh);
    return () => {
      active = false;
      window.clearInterval(fallback);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      window.removeEventListener('lusso:calendar-rsvp',refresh);
      supabase.removeChannel(channel);
    };
  }, [load,userId,eventId,subscriptionId]);
  const act = async (id, response = null) => {
    if (!supabase || !userId) return false;
    try {
      const result = await supabase.rpc('calendar_invitation_action',{p_event:id,p_response:response});
      if (result.error || !result.data) return false;
      window.dispatchEvent(new Event('lusso:calendar-rsvp'));
      return true;
    } catch { return false; }
  };
  return {rows: !userId ? [] : rows.filter(row => eventId ? row.event_id === eventId : row.attendee_id === userId), error, act};
}
