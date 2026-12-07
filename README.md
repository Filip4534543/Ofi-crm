# OFI CRM

CRM sprzedażowy zespołu OFI. Wszyscy użytkownicy są równi. Lead z wyszukiwania wpada do wspólnej Analizy, a po przeciągnięciu w prawo trafia tylko do pipeline osoby, która go wzięła.

Frontend to statyczna aplikacja React + Vite. Backend to Supabase: Postgres, Auth, Realtime i Edge Functions. Nie ma Expressa, SQLite ani Netlify Functions.

## Uruchomienie lokalne

```bash
npm install
npm run dev
```

Aplikacja wstaje na http://localhost:5173. Potrzebny jest plik `.env.local`:

```
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
```

Wartości są w panelu projektu `ofi-crm` (`ojyulmbktfhxzyjbvmqn`). Klucz to publishable key, nie service role.

Lokalny stos Supabase (`supabase start`, `supabase db reset`) wymaga Dockera i zalogowanego CLI (`supabase login`, potem `supabase link --project-ref ojyulmbktfhxzyjbvmqn`).

## Migracje

Pliki są w `supabase/migrations/`. Na projekt w chmurze zostały już nałożone. Po zalogowaniu CLI kolejne zmiany:

```bash
supabase db push
```

Testy reguł biznesowych: `supabase/tests/acceptance.sql` (transakcja kończy się `rollback`).

## Edge Functions

| Funkcja | JWT | Rola |
|---|---|---|
| `create-user` | tak | Nowe konto albo reset hasła. Hasło wraca raz i nie jest zapisywane. |
| `search-request` | tak | Zapis wyszukiwania i POST do n8n. |
| `n8n-leads` | nie | Webhook leadów. Wymaga nagłówka `x-webhook-secret`. |

Jeśli n8n nie wyśle `done`, pierwsza paczka zamyka wyszukiwanie (`done` domyślnie true). `done: false` zostawia status `running`, żeby można było dosłać kolejne paczki.

Sekrety funkcji (ustawiane w Supabase, nie w Netlify):

- `N8N_SEARCH_WEBHOOK_URL`
- `N8N_OUTBOUND_SECRET`
- `N8N_INBOUND_SECRET`
- `SITE_URL`

## Kontrakt n8n

CRM wysyła:

```bash
curl -X POST "$N8N_SEARCH_WEBHOOK_URL" \
  -H "content-type: application/json" \
  -H "x-webhook-secret: $N8N_OUTBOUND_SECRET" \
  -d '{"search_id":1,"keyword":"dentysta","city":"Kraków","requested_by":"filip25060@gmail.com","callback_url":"https://ojyulmbktfhxzyjbvmqn.supabase.co/functions/v1/n8n-leads"}'
```

n8n odsyła leady:

```bash
curl -X POST "https://ojyulmbktfhxzyjbvmqn.supabase.co/functions/v1/n8n-leads" \
  -H "content-type: application/json" \
  -H "x-webhook-secret: $N8N_INBOUND_SECRET" \
  -d '{"search_id":1,"done":true,"leads":[{"Company_Name":"Klinika","Phone":"+48 600 100 200","Adress":"Rynek 1","City":"Kraków"}]}'
```

Bez sekretu odpowiedź to 401. Błąd wyszukiwania: `{"search_id":1,"error":"..."}`.

Akceptowane są też sama tablica leadów i pojedynczy obiekt. Aliasy pól: `Company_Name`, `Maps_url`, `Phone`, `Adress`, `Address`, `Website`, `Rating`, `Rating_count`, `Contact_Name`, `Prospect_Name`, `Email`, `City`, `initial_description`.

## Konta

Publiczna rejestracja ma być wyłączona. Aplikacja nie wysyła maili.

Pierwsze konto zakłada się w panelu Supabase albo skryptem z kluczem service role. Kolejne osoby dodaje zalogowany użytkownik w zakładce Zespół: CRM pokazuje losowe hasło raz, a przy pierwszym logowaniu trzeba ustawić własne.

W panelu Auth ustaw: wyłączone zapisy, wyłączone potwierdzanie emaila, minimalna długość hasła 10, Site URL produkcyjnego adresu. Nie konfiguruj SMTP.
