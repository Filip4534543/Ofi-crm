import { useEffect, useMemo, useState } from 'react';
import { DndContext, DragOverlay, PointerSensor, TouchSensor, pointerWithin, rectIntersection, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core';
import { AlarmClock, ArrowRightLeft, Building, CalendarCheck, CalendarClock, ChevronsLeftRight, Clock, Cog, Globe, Inbox, Map as MapIcon, MapPin, Minus, Phone, PhoneMissed, Plus, Search, Trash2, Trophy, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { AMOUNT_STAGES, CONTACT_STAGES, STAGES, STAGE_MAP, stageLabel } from '../lib/stages';
import { addDays, contactBadge, duplicateMessage, formatMoney, formatPhone, leadAmountLabel, rpcErrorCode, stageAgeLabel, telHref, todayKey } from '../lib/format';
import { useSession, useToast } from '../session';
import { BottomSheet, Button, Dialog, Drawer, EmptyState, Field, IconButton, PageHeader, Skeleton } from '../components/ui';

const FIELD_LABELS = {
  company_name: 'Firma',
  prospect_name: 'Prospekt',
  contact_name: 'Osoba kontaktowa',
  phone: 'Telefon',
  email: 'Email',
  address: 'Adres',
  city: 'Miasto',
  website: 'Strona www',
  note: 'Notatka',
  agreed_sum: 'Umówiona kwota (zł)',
  next_contact_on: 'Następny kontakt',
};

const DRAWER_FIELDS = ['company_name', 'prospect_name', 'contact_name', 'phone', 'email', 'city', 'address', 'website', 'agreed_sum', 'next_contact_on', 'note'];
const FULL_WIDTH = new Set(['company_name', 'prospect_name', 'address', 'website', 'note']);

const FIELD_TYPES = { email: 'email', phone: 'tel', next_contact_on: 'date', agreed_sum: 'number' };

const EVENT_LABELS = {
  imported: 'Zaimportowano',
  created_manual: 'Dodano ręcznie',
  claimed: 'Wzięty z analizy',
  rejected: 'Odrzucono',
  stage_changed: 'Zmiana etapu',
  deleted: 'Usunięto',
  restored: 'Przywrócono',
  edited: 'Edycja',
};

const FOLDABLE = new Set(['won', 'lost']);

function PhoneAttempt({ n, size = 22 }) {
  return (
    <span className="phone-attempt" aria-hidden="true">
      <Phone size={size} />
      <span className="phone-attempt-n">{n}</span>
    </span>
  );
}

const STAGE_ICON = {
  new: Inbox,
  attempt_1: (props) => <PhoneAttempt n="1" {...props} />,
  attempt_2: (props) => <PhoneAttempt n="2" {...props} />,
  missed_call: PhoneMissed,
  gatekeeper: Building,
  contact_later: Clock,
  meeting_booked: CalendarCheck,
  after_meeting: CalendarClock,
  in_progress: Cog,
  won: Trophy,
  lost: X,
};

const DOCK_GROUPS = [
  ['new', 'attempt_1', 'attempt_2', 'missed_call', 'gatekeeper'],
  ['contact_later', 'meeting_booked', 'after_meeting', 'in_progress'],
  ['won', 'lost'],
];

function stageCollision(args) {
  const hits = pointerWithin(args);
  const dock = hits.filter((hit) => String(hit.id).startsWith('dock-'));
  if (dock.length) return dock;
  if (hits.length) return hits;
  return rectIntersection(args);
}

function dropStageId(id) {
  const raw = String(id || '');
  return raw.startsWith('dock-') ? raw.slice(5) : raw;
}

export default function PipelinePage() {
  const { session } = useSession();
  const toast = useToast();
  const [leads, setLeads] = useState(null);
  const [query, setQuery] = useState('');
  const [dueOnly, setDueOnly] = useState(false);
  const [collapsed, setCollapsed] = useState({ won: true, lost: true });
  const [stage, setStage] = useState('new');
  const [move, setMove] = useState(null);
  const [open, setOpen] = useState(null);
  const [creating, setCreating] = useState(false);
  const [sheet, setSheet] = useState(null);
  const [dragging, setDragging] = useState(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
  );

  async function load() {
    const { data } = await supabase.from('leads').select('*').eq('status', 'pipeline').order('updated_at', { ascending: false });
    setLeads(data || []);
  }

  useEffect(() => {
    load();
    const channel = supabase.channel('pipeline')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leads' }, load)
      .subscribe();
    const onFocus = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      supabase.removeChannel(channel);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [session?.user?.id]);

  const filtered = useMemo(() => (leads || []).filter((lead) => {
    const hay = `${lead.company_name || ''} ${lead.prospect_name || ''} ${lead.phone || ''} ${lead.city || ''}`.toLowerCase();
    if (query && !hay.includes(query.toLowerCase())) return false;
    if (dueOnly) {
      const today = todayKey();
      if (!lead.next_contact_on || lead.next_contact_on > today) return false;
    }
    return true;
  }), [leads, query, dueOnly]);

  const byStage = useMemo(() => {
    const map = Object.fromEntries(STAGES.map((item) => [item.id, []]));
    filtered.forEach((lead) => { map[lead.stage]?.push(lead); });
    return map;
  }, [filtered]);

  const dueCount = useMemo(() => {
    const today = todayKey();
    return (leads || []).filter((lead) => lead.next_contact_on && lead.next_contact_on <= today).length;
  }, [leads]);

  function onDragStart(event) {
    const leadId = Number(String(event.active.id).replace('lead-', ''));
    setDragging(leads.find((item) => item.id === leadId) || null);
  }

  function onDragEnd(event) {
    setDragging(null);
    const leadId = Number(String(event.active.id).replace('lead-', ''));
    const to = dropStageId(event.over?.id);
    const lead = leads.find((item) => item.id === leadId);
    if (!lead || !to || !STAGE_MAP[to] || lead.stage === to) return;
    if (FOLDABLE.has(to)) setCollapsed((state) => ({ ...state, [to]: false }));
    setMove({ lead, to });
  }

  async function commitMove(payload) {
    const previous = leads;
    setLeads((list) => list.map((lead) => (lead.id === payload.lead.id ? { ...lead, stage: payload.to, updated_at: new Date().toISOString() } : lead)));
    setMove(null);
    const { error } = await supabase.rpc('move_lead', {
      p_lead_id: payload.lead.id,
      p_to_stage: payload.to,
      p_note: payload.note || null,
      p_amount: payload.amount === '' || payload.amount == null ? null : Number(payload.amount),
      p_next_contact_on: payload.next || null,
    });
    if (error) {
      setLeads(previous);
      toast.push({ text: 'Nie udało się przenieść leada' });
    } else {
      toast.push({ text: `Przeniesiono do: ${stageLabel(payload.to)}`, ttl: 2500 });
      load();
    }
  }

  async function remove(lead) {
    const previous = leads;
    setLeads((list) => list.filter((item) => item.id !== lead.id));
    setOpen(null);
    const { error } = await supabase.rpc('delete_lead', { p_lead_id: lead.id });
    if (error) {
      setLeads(previous);
      return;
    }
    toast.push({
      text: 'Przeniesiono do kosza',
      action: { label: 'Cofnij', onClick: async () => { await supabase.rpc('restore_lead', { p_lead_id: lead.id }); load(); } },
    });
  }

  if (leads === null) {
    return (
      <div className="stack lg">
        <PageHeader title="Pipeline" />
        <div className="kanban">
          {[0, 1, 2, 3].map((index) => <div key={index} className="skeleton block" style={{ flex: '0 0 272px', height: 320 }} />)}
        </div>
      </div>
    );
  }

  return (
    <div className="stack lg">
      <PageHeader title="Pipeline" subtitle={`${leads.length} ${leads.length === 1 ? 'aktywny lead' : 'aktywnych leadów'}`}>
        <Button variant="primary" onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" /> Dodaj lead</Button>
      </PageHeader>
      <div className="toolbar">
        <div className="search-input">
          <Search size={16} aria-hidden="true" />
          <input className="input" placeholder="Szukaj: firma, telefon, miasto" value={query} onChange={(event) => setQuery(event.target.value)} />
        </div>
        <Button className={`toggle${dueOnly ? ' on' : ''}`} onClick={() => setDueOnly((value) => !value)} aria-pressed={dueOnly}>
          <AlarmClock size={16} aria-hidden="true" /> Do kontaktu dziś
          {dueCount > 0 && <span className="badge amber">{dueCount}</span>}
        </Button>
      </div>
      <div className="desktop-only">
        <DndContext sensors={sensors} collisionDetection={stageCollision} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragging(null)}>
          <div className="kanban">
            {STAGES.map((item) => (
              <Column
                key={item.id}
                stage={item}
                leads={byStage[item.id]}
                collapsed={FOLDABLE.has(item.id) && collapsed[item.id]}
                onToggle={() => setCollapsed((state) => ({ ...state, [item.id]: !state[item.id] }))}
                onOpen={setOpen}
                draggingId={dragging?.id}
              />
            ))}
          </div>
          <StageDock dragging={dragging} counts={Object.fromEntries(STAGES.map((item) => [item.id, byStage[item.id].length]))} />
          <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }}>
            {dragging && <div className="drag-overlay"><LeadCard lead={dragging} /></div>}
          </DragOverlay>
        </DndContext>
      </div>
      <div className="mobile-only stack">
        <div className="chips">
          {STAGES.map((item) => (
            <button key={item.id} type="button" className={`chip${stage === item.id ? ' active' : ''}`} onClick={() => setStage(item.id)}>
              <span className="dot" style={{ background: item.color }} />
              {item.label} <span className="n">{byStage[item.id].length}</span>
            </button>
          ))}
        </div>
        {byStage[stage].length === 0 ? (
          <div className="card"><EmptyState compact text={`Brak leadów na etapie „${stageLabel(stage)}”`} /></div>
        ) : byStage[stage].map((lead) => (
          <LeadCard key={lead.id} lead={lead} onOpen={setOpen} onMove={() => setSheet(lead)} />
        ))}
      </div>
      {move && <MoveDialog move={move} onCancel={() => setMove(null)} onSave={commitMove} />}
      {open && <LeadDrawer lead={open} onClose={() => { setOpen(null); load(); }} onDelete={() => remove(open)} onMove={(to) => { setMove({ lead: open, to }); setOpen(null); }} />}
      {creating && <CreateLead onClose={() => setCreating(false)} onCreated={() => { setCreating(false); load(); }} toast={toast} />}
      {sheet && (
        <BottomSheet title="Przenieś do etapu" onClose={() => setSheet(null)}>
          <div className="sheet-list">
            {STAGES.filter((item) => item.id !== sheet.stage).map((item) => (
              <button key={item.id} type="button" onClick={() => { setMove({ lead: sheet, to: item.id }); setSheet(null); }}>
                <span className="dot" style={{ background: item.color }} /> {item.label}
              </button>
            ))}
          </div>
        </BottomSheet>
      )}
    </div>
  );
}

