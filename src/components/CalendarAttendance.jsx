import {useEffect,useState} from 'react';
import {useAuth} from '../contexts/AuthContext';
import {useCalendarInvitations} from '../hooks/useCalendarInvitations';
import {supabase} from '../lib/supabase';

const LABELS = {pending:'Awaiting confirmation',accepted:'Accepted',tentative:'Tentative',declined:'Declined'};
export default function CalendarAttendance({event, fallbackNames}) {
  const {user} = useAuth();
  const {rows,error,act} = useCalendarInvitations(user?.id,event.id);
  const [names,setNames] = useState({});
  const [busy,setBusy] = useState(false);
  const [feedback,setFeedback] = useState('');
  useEffect(() => {
    let active = true;
    if (supabase) Promise.resolve(supabase.rpc('calendar_staff_directory')).then(({data}) => {
      if (active && data) setNames(Object.fromEntries(data.map(p => [p.id,p.display_name])));
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  const own = rows.find(r => r.attendee_id === user?.id);
  if (!rows.length && !error && !fallbackNames?.length) return null;
  const respond = async (response) => {
    setBusy(true); setFeedback('');
    const ok = await act(event.id,response);
    setFeedback(ok ? 'Response saved.' : 'Could not save your response. Try again.');
    setBusy(false);
  };
  return <section className="rounded-lg border border-slate-200 p-3" aria-label="Attendee confirmations">
    <h4 className="mb-2 text-sm font-semibold">Attendee confirmations</h4>
    {error && <p className="text-xs text-slate-600">Confirmation status is unavailable.</p>}
    {rows.map(r => <div key={r.attendee_id} className="flex justify-between gap-2 py-1 text-xs">
      <span>{r.attendee_id === user?.id ? 'You' : names[r.attendee_id] || 'Team member'}</span><strong>{LABELS[r.response]}</strong>
    </div>)}
    {fallbackNames?.filter(a => !rows.some(r => r.attendee_id === a.id)).map(a => <div key={a.id} className="flex justify-between gap-2 py-1 text-xs"><span>{names[a.id] || a.name}</span><span>No confirmation shown</span></div>)}
    {own && <div className="mt-2 flex flex-wrap gap-1.5">
      {['accepted','tentative','declined'].map(answer => <button type="button" key={answer} aria-pressed={own.response === answer} disabled={busy} className="min-h-11 rounded-md border border-slate-200 px-3 text-xs font-medium aria-pressed:bg-blue-100" onClick={() => respond(answer)}>{answer === 'accepted' ? 'Accept' : answer === 'declined' ? 'Decline' : 'Tentative'}</button>)}
    </div>}
    {feedback && <p role="status" className="mt-2 text-xs">{feedback}</p>}
  </section>;
}
