import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { getCustomer, getCustomers, getJobs } from '../store/data';
import { loadCustomerConversation } from '../lib/customerConversation';

export function useCustomerConversation(customerId) {
  const [state, setState] = useState(null);
  useEffect(() => {
    if (!customerId || !supabase) return;
    let cancelled = false, busy = false;
    const load = async () => {
      if (cancelled || busy) return;
      const customer = getCustomer(customerId);
      if (!customer) return;
      busy = true;
      try {
        const rows = await loadCustomerConversation(supabase, { customer, customers: getCustomers(), jobs: getJobs() });
        if (!cancelled) setState({ id: customerId, rows });
      } catch {
        if (!cancelled) setState(prev => ({ id: customerId, rows: prev?.id === customerId ? prev.rows : null, error: 'Couldn’t load the complete conversation. Try refreshing.' }));
      } finally { busy = false; }
    };
    load();
    const tick = () => { if (document.visibilityState === 'visible') load(); };
    const t = setInterval(tick, 20000);
    document.addEventListener('visibilitychange', tick);
    return () => { cancelled = true; clearInterval(t); document.removeEventListener('visibilitychange', tick); };
  }, [customerId]);
  return state?.id === customerId ? state : null;
}