function Column({ stage, leads, collapsed, onToggle, onOpen, draggingId }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  const total = leads.reduce((sum, lead) => sum + Number((stage.id === 'won' ? lead.earnings : lead.agreed_sum) || 0), 0);

  if (collapsed) {
    return (
      <button ref={setNodeRef} id={`stage-${stage.id}`} type="button" className={`collapsed${isOver ? ' over' : ''}`} style={{ '--stage': stage.color }} onClick={onToggle} title={`Rozwiń: ${stage.label}`}>
        <ChevronsLeftRight size={16} aria-hidden="true" />
        <span className="badge">{leads.length}</span>
        <span className="label">{stage.label}</span>
      </button>
    );
  }
  return (
    <section ref={setNodeRef} id={`stage-${stage.id}`} className={`column${isOver ? ' over' : ''}`} style={{ '--stage': stage.color }}>
      <header>
        <strong title={stage.label}>{stage.label}</strong>
        <span className="badge">{leads.length}</span>
        {FOLDABLE.has(stage.id) && <IconButton label="Zwiń" onClick={onToggle}><Minus size={15} /></IconButton>}
      </header>
      {total > 0 && <div className="muted small" style={{ padding: '0 14px 8px' }}>{formatMoney(total)}</div>}
      <div className="column-body">
        {leads.length === 0 ? <div className="column-empty">Przeciągnij tutaj</div> : leads.map((lead) => (
          <DraggableLead key={lead.id} lead={lead} onOpen={onOpen} hidden={draggingId === lead.id} />
        ))}
      </div>
    </section>
  );
}

