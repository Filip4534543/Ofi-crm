import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { Copy, KeyRound, UserPlus } from 'lucide-react';
import { initials, relativeTime } from '../lib/format';
import { useSession } from '../session';
import { Avatar, Button, Dialog, Field, PageHeader, Skeleton } from '../components/ui';

export default function TeamPage() {
  const { session, profile, setProfile } = useSession();
  const [people, setPeople] = useState(null);
  const [adding, setAdding] = useState(false);
  const [credentials, setCredentials] = useState(null);
  const [name, setName] = useState(profile?.display_name || '');

  async function load() {
    const { data } = await supabase.from('profiles').select('*').order('created_at');
    setPeople(data || []);
  }
  useEffect(() => { load(); }, []);

  async function saveName() {
    await supabase.from('profiles').update({ display_name: name.trim() }).eq('id', session.user.id);
    setProfile({ ...profile, display_name: name.trim() });
  }

  async function reset(person) {
    if (!window.confirm(`Wygenerować nowe hasło dla ${person.display_name}? Obecne przestanie działać.`)) return;
    const { data, error } = await supabase.functions.invoke('create-user', { body: { action: 'reset_password', user_id: person.id } });
    if (!error && data?.password) setCredentials({ email: person.email, password: data.password });
  }

  const names = Object.fromEntries((people || []).map((person) => [person.id, person.display_name]));

  return (
    <div className="stack lg">
      <PageHeader title="Zespół" subtitle={people ? `${people.length} ${people.length === 1 ? 'osoba' : 'osób'} w zespole` : undefined}>
        <Button variant="primary" onClick={() => setAdding(true)}><UserPlus size={16} aria-hidden="true" /> Dodaj użytkownika</Button>
      </PageHeader>
      <div className="card list-item">
        <Avatar text={initials(name, profile?.email)} />
        <Field label="Twoja nazwa wyświetlana" className="grow">
          <input className="input" value={name} onChange={(event) => setName(event.target.value)} onBlur={saveName} />
        </Field>
      </div>
      {people === null ? <Skeleton lines={3} block /> : (
        <div className="card flush list-rows">
          {people.map((person) => (
            <article className="list-item" key={person.id}>
              <Avatar text={initials(person.display_name, person.email)} />
              <div className="grow">
                <div className="row" style={{ gap: 6 }}>
                  <strong>{person.display_name}</strong>
                  {person.id === session.user.id && <span className="badge blue">Ty</span>}
                  {person.must_change_password && <span className="badge amber">Czeka na zmianę hasła</span>}
                </div>
                <p className="muted small" style={{ marginTop: 2 }}>{person.email}</p>
                <p className="muted small">Od {relativeTime(person.created_at)} · dodał(a) {names[person.created_by] || '—'}</p>
              </div>
              {person.id !== session.user.id && (
                <Button size="sm" onClick={() => reset(person)}><KeyRound size={14} aria-hidden="true" /> Nowe hasło</Button>
              )}
            </article>
          ))}
        </div>
      )}
      {adding && <AddUser onClose={() => setAdding(false)} onCreated={(value) => { setAdding(false); setCredentials(value); load(); }} />}
      {credentials && <CredentialCard credentials={credentials} onClose={() => setCredentials(null)} />}
    </div>
  );
}

function AddUser({ onClose, onCreated }) {
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    const { data, error: invokeError } = await supabase.functions.invoke('create-user', {
      body: { action: 'create', email, display_name: displayName },
    });
    if (invokeError || data?.error) {
      setError(data?.error || 'Nie udało się dodać użytkownika.');
      return;
    }
    onCreated({ email: data.user.email, password: data.password, display_name: data.user.display_name });
  }
  return (
    <Dialog title="Dodaj użytkownika" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <Field label="Email"><input className="input" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></Field>
        <Field label="Nazwa wyświetlana"><input className="input" value={displayName} onChange={(event) => setDisplayName(event.target.value)} /></Field>
        {error && <p className="error-text">{error}</p>}
        <div className="row end">
          <Button variant="ghost" onClick={onClose}>Anuluj</Button>
          <Button variant="primary" type="submit">Utwórz konto</Button>
        </div>
      </form>
    </Dialog>
  );
}

function CredentialCard({ credentials, onClose }) {
  const [copied, setCopied] = useState(false);
  const text = `Konto w OFI CRM: ${window.location.origin} · login: ${credentials.email} · hasło: ${credentials.password} · przy pierwszym logowaniu ustawisz własne hasło`;
  return (
    <Dialog title="Dane logowania" onClose={onClose}>
      <div className="stack">
        <div className="secret stack" style={{ gap: 6 }}>
          <span className="muted small">{credentials.email}</span>
          <span className="mono">{credentials.password}</span>
          <span className="muted small">{window.location.origin}</span>
        </div>
        <Button variant="primary" block onClick={async () => { await navigator.clipboard.writeText(text); setCopied(true); }}>
          <Copy size={16} aria-hidden="true" /> {copied ? 'Skopiowano!' : 'Kopiuj dane logowania'}
        </Button>
        <p className="error-text">Hasło jest widoczne tylko teraz. Po zamknięciu okna trzeba będzie wygenerować nowe.</p>
      </div>
    </Dialog>
  );
}
