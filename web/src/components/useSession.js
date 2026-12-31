import { useEffect, useState, useCallback } from 'react';
import { api, getJwt, setJwt } from '../api.js';

export function useSession() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);

  const refresh = useCallback(async () => {
    if (!getJwt()) { setUser(null); setChecking(false); return null; }
    try {
      const d = await api('/api/auth/me');
      setUser(d.user);
      return d.user;
    } catch {
      setUser(null);
      return null;
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const onLogout = () => setUser(null);
    window.addEventListener('auth:logout', onLogout);
    return () => window.removeEventListener('auth:logout', onLogout);
  }, [refresh]);

  const logout = useCallback(() => {
    setJwt('');
    setUser(null);
    window.dispatchEvent(new Event('auth:logout'));
  }, []);

  return { user, checking, refresh, logout, setUser };
}