function StageDock({ dragging, counts }) {
  return (
    <div className={`stage-dock${dragging ? ' dragging' : ''}`} aria-label="Etapy">
      {DOCK_GROUPS.map((ids) => (
        <div className={`stage-dock-group${ids[0] === 'won' ? ' result' : ''}`} key={ids[0]}>
          {ids.map((id) => (
            <DockStage key={id} stage={STAGE_MAP[id]} count={counts[id] || 0} current={dragging?.stage === id} />
          ))}
        </div>
      ))}
    </div>
  );
}

function DockStage({ stage, count, current }) {
  const { setNodeRef, isOver } = useDroppable({ id: `dock-${stage.id}`, disabled: current });
  const Icon = STAGE_ICON[stage.id] || Inbox;
  return (
    <button
      ref={setNodeRef}
      type="button"
      className={`stage-dock-item${isOver ? ' over' : ''}${current ? ' current' : ''}`}
      style={{ '--stage': stage.color }}
      aria-label={`${stage.label}, ${count}`}
      aria-current={current ? 'true' : undefined}
      onClick={() => document.getElementById(`stage-${stage.id}`)?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })}
    >
      <span className="stage-dock-well"><Icon size={22} aria-hidden="true" /></span>
      {count > 0 && <span className="stage-dock-count">{count}</span>}
      <span className="stage-dock-tip">{stage.label}</span>
    </button>
  );
}

