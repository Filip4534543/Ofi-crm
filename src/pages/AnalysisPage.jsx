import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Globe, MapPin, Phone, Search, Star, X, Map as MapIcon } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useToast } from '../session';
import { EmptyState, PageHeader, Skeleton } from '../components/ui';
import { formatPhone, rpcErrorCode, telHref } from '../lib/format';

const THRESHOLD = 110;

export default function AnalysisPage() {
  const toast = useToast();
  const [leads, setLeads] = useState(null);
  const [filter, setFilter] = useState(null);
  const [drag, setDrag] = useState(null);
  const [leaving, setLeaving] = useState(null);
  const busy = useRef(false);

  async function load() {
    const { data } = await supabase.from('leads').select('*, searches(keyword, city)').eq('status', 'analysis').order('created_at', { ascending: true });
    setLeads(data || []);
  }

  useEffect(() => {
    load();
    const channel = supabase.channel('analysis')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leads' }, load)
      .subscribe();
    const onFocus = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      supabase.removeChannel(channel);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, []);

  const visible = (leads || []).filter((lead) => !filter || lead.search_id === filter);
  const current = visible[0];
  const searches = [...new Map((leads || []).filter((lead) => lead.searches).map((lead) => [lead.search_id, lead.searches])).entries()];

  async function decide(lead, direction) {
    if (busy.current) return;
    busy.current = true;
    setDrag(null);
    setLeaving({ id: lead.id, direction });
    await new Promise((resolve) => { setTimeout(resolve, 220); });
    setLeads((list) => list.filter((item) => item.id !== lead.id));
    setLeaving(null);
    busy.current = false;

    const call = direction === 'right' ? 'claim_lead' : 'reject_lead';
    const { error } = await supabase.rpc(call, { p_lead_id: lead.id });
    if (error) {
      if (rpcErrorCode(error) === 'already_taken') toast.push({ text: 'Ktoś był szybszy' });
      load();
      return;
    }
    if (direction === 'right') {
      toast.push({ text: `${lead.company_name || lead.prospect_name} → Twój pipeline`, ttl: 2500 });
    } else {
      toast.push({
        text: 'Odrzucono',
        action: {
          label: 'Cofnij',
          onClick: async () => {
            const { error: undoError } = await supabase.rpc('undo_reject', { p_lead_id: lead.id });
            if (undoError) toast.push({ text: 'Nie da się już cofnąć' });
            load();
          },
        },
      });
    }
  }

  function pointerDown(event) {
    if (!current || leaving || event.target.closest('a, button')) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDrag({ x: event.clientX, dx: 0, id: current.id });
  }
  function pointerMove(event) {
    if (!drag) return;
    setDrag({ ...drag, dx: event.clientX - drag.x });
  }
  function pointerUp() {
    if (!drag || !current) return;
    const { dx } = drag;
    if (dx > THRESHOLD) decide(current, 'right');
    else if (dx < -THRESHOLD) decide(current, 'left');
    else setDrag(null);
  }

  useEffect(() => {
    function onKey(event) {
      if (!current || event.target.closest?.('input, textarea, select')) return;
      if (event.key === 'ArrowRight') decide(current, 'right');
      if (event.key === 'ArrowLeft') decide(current, 'left');
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current?.id]);

  if (leads === null) {
    return (
      <div className="stack lg">
        <PageHeader title="Analiza" />
        <div className="swipe-area"><div className="swipe-wrap"><div className="skeleton block" style={{ height: 360, borderRadius: 20 }} /></div></div>
      </div>
    );
  }

  const header = (
    <PageHeader title="Analiza" subtitle={leads.length ? `${leads.length} ${leads.length === 1 ? 'lead czeka' : 'leadów czeka'} na decyzję` : 'Przeglądaj nowe leady i bierz te, które Cię interesują'} />
  );

  if (!current) {
    return (
      <div className="stack lg">
        {header}
        <div className="card">
          <EmptyState
            icon={Check}
            text="Kolejka pusta"
            hint="Uruchom nowe wyszukiwanie, żeby dostać kolejne leady."
            action={<Link to="/wyszukiwanie" className="btn btn-primary"><Search size={16} aria-hidden="true" /> Wyszukiwanie</Link>}
          />
        </div>
      </div>
    );
  }

  const dx = drag?.dx || 0;

  return (
    <div className="stack lg">
      {header}
      {searches.length > 0 && (
        <div className="chips">
          <button type="button" className={`chip${!filter ? ' active' : ''}`} onClick={() => setFilter(null)}>
            Wszystkie <span className="n">{leads.length}</span>
          </button>
          {searches.map(([id, search]) => (
            <button key={id} type="button" className={`chip${filter === id ? ' active' : ''}`} onClick={() => setFilter(id)}>
              {search.keyword} · {search.city} <span className="n">{leads.filter((lead) => lead.search_id === id).length}</span>
            </button>
          ))}
        </div>
      )}
      <div className="swipe-area">
        <div className="swipe-wrap" onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp}>
          {visible.slice(0, 3).reverse().map((lead, index, list) => {
            const depth = list.length - 1 - index;
            const active = lead.id === current.id;
            const gone = leaving?.id === lead.id;
            let transform = `translateY(${depth * 14}px) scale(${1 - depth * 0.05})`;
            if (gone) transform = `translateX(${leaving.direction === 'right' ? 140 : -140}%) rotate(${leaving.direction === 'right' ? 18 : -18}deg)`;
            else if (active) transform = `translateX(${dx}px) rotate(${dx / 18}deg)`;
            const shift = leaving && !gone ? 1 : 0;
            if (!active && !gone && shift) transform = `translateY(${(depth - 1) * 14}px) scale(${1 - (depth - 1) * 0.05})`;
            return (
              <article
                key={lead.id}
                className={`swipe-card${active ? ' active' : ''}${drag && active ? ' dragging' : ''}`}
                style={{ transform, zIndex: 10 - depth, opacity: gone ? 0 : depth > 1 ? 0.6 : 1 }}
                onPointerDown={active ? pointerDown : undefined}
              >
                {active && <span className="stamp take" style={{ opacity: Math.min(1, Math.max(0, dx / THRESHOLD)) }}>Biorę</span>}
                {active && <span className="stamp drop" style={{ opacity: Math.min(1, Math.max(0, -dx / THRESHOLD)) }}>Odrzuć</span>}
                <div className="eyebrow">
                  {lead.searches && <span className="badge blue">{lead.searches.keyword} · {lead.searches.city}</span>}
                  {lead.rating ? (
                    <span className="badge amber"><Star size={12} aria-hidden="true" /> {lead.rating} ({lead.rating_count || 0})</span>
                  ) : <span className="badge">Brak oceny</span>}
                </div>
                <h2>{lead.company_name || lead.prospect_name}</h2>
                <div className="facts">
                  {(lead.address || lead.city) && <div className="fact"><MapPin size={16} aria-hidden="true" /><span>{lead.address || lead.city}</span></div>}
                  {lead.phone && <div className="fact"><Phone size={16} aria-hidden="true" /><a href={telHref(lead.phone)}>{formatPhone(lead.phone)}</a></div>}
                  {lead.website && <div className="fact"><Globe size={16} aria-hidden="true" /><span style={{ wordBreak: 'break-all' }}>{lead.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}</span></div>}
                </div>
                <div className="links">
                  {lead.website && <a className="btn btn-secondary btn-sm" href={lead.website.startsWith('http') ? lead.website : `https://${lead.website}`} target="_blank" rel="noreferrer"><Globe size={15} aria-hidden="true" /> Strona</a>}
                  {lead.maps_url && <a className="btn btn-secondary btn-sm" href={lead.maps_url} target="_blank" rel="noreferrer"><MapIcon size={15} aria-hidden="true" /> Mapa</a>}
                </div>
              </article>
            );
          })}
        </div>
        <div className="swipe-actions">
          <button type="button" className="round-btn drop" onClick={() => decide(current, 'left')} aria-label="Odrzuć" title="Odrzuć">
            <X size={28} aria-hidden="true" />
          </button>
          <button type="button" className="round-btn take" onClick={() => decide(current, 'right')} aria-label="Biorę" title="Biorę">
            <Check size={28} aria-hidden="true" />
          </button>
        </div>
        <div className="kbd-hint desktop-only">
          <span><kbd>←</kbd> odrzuć</span>
          <span><kbd>→</kbd> biorę</span>
        </div>
      </div>
    </div>
  );
}
