import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { CalendarCheck, Check, CheckCheck, ChevronRight, Hand, Inbox, Info, Lightbulb, Send, Trophy, Wallet } from 'lucide-react';
import { formatMoney, initials, rangeBounds, relativeTime } from '../lib/format';
import { useSession } from '../session';
import { Avatar, Button, EmptyState, PageHeader, Skeleton } from '../components/ui';

const KIND_ICON = { tip: Lightbulb, info: Info, win: Trophy };
const KIND_TONE = { tip: 'tone-amber', info: 'tone-blue', win: 'tone-green' };

const RANGES = [
  { id: 'today', label: 'Dziś' },
  { id: '7', label: '7 dni' },
  { id: '30', label: '30 dni' },
  { id: 'month', label: 'Ten miesiąc' },
];

const CHIPS = [
  { kind: 'tip', text: 'Spróbuj tego: ' },
  { kind: 'info', text: 'Umówiłem spotkanie z ' },
  { kind: 'win', text: 'Wygrana! ' },
];

export default function StartPage() {
  const { session, profile } = useSession();
  const [body, setBody] = useState('');
  const [kind, setKind] = useState('info');
  const [incoming, setIncoming] = useState(null);
  const [sent, setSent] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [range, setRange] = useState('7');
  const [stats, setStats] = useState(null);

  async function loadMessages() {
    const uid = session.user.id;
    const [{ data: messages }, { data: reads }, { data: people }] = await Promise.all([
      supabase.from('messages').select('*').order('created_at', { ascending: false }).limit(100),
      supabase.from('message_reads').select('*'),
      supabase.from('profiles').select('id, display_name, email'),
    ]);
    const readRows = reads || [];
    const names = Object.fromEntries((people || []).map((person) => [person.id, person.display_name]));
    const others = (people || []).filter((person) => person.id !== uid);
    setProfiles(people || []);
    setIncoming((messages || []).filter((message) => (
      message.author_id !== uid && !readRows.some((read) => read.message_id === message.id && read.user_id === uid)
    )));
    setSent((messages || []).filter((message) => message.author_id === uid).map((message) => {
      const seen = readRows.filter((read) => read.message_id === message.id).map((read) => names[read.user_id] || 'ktoś');
      const pending = others.filter((person) => !readRows.some((read) => read.message_id === message.id && read.user_id === person.id));
      return { ...message, seen, pending };
    }).filter((message) => message.pending.length > 0));
  }

  async function loadStats(nextRange = range) {
    const bounds = rangeBounds(nextRange);
    const { data } = await supabase.rpc('team_stats', { p_from: bounds.from, p_to: bounds.to });
    setStats(data || []);
  }

  useEffect(() => {
    if (!session) return undefined;
    loadMessages();
    loadStats();
    const channel = supabase.channel('start')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, loadMessages)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reads' }, loadMessages)
      .subscribe();
    const onFocus = () => { if (document.visibilityState === 'visible') { loadMessages(); loadStats(); } };
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      supabase.removeChannel(channel);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [session?.user?.id]);

  async function send(event) {
    event?.preventDefault();
    const text = body.trim();
    if (!text) return;
    await supabase.from('messages').insert({ author_id: session.user.id, body: text.slice(0, 1000), kind });
    setBody('');
    setKind('info');
  }

  async function seen(id) {
    setIncoming((current) => current.filter((message) => message.id !== id));
    await supabase.from('message_reads').insert({ message_id: id, user_id: session.user.id });
  }

  const totals = (stats || []).reduce((sum, row) => ({
    analyzed: sum.analyzed + Number(row.analyzed),
    taken: sum.taken + Number(row.taken),
    meetings: sum.meetings + Number(row.meetings),
    earnings: sum.earnings + Number(row.earnings),
  }), { analyzed: 0, taken: 0, meetings: 0, earnings: 0 });

  const firstName = (profile?.display_name || '').split(' ')[0];

  return (
    <div className="stack lg">
      <PageHeader title={firstName ? `Cześć, ${firstName}` : 'Start'} subtitle="Wiadomości zespołu i wyniki w wybranym okresie" />

      <form className="card composer" onSubmit={send}>
        <textarea
          className="textarea"
          value={body}
          placeholder="Napisz wiadomość do zespołu… (Enter wysyła, Shift+Enter nowa linia)"
          onChange={(event) => setBody(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              send();
            }
          }}
        />
        <div className="composer-foot">
          <div className="chips">
            {CHIPS.map((chip) => {
              const Icon = KIND_ICON[chip.kind];
              return (
                <button key={chip.text} type="button" className={`chip${kind === chip.kind && body.startsWith(chip.text) ? ' active' : ''}`} onClick={() => { setBody(chip.text); setKind(chip.kind); }}>
                  <Icon size={14} aria-hidden="true" /> {chip.text.trim()}
                </button>
              );
            })}
          </div>
          <Button variant="primary" type="submit" size="sm" disabled={!body.trim()}>
            <Send size={15} aria-hidden="true" /> Wyślij
          </Button>
        </div>
      </form>

      <section className="stack">
        <div className="section-title">
          <h2>Nowe wiadomości</h2>
          {incoming?.length > 0 && <span className="badge blue">{incoming.length}</span>}
        </div>
        {incoming === null ? <Skeleton lines={2} block /> : incoming.length === 0 ? (
          <div className="card"><EmptyState compact icon={CheckCheck} text="Wszystko przeczytane" hint="Nowe wiadomości od zespołu pojawią się tutaj." /></div>
        ) : incoming.map((message) => {
          const author = profiles.find((person) => person.id === message.author_id);
          return (
            <article className={`card message fade-in ${KIND_TONE[message.kind] || 'tone-blue'}`} key={message.id}>
              <Avatar text={initials(author?.display_name, author?.email)} />
              <div className="grow">
                <div className="meta">
                  <strong>{author?.display_name || 'Ktoś z zespołu'}</strong>
                  <span className="muted small">{relativeTime(message.created_at)}</span>
                </div>
                <p className="body">{message.body}</p>
              </div>
              <Button size="sm" onClick={() => seen(message.id)}><Check size={15} aria-hidden="true" /> Widziałem</Button>
            </article>
          );
        })}
        {sent.length > 0 && (
          <details className="card disclosure">
            <summary>
              <ChevronRight size={16} aria-hidden="true" />
              Wysłane przez Ciebie
              <span className="badge" style={{ marginLeft: 'auto' }}>{sent.length} czeka na odczyt</span>
            </summary>
            <div className="content">
              {sent.map((message) => (
                <div className="sent-item" key={message.id}>
                  <p>{message.body}</p>
                  <p className="muted small" style={{ marginTop: 4 }}>
                    Widzieli: {message.seen.join(', ') || 'nikt'} · Jeszcze nie: {message.pending.map((person) => person.display_name).join(', ')}
                  </p>
                </div>
              ))}
            </div>
          </details>
        )}
      </section>

      <section className="stack">
        <div className="section-title">
          <h2>Wyniki</h2>
          <div className="segmented" role="tablist">
            {RANGES.map((item) => (
              <button key={item.id} type="button" role="tab" aria-selected={range === item.id} className={range === item.id ? 'active' : ''} onClick={() => { setRange(item.id); loadStats(item.id); }}>{item.label}</button>
            ))}
          </div>
        </div>
        <div className="grid-stats">
          <Stat tone="blue" icon={Inbox} label="Przeanalizowane" value={stats ? totals.analyzed : '—'} />
          <Stat tone="violet" icon={Hand} label="Wzięte" value={stats ? totals.taken : '—'} />
          <Stat tone="amber" icon={CalendarCheck} label="Spotkania" value={stats ? totals.meetings : '—'} />
          <Stat tone="green" icon={Wallet} label="Zarobek" value={stats ? formatMoney(totals.earnings) || '0 zł' : '—'} />
        </div>
        {!stats ? <Skeleton lines={3} block /> : stats.length > 0 && (
          <div className="card flush table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Osoba</th><th>Przeanalizowane</th><th>Wzięte</th><th>Kontakty</th><th>Spotkania</th><th>Wygrane</th><th>Zarobek</th>
                </tr>
              </thead>
              <tbody>
                {stats.map((row) => (
                  <tr key={row.user_id} className={row.user_id === profile?.id ? 'me' : ''}>
                    <td>{row.display_name}</td>
                    <td>{row.analyzed}</td>
                    <td>{row.taken}</td>
                    <td>{row.contacts}</td>
                    <td>{row.meetings}</td>
                    <td>{row.wins}</td>
                    <td>{formatMoney(row.earnings) || '0 zł'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function Stat({ tone, icon: Icon, label, value }) {
  return (
    <div className={`card stat tone-${tone}`}>
      <span className="stat-icon"><Icon size={20} aria-hidden="true" /></span>
      <div>
        <span className="muted">{label}</span>
        <strong>{value}</strong>
      </div>
    </div>
  );
}
