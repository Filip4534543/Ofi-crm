export const STAGES = [
  { id: 'new', label: 'Nowy', color: '#94a3b8' },
  { id: 'attempt_1', label: 'Próba 1', color: '#93c5fd' },
  { id: 'attempt_2', label: 'Próba 2', color: '#60a5fa' },
  { id: 'missed_call', label: 'Nieodebrane', color: '#cbd5e1' },
  { id: 'gatekeeper', label: 'Sekretariat', color: '#a1a1aa' },
  { id: 'contact_later', label: 'Kontakt później', color: '#fbbf24' },
  { id: 'meeting_booked', label: 'Spotkanie umówione', color: '#3b82f6' },
  { id: 'after_meeting', label: 'Po spotkaniu', color: '#2563eb' },
  { id: 'in_progress', label: 'W realizacji', color: '#1d4ed8' },
  { id: 'won', label: 'Wygrana', color: '#16a34a' },
  { id: 'lost', label: 'Przegrana', color: '#dc2626' },
];

export const STAGE_MAP = Object.fromEntries(STAGES.map((stage) => [stage.id, stage]));

export const CONTACT_STAGES = new Set([
  'attempt_1',
  'attempt_2',
  'missed_call',
  'gatekeeper',
  'contact_later',
  'after_meeting',
]);

export const AMOUNT_STAGES = new Set([
  'meeting_booked',
  'after_meeting',
  'in_progress',
  'won',
]);

export function stageLabel(id) {
  return STAGE_MAP[id]?.label || id || '';
}
