import {useCallback, useEffect, useState} from 'react';
import {useAuth} from '../contexts/AuthContext';
import {useProfile} from '../contexts/UserProfileContext';
import {xeroGetAccounts} from '../lib/xero';

export function useXeroAccounts(enabled = true) {
  const {user} = useAuth();
  const {isAccountManager} = useProfile();
  const allowed = enabled && isAccountManager && !!user?.id;
  const key = user?.id;
  const [state, setState] = useState({key: null, revision: -1, data: null, error: ''});
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  useEffect(() => {
    if (!allowed) return;
    let current = true;
    xeroGetAccounts(key, revision > 0).then(data => {
      if (current) setState({key, revision, data, error: ''});
    }).catch(error => {
      if (current) setState({key, revision, data: null, error: error.message || 'Could not load accounts.'});
    });
    return () => {current = false;};
  }, [allowed, key, revision]);
  const current = allowed && state.key === key && state.revision === revision;
  return {data: current ? state.data : null, error: current ? state.error : '', loading: allowed && !current, allowed, refresh};
}
