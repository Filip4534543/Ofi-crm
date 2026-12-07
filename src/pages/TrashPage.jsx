import { useEffect, useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { relativeTime } from '../lib/format';
import { Button, EmptyState, PageHeader, Skeleton } from '../components/ui';

export default function TrashPage() {
  const [leads, setLeads] = useState(null);

  async function load() {
    const { data } = await supabase.from('leads').select('*').eq('status', 'deleted').order('deleted_at', { ascending: false });
    setLeads(data || []);
  }

  useEffect(() => { load(); }, []);

  async function restore(lead) {
    setLeads((list) => list.filter((item) => item.id !== lead.id));
    await supabase.rpc('restore_lead', { p_lead_id: lead.id });
    load();
  }

  async function purge(lead) {
    if (!window.confirm('Usunąć na stałe?')) return;
    setLeads((list) => list.filter((item) => item.id !== lead.id));
    await supabase.rpc('purge_lead', { p_lead_id: lead.id });
    load();
  }

  return (
    <div className="stack lg">
      <PageHeader title="Kosz" subtitle="Leady w koszu blokują ponowne dodanie tego samego klienta z wyszukiwania." />
      {leads === null ? <Skeleton lines={3} block /> : leads.length === 0 ? (
        <div className="card"><EmptyState icon={Trash2} text="Kosz jest pusty" /></div>
      ) : (
        <div className="card flush list-rows">
          {leads.map((lead) => (
            <article className="list-item" key={lead.id}>
              <div className="grow">
                <strong>{lead.company_name || lead.prospect_name}</strong>
                <p className="muted small" style={{ marginTop: 2 }}>
                  {[lead.city, `usunięto ${relativeTime(lead.deleted_at)}`].filter(Boolean).join(' · ')}
                </p>
              </div>
              <div className="row">
                <Button size="sm" onClick={() => restore(lead)}><RotateCcw size={14} aria-hidden="true" /> Przywróć</Button>
                <Button size="sm" variant="danger" onClick={() => purge(lead)}><Trash2 size={14} aria-hidden="true" /> Usuń na stałe</Button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