function DraggableLead({ lead, onOpen, hidden }) {
  const { attributes, listeners, setNodeRef } = useDraggable({ id: `lead-${lead.id}` });
  return (
    <div ref={setNodeRef} className={hidden ? 'drag-source' : undefined} {...listeners} {...attributes}>
      <LeadCard lead={lead} onOpen={onOpen} />
    </div>
  );
}

function LeadCard({ lead, onOpen, onMove }) {
  const badge = contactBadge(lead.next_contact_on);
  const age = stageAgeLabel(lead.updated_at);
  const amount = leadAmountLabel(lead);
  const stage = STAGE_MAP[lead.stage];
  return (
    <article className="lead" onClick={() => onOpen?.(lead)}>
      <strong>{lead.company_name || lead.prospect_name}</strong>
      {lead.city && <div className="line"><MapPin size={13} aria-hidden="true" /><span>{lead.city}</span></div>}
      {lead.phone && (
        <div className="line">
          <Phone size={13} aria-hidden="true" />
          <a href={telHref(lead.phone)} onClick={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>{formatPhone(lead.phone)}</a>
        </div>
      )}
      {lead.note && <div className="note">{lead.note.split('\n')[0]}</div>}
      {(badge || age || amount) && (
        <div className="tags">
          {badge && <span className={`badge ${badge.tone === 'danger' ? 'red' : 'blue'}`}><AlarmClock size={12} aria-hidden="true" />{badge.label}</span>}
          {amount && <span className={`badge ${lead.stage === 'won' ? 'green' : 'violet'}`}>{amount}</span>}
          {age && <span className="badge"><Clock size={12} aria-hidden="true" />{age.replace('Na etapie od ', '')}</span>}
        </div>
      )}
      {onMove && (
        <div className="lead-foot">
          <span className="row" style={{ gap: 6 }}><span className="dot" style={{ background: stage?.color }} /><span className="muted small">{stage?.label}</span></span>
          <Button size="sm" onClick={(event) => { event.stopPropagation(); onMove(); }}><ArrowRightLeft size={14} aria-hidden="true" /> Przenieś</Button>
        </div>
      )}
    </article>
  );
}

function MoveDialog({ move, onCancel, onSave }) {
  const showContact = CONTACT_STAGES.has(move.to);
  const showAmount = AMOUNT_STAGES.has(move.to);
  const [note, setNote] = useState('');
  const [amount, setAmount] = useState(move.to === 'won' ? move.lead.agreed_sum ?? '' : '');
  const [next, setNext] = useState(showContact ? addDays(todayKey(), 1) : '');
  const today = todayKey();
  const presets = [
    { label: 'Jutro', value: addDays(today, 1) },
    { label: 'Za 2 dni', value: addDays(today, 2) },
    { label: 'Za 3 dni', value: addDays(today, 3) },
    { label: 'Za tydzień', value: addDays(today, 7) },
    { label: 'Brak', value: '' },
  ];

  function save(event) {
    event?.preventDefault();
    onSave({ ...move, note, amount, next: next || null });
  }

  return (
    <Dialog title={`${stageLabel(move.lead.stage)} → ${stageLabel(move.to)}`} onClose={onCancel}>
      <form className="stack" onSubmit={save}>
        <p className="muted">{move.lead.company_name || move.lead.prospect_name}</p>
        <Field label="Notatka">
          <textarea className="textarea" autoFocus placeholder="Co ustaliliście?" value={note} onChange={(event) => setNote(event.target.value)} />
        </Field>
        {showContact && (
          <Field label="Następny kontakt">
            <div className="chips wrap">
              {presets.map((preset) => (
                <button key={preset.label} type="button" className={`chip${next === preset.value ? ' active' : ''}`} onClick={() => setNext(preset.value)}>{preset.label}</button>
              ))}
            </div>
            <input className="input" type="date" value={next || ''} onChange={(event) => setNext(event.target.value)} />
          </Field>
        )}
        {showAmount && (
          <Field label={move.to === 'won' ? 'Zarobek (zł)' : 'Umówiona kwota (zł)'}>
            <input className="input" inputMode="decimal" placeholder="0" value={amount} onChange={(event) => setAmount(event.target.value)} />
            {move.to === 'won' && <span className="muted small">Ta kwota zostanie zapisana jako zarobek</span>}
          </Field>
        )}
        <div className="row end">
          <Button variant="ghost" onClick={onCancel}>Anuluj</Button>
          <Button variant={move.to === 'won' ? 'success' : 'primary'} type="submit">Przenieś</Button>
        </div>
      </form>
    </Dialog>
  );
}

function LeadDrawer({ lead, onClose, onDelete, onMove }) {
  const [fields, setFields] = useState(lead);
  const [saved, setSaved] = useState(lead);
  const [events, setEvents] = useState(null);

  useEffect(() => {
    supabase.from('lead_events').select('*').eq('lead_id', lead.id).order('created_at', { ascending: false })
      .then(({ data }) => setEvents(data || []));
  }, [lead.id]);

  async function save(key, value) {
    if ((saved[key] ?? '') === value) return;
    setSaved((current) => ({ ...current, [key]: value }));
    await supabase.rpc('update_lead', { p_lead_id: lead.id, p_fields: { [key]: value } });
  }

  const website = fields.website ? (fields.website.startsWith('http') ? fields.website : `https://${fields.website}`) : '';
  const stage = STAGE_MAP[lead.stage];

  return (
    <Drawer title={fields.company_name || fields.prospect_name || 'Lead'} onClose={onClose}>
      <div className="stack lg">
        <div className="row between">
          <span className="badge" style={{ background: 'var(--surface-2)' }}><span className="dot" style={{ background: stage?.color }} /> {stage?.label}</span>
          {leadAmountLabel(fields) && <span className="badge violet">{leadAmountLabel(fields)}</span>}
        </div>
        <div className="drawer-actions">
          {fields.phone ? <a href={telHref(fields.phone)}><Phone size={18} aria-hidden="true" />Zadzwoń</a> : <span><Phone size={18} aria-hidden="true" />Zadzwoń</span>}
          {website ? <a href={website} target="_blank" rel="noreferrer"><Globe size={18} aria-hidden="true" />Strona</a> : <span><Globe size={18} aria-hidden="true" />Strona</span>}
          {fields.maps_url ? <a href={fields.maps_url} target="_blank" rel="noreferrer"><MapIcon size={18} aria-hidden="true" />Mapa</a> : <span><MapIcon size={18} aria-hidden="true" />Mapa</span>}
        </div>
        <Field label="Przenieś do etapu">
          <select className="select" value="" onChange={(event) => { if (event.target.value) onMove(event.target.value); }}>
            <option value="">Wybierz etap…</option>
            {STAGES.filter((item) => item.id !== lead.stage).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </Field>
        <div className="divider" />
        <div className="form-grid">
          {DRAWER_FIELDS.filter((key) => key !== 'prospect_name' || lead.prospect_name).map((key) => (
            <Field key={key} label={FIELD_LABELS[key]} className={FULL_WIDTH.has(key) ? 'full' : ''}>
              {key === 'note' ? (
                <textarea className="textarea" value={fields[key] || ''} onChange={(event) => setFields({ ...fields, [key]: event.target.value })} onBlur={(event) => save(key, event.target.value)} />
              ) : (
                <input className="input" type={FIELD_TYPES[key] || 'text'} value={fields[key] ?? ''} onChange={(event) => setFields({ ...fields, [key]: event.target.value })} onBlur={(event) => save(key, event.target.value)} />
              )}
            </Field>
          ))}
        </div>
        <div className="divider" />
        <div className="stack">
          <h3>Historia</h3>
          {events === null ? <Skeleton lines={3} /> : events.length === 0 ? <p className="muted small">Brak zdarzeń.</p> : (
            <div className="timeline">
              {events.map((event) => (
                <div className="timeline-item" key={event.id}>
                  <span className="dot" />
                  <div className="grow">
                    <div><strong style={{ fontSize: 13 }}>{EVENT_LABELS[event.type] || event.type}</strong>
                      {event.from_stage && <span className="muted small"> · {stageLabel(event.from_stage)} → {stageLabel(event.to_stage)}</span>}
                    </div>
                    {event.note && <p className="small" style={{ marginTop: 2 }}>{event.note}</p>}
                    {event.amount != null && <p className="small" style={{ marginTop: 2 }}>{formatMoney(event.amount)}</p>}
                    <p className="muted small" style={{ marginTop: 2 }}>{new Date(event.created_at).toLocaleString('pl-PL', { dateStyle: 'medium', timeStyle: 'short' })}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        <Button variant="danger" block onClick={onDelete}><Trash2 size={16} aria-hidden="true" /> Usuń do kosza</Button>
      </div>
    </Drawer>
  );
}

const CREATE_FIELDS = ['company_name', 'prospect_name', 'contact_name', 'phone', 'email', 'city', 'website', 'note'];

function CreateLead({ onClose, onCreated, toast }) {
  const [fields, setFields] = useState(Object.fromEntries(CREATE_FIELDS.map((key) => [key, ''])));
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    const { error } = await supabase.rpc('create_manual_lead', { p_fields: fields, p_note: fields.note });
    setBusy(false);
    if (error) {
      const code = rpcErrorCode(error);
      toast.push({ text: code === 'duplicate' ? duplicateMessage(error.details) : 'Podaj firmę albo prospekta.' });
      return;
    }
    toast.push({ text: 'Dodano lead', ttl: 2500 });
    onCreated();
  }
  return (
    <Dialog title="Dodaj lead" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <div className="form-grid">
          {CREATE_FIELDS.map((key) => (
            <Field key={key} label={FIELD_LABELS[key]} className={key === 'note' || key === 'website' ? 'full' : ''}>
              {key === 'note' ? (
                <textarea className="textarea" value={fields[key]} onChange={(event) => setFields({ ...fields, [key]: event.target.value })} />
              ) : (
                <input className="input" type={FIELD_TYPES[key] || 'text'} autoFocus={key === 'company_name'} value={fields[key]} onChange={(event) => setFields({ ...fields, [key]: event.target.value })} />
              )}
            </Field>
          ))}
        </div>
        <p className="muted small">Wymagana jest firma albo prospekt.</p>
        <div className="row end">
          <Button variant="ghost" onClick={onClose}>Anuluj</Button>
          <Button variant="primary" type="submit" disabled={busy}>Dodaj lead</Button>
        </div>
      </form>
    </Dialog>
  );
}
