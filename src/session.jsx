import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { supabase } from './lib/supabase';

const SessionContext = createContext(null);
const ToastContext = createContext(null);

export function SessionProvider({ children }) {
  const [session, setSession] = useState(undefined);
  const [profile, setProfile] = useState(null);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) setSession(data.session ?? null);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!session?.user) {
      setProfile(null);
      return undefined;
    }
    let active = true;
    const load = () => {
      supabase.from('profiles').select('*').eq('id', session.user.id).maybeSingle()
        .then(({ data }) => { if (active) setProfile(data); });
    };
    load();
    const onFocus = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [session?.user?.id]);

  const value = useMemo(() => ({ session, profile, setProfile }), [session, profile]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  return useContext(SessionContext);
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const push = (toast) => {
    const id = crypto.randomUUID();
    setToasts((current) => [...current, { id, ...toast }]);
    setTimeout(() => setToasts((current) => current.filter((item) => item.id !== id)), toast.ttl || 5000);
    return id;
  };
  const dismiss = (id) => setToasts((current) => current.filter((item) => item.id !== id));
  return (
    <ToastContext.Provider value={{ push, dismiss }}>
      {children}
      <div className="toasts">
        {toasts.map((toast) => (
          <div className="toast" key={toast.id} role="status">
            <div>{toast.text}</div>
            {toast.action && (
              <button type="button" className="btn btn-ghost" onClick={() => { toast.action.onClick(); dismiss(toast.id); }}>
                {toast.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
