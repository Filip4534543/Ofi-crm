export type CanonicalLead = {
  company_name: string | null;
  maps_url: string | null;
  phone: string | null;
  address: string | null;
  website: string | null;
  rating: string | null;
  rating_count: string | null;
  contact_name: string | null;
  prospect_name: string | null;
  email: string | null;
  city: string | null;
  note: string | null;
  raw: Record<string, unknown>;
};

const ALIASES: Record<keyof Omit<CanonicalLead, 'raw'>, string[]> = {
  company_name: ['company_name', 'Company_Name'],
  maps_url: ['maps_url', 'Maps_url'],
  phone: ['phone', 'Phone'],
  address: ['address', 'Adress', 'Address'],
  website: ['website', 'Website'],
  rating: ['rating', 'Rating'],
  rating_count: ['rating_count', 'Rating_count'],
  contact_name: ['contact_name', 'Contact_Name'],
  prospect_name: ['prospect_name', 'Prospect_Name'],
  email: ['email', 'Email'],
  city: ['city', 'City'],
  note: ['note', 'initial_description', 'description'],
};

function text(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  return trimmed === '' ? null : trimmed;
}

function first(record: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = text(record[key]);
    if (value) return value;
  }
  return null;
}

export function normalizeLead(input: Record<string, unknown>): CanonicalLead {
  const lead = {} as Omit<CanonicalLead, 'raw'>;
  for (const key of Object.keys(ALIASES) as Array<keyof typeof ALIASES>) {
    lead[key] = first(input, ALIASES[key]);
  }
  return { ...lead, raw: input };
}

export function leadsFromBody(body: unknown): {
  searchId: number | null;
  done: boolean | null;
  error: string | null;
  leads: CanonicalLead[];
} {
  if (Array.isArray(body)) {
    return {
      searchId: null,
      done: null,
      error: null,
      leads: body.filter(isRecord).map(normalizeLead),
    };
  }

  if (!isRecord(body)) {
    return { searchId: null, done: null, error: null, leads: [] };
  }

  const searchId = body.search_id === undefined || body.search_id === null
    ? null
    : Number(body.search_id);
  const done = typeof body.done === 'boolean' ? body.done : null;
  const error = text(body.error);

  if (Array.isArray(body.leads)) {
    return {
      searchId: Number.isFinite(searchId) ? searchId : null,
      done,
      error,
      leads: body.leads.filter(isRecord).map(normalizeLead),
    };
  }

  if (body.leads === undefined && (body.Company_Name || body.company_name || body.Phone || body.phone)) {
    return {
      searchId: Number.isFinite(searchId) ? searchId : null,
      done,
      error,
      leads: [normalizeLead(body)],
    };
  }

  return {
    searchId: Number.isFinite(searchId) ? searchId : null,
    done,
    error,
    leads: [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
