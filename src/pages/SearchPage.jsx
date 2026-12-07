import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { ArrowRight, Search, Trash2 } from 'lucide-react';
import { relativeTime } from '../lib/format';
import { useSession } from '../session';
import { Button, EmptyState, Field, PageHeader, Skeleton } from '../components/ui';

export default function SearchPage() {
  const { session } = useSession();
  const [keyword, setKeyword] = useState('');
  const [city, setCity] = useState('');
  const [hasWebsite, setHasWebsite] = useState('nie');
  const [minReviews, setMinReviews] = useState('5');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const { data } = await supabase.from('searches').select('*, profiles(display_name)').order('created_at', { ascending: false }).limit(40);
    setRows(data || []);
  }

  useEffect(() => {
    load();
    const channel = supabase.channel('searches')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'searches' }, load)
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, []);

  const active = (rows || []).some((row) => row.requested_by === session?.user?.id && ['pending', 'running'].includes(row.status) && Date.now() - new Date(row.created_at).getTime() < 30 * 60 * 1000);

  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(load, 10000);
    return () => clearInterval(timer);
  }, [active]);

  const cities = [...new Set((rows || []).map((row) => row.city))].slice(0, 8);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const { error: invokeError } = await supabase.functions.invoke('search-request', {
      body: {
        keyword,
        city,
        has_website: hasWebsite,
        min_reviews: minReviews === '' ? 0 : Number(minReviews),
      },
    });
    setBusy(false);
    if (invokeError) {
      let message = 'Nie udało się uruchomić wyszukiwania. Spróbuj ponownie.';
      try {
        const body = await invokeError.context?.json?.();
        if (body?.error) message = body.error;
      } catch { /* zostaw ogólny komunikat */ }
      setError(message);
    } else {
      setKeyword('');
      load();
    }
  }

  async function remove(id) {
    const previous = rows;
    setRows((list) => (id == null ? [] : (list || []).filter((row) => row.id !== id)));
    const { error: deleteError } = await supabase.rpc('delete_searches', id == null ? {} : { p_search_id: id });
    if (deleteError) {
      setRows(previous);
      setError('Nie udało się usunąć wyszukiwania.');
      return;
    }
    load();
  }

  function status(row) {
    const age = Date.now() - new Date(row.created_at).getTime();
    if (['pending', 'running'].includes(row.status) && age > 30 * 60 * 1000) return { label: 'Przekroczono czas', tone: 'red' };
    if (row.status === 'pending' || row.status === 'running') return { label: 'Szukam…', tone: 'amber', spin: true };
    if (row.status === 'failed') return { label: 'Błąd', tone: 'red' };
    return { label: 'Gotowe', tone: 'green' };
  }

  return (
    <div className="stack lg">
      <PageHeader title="Wyszukiwanie" subtitle="Zleć wyszukanie firm — nowe leady trafią do Analizy" />
      <form className="card stack" onSubmit={submit}>
        <div className="search-form">
          <Field label="Słowo kluczowe">
            <input className="input" placeholder="np. dentysta" value={keyword} onChange={(event) => setKeyword(event.target.value)} required />
          </Field>
          <Field label="Miasto">
            <input className="input" placeholder="np. Kraków" value={city} onChange={(event) => setCity(event.target.value)} required />
          </Field>
          <Button variant="primary" type="submit" disabled={busy}>
            {busy ? <span className="spinner" aria-hidden="true" /> : <Search size={16} aria-hidden="true" />} Szukaj
          </Button>
        </div>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div className="field">
            <span>Ma stronę</span>
            <div className="segmented" role="group" aria-label="Ma stronę">
              <button type="button" className={hasWebsite === 'nie' ? 'active' : ''} onClick={() => setHasWebsite('nie')}>Nie</button>
              <button type="button" className={hasWebsite === 'tak' ? 'active' : ''} onClick={() => setHasWebsite('tak')}>Tak</button>
            </div>
          </div>
          <Field label="Minimalne opinie">
            <input className="input" type="number" min="0" max="100000" inputMode="numeric" value={minReviews} onChange={(event) => setMinReviews(event.target.value)} style={{ maxWidth: 160 }} />
          </Field>
        </div>
        {cities.length > 0 && (
          <div className="row" style={{ gap: 6 }}>
            <span className="muted small">Ostatnie miasta:</span>
            <div className="chips wrap">
              {cities.map((item) => <button key={item} type="button" className={`chip${city === item ? ' active' : ''}`} onClick={() => setCity(item)}>{item}</button>)}
            </div>
          </div>
        )}
        {error && <p className="error-text">{error}</p>}
      </form>

      <section className="stack">
        <div className="section-title">
          <h2>Historia</h2>
          {rows?.length > 0 && (
            <Button size="sm" variant="danger" onClick={() => {
              if (window.confirm('Anulować trwające wyszukiwania i usunąć całą historię?')) remove(null);
            }}>
              <Trash2 size={14} aria-hidden="true" /> Usuń wszystkie
            </Button>
          )}
        </div>
        {rows === null ? <Skeleton lines={3} block /> : rows.length === 0 ? (
          <div className="card"><EmptyState icon={Search} text="Brak wyszukiwań" hint="Wpisz słowo kluczowe i miasto powyżej." /></div>
        ) : (
          <div className="card flush list-rows">
            {rows.map((row) => {
              const state = status(row);
              return (
                <article className="list-item" key={row.id}>
                  <div className="grow">
                    <strong>{row.keyword} · {row.city}</strong>
                    <p className="muted small" style={{ marginTop: 2 }}>{row.profiles?.display_name} · {relativeTime(row.created_at)}</p>
                    <p className="muted small">{row.has_website === 'tak' ? 'Ma stronę' : 'Bez własnej strony'} · min. {row.min_reviews ?? 5} opinii</p>
                  </div>
                  <div className="row" style={{ justifyContent: 'flex-end' }}>
                    {row.status === 'done' && (
                      <>
                        <span className="badge blue">{row.leads_received} nowych</span>
                        {row.leads_skipped > 0 && <span className="badge">{row.leads_skipped} duplikaty</span>}
                      </>
                    )}
                    <span className={`badge ${state.tone} status`}>{state.spin && <span className="spinner" aria-hidden="true" />}{state.label}</span>
                    <Button size="sm" variant="ghost" onClick={() => remove(row.id)}>
                      <Trash2 size={14} aria-hidden="true" /> {['pending', 'running'].includes(row.status) ? 'Anuluj' : 'Usuń'}
                    </Button>
                    {row.status === 'done' && row.leads_received > 0 && (
                      <Link to="/analiza" className="btn btn-ghost btn-sm">Analiza <ArrowRight size={14} aria-hidden="true" /></Link>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
