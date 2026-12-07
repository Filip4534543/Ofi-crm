const money = new Intl.NumberFormat('pl-PL', {
  style: 'currency',
  currency: 'PLN',
  maximumFractionDigits: 0,
});

const moneyExact = new Intl.NumberFormat('pl-PL', {
  style: 'currency',
  currency: 'PLN',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function formatMoney(value) {
  if (value === null || value === undefined || value === '') return '';
  const number = Number(value);
  if (Number.isNaN(number)) return '';
  return Number.isInteger(number) ? money.format(number) : moneyExact.format(number);
}

export function leadAmountLabel(lead) {
  if (!lead) return '';
  if (lead.stage === 'won' && lead.earnings != null) {
    return `Zarobek ${formatMoney(lead.earnings)}`;
  }
  if (lead.agreed_sum != null) return `Umówione ${formatMoney(lead.agreed_sum)}`;
  return '';
}

export function formatPhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 9) {
    return digits.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3');
  }
  return value || '';
}

export function telHref(value) {
  const digits = String(value || '').replace(/[^\d+]/g, '');
  return digits ? `tel:${digits}` : '';
}

function warsawParts(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Warsaw',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function todayKey(date = new Date()) {
  return warsawParts(date);
}

export function addDays(dayKey, days) {
  const [year, month, day] = dayKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function contactBadge(dayKey) {
  if (!dayKey) return null;
  const today = todayKey();
  if (dayKey < today) {
    const late = Math.round((Date.parse(today) - Date.parse(dayKey)) / 86400000);
    return { tone: 'danger', label: late <= 1 ? 'Zaległe' : `Zaległe ${late} dni` };
  }
  if (dayKey === today) return { tone: 'neutral', label: 'Kontakt: dziś' };
  if (dayKey === addDays(today, 1)) return { tone: 'neutral', label: 'Kontakt: jutro' };
  if (dayKey === addDays(today, 2)) return { tone: 'neutral', label: 'Kontakt: za 2 dni' };
  return { tone: 'neutral', label: `Kontakt: ${dayKey}` };
}

export function stageAgeLabel(iso) {
  if (!iso) return '';
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (days < 2) return '';
  return `Na etapie od ${days} dni`;
}

export function relativeTime(iso) {
  if (!iso) return '';
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return 'przed chwilą';
  if (minutes < 60) return `${minutes} min temu`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} godz. temu`;
  const days = Math.round(hours / 24);
  if (days < 14) return `${days} dni temu`;
  return new Intl.DateTimeFormat('pl-PL', {
    timeZone: 'Europe/Warsaw',
    day: 'numeric',
    month: 'short',
  }).format(new Date(iso));
}

export function rangeBounds(preset) {
  const today = todayKey();
  if (preset === 'today') return { from: today, to: today };
  if (preset === '7') return { from: addDays(today, -6), to: today };
  if (preset === '30') return { from: addDays(today, -29), to: today };
  const [year, month] = today.split('-').map(Number);
  const from = `${year}-${String(month).padStart(2, '0')}-01`;
  return { from, to: today };
}

export function initials(name, email) {
  const source = (name || email || '?').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

export function duplicateMessage(status) {
  if (status === 'rejected') return 'Ten lead jest już w CRM (odrzucony).';
  if (status === 'deleted') return 'Ten lead jest już w CRM (w koszu).';
  if (status === 'analysis') return 'Ten lead jest już w CRM (w analizie).';
  if (status === 'pipeline') return 'Ten lead jest już w CRM (pipeline innej osoby albo Twój).';
  return 'Ten lead jest już w CRM.';
}

export function rpcErrorCode(error) {
  const text = `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`;
  if (text.includes('already_taken')) return 'already_taken';
  if (text.includes('duplicate')) return 'duplicate';
  if (text.includes('search_busy')) return 'search_busy';
  if (text.includes('name_required')) return 'name_required';
  if (text.includes('undo_expired')) return 'undo_expired';
  if (text.includes('not_found')) return 'not_found';
  return 'unknown';
}
