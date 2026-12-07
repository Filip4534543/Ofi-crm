import { useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { LogIn } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useSession } from '../session';
import { Button, Field } from '../components/ui';
import InstallAppButton from '../components/InstallAppButton';

function Brand({ subtitle }) {
  return (
    <div className="brand">
      <img src="/icon.svg" alt="" />
      <div>
        <strong>OFI CRM</strong>
        <span>{subtitle}</span>
      </div>
    </div>
  );
}

export function LoginPage() {
  const { session } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (session) return <Navigate to="/" replace />;

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const { error: signError } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    setBusy(false);
    if (signError) setError('Nieprawidłowy email lub hasło.');
  }

  return (
    <main className="auth-screen">
      <div className="card auth-card stack lg">
        <Brand subtitle="Zaloguj się do panelu sprzedaży" />
        <form className="stack" onSubmit={submit}>
          <Field label="Email">
            <input className="input" type="email" autoComplete="username" autoFocus value={email} onChange={(event) => setEmail(event.target.value)} required />
          </Field>
          <Field label="Hasło">
            <input className="input" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
          </Field>
          {error && <p className="error-text">{error}</p>}
          <Button variant="primary" type="submit" block disabled={busy}>
            {busy ? <span className="spinner" aria-hidden="true" /> : <LogIn size={16} aria-hidden="true" />} Zaloguj
          </Button>
        </form>
        <p className="muted small" style={{ textAlign: 'center' }}>Nie pamiętasz hasła? Poproś osobę z zespołu o nowe hasło.</p>
        <InstallAppButton variant="login" />
      </div>
    </main>
  );
}

export function ChangePasswordPage() {
  const { session, profile, setProfile } = useSession();
  const forced = Boolean(profile?.must_change_password);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [name, setName] = useState(profile?.display_name || '');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  if (!session) return <Navigate to="/logowanie" replace />;

  async function submit(event) {
    event.preventDefault();
    if (password.length < 10) {
      setError('Hasło musi mieć co najmniej 10 znaków.');
      return;
    }
    if (password !== again) {
      setError('Hasła nie są takie same.');
      return;
    }
    setError('');
    const { error: updateError } = await supabase.auth.updateUser({ password });
    if (updateError) {
      setError('Nie udało się zmienić hasła.');
      return;
    }
    if (name.trim() && name.trim() !== profile?.display_name) {
      await supabase.from('profiles').update({ display_name: name.trim() }).eq('id', session.user.id);
    }
    const { error: markError } = await supabase.rpc('mark_password_changed');
    if (markError) {
      setError('Hasło zapisane, ale nie udało się odblokować konta.');
      return;
    }
    setProfile({ ...profile, must_change_password: false, display_name: name.trim() || profile?.display_name });
    setDone(true);
  }

  async function logout() {
    await supabase.auth.signOut();
  }

  if (done && !forced) return <Navigate to="/" replace />;
  if (done) return <Navigate to="/" replace />;

  return (
    <main className="auth-screen">
      <form className="card auth-card stack" onSubmit={submit}>
        <Brand subtitle={forced ? 'Pierwsze logowanie' : 'Ustawienia konta'} />
        <div>
          <h2>{forced ? 'Ustaw własne hasło' : 'Zmień hasło'}</h2>
          <p className="muted small" style={{ marginTop: 4 }}>Minimum 10 znaków.</p>
        </div>
        <Field label="Nowe hasło">
          <input className="input" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" required />
        </Field>
        <Field label="Powtórz hasło">
          <input className="input" type="password" value={again} onChange={(event) => setAgain(event.target.value)} autoComplete="new-password" required />
        </Field>
        <Field label="Nazwa wyświetlana">
          <input className="input" value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        {error && <p className="error-text">{error}</p>}
        <Button variant="primary" type="submit" block>Zapisz</Button>
        {forced
          ? <Button variant="ghost" block onClick={logout}>Wyloguj</Button>
          : <Link to="/" className="btn btn-ghost btn-block">Wróć do aplikacji</Link>}
      </form>
    </main>
  );
}

export function AuthGate({ children }) {
  const { session, profile } = useSession();
  const location = useLocation();
  if (session === undefined) return <main className="auth-screen"><span className="spinner muted" style={{ width: 24, height: 24 }} aria-label="Ładowanie" /></main>;
  if (!session) return <Navigate to="/logowanie" replace />;
  if (profile?.must_change_password && location.pathname !== '/zmien-haslo') {
    return <Navigate to="/zmien-haslo" replace />;
  }
  return children;
}
