# OFI CRM — plan przebudowy

Plan dla modelu, który wykona przebudowę obecnego „Filip's CRM” (opis obecnego stanu: `explanation.md`) na **OFI CRM**. Plik opisuje docelowy produkt, decyzje, schemat danych i zadania z checklistami w kolejności wykonania. Gdzie plan coś rozstrzyga, nie zmieniaj tego bez pytania użytkownika. Gdzie zostawia wybór, wybierz najprostsze rozwiązanie.

Język kodu i komentarzy: angielski. Język UI: **wyłącznie polski** (także nazwy stage).

---

## 0. Podsumowanie decyzji (ustalone z użytkownikiem)

| Temat | Decyzja |
|---|---|
| Nazwa | **OFI CRM** |
| Logo / favicon | z https://ofi-app.pl — `https://ofi-app.pl/icon.svg` (biały zaokrąglony kwadrat, czarny napis „OFI”, Arial Black 900) |
| Hosting frontendu | **Netlify**, tylko statyczny build SPA. Zero Netlify Functions |
| Backend | **Supabase**: Postgres + RLS, Auth, Realtime, Edge Functions. Express, SQLite i Netlify Blobs znikają |
| Konta | email + hasło (Supabase Auth). Publiczna rejestracja wyłączona. **Bez maili i bez SMTP.** Każdy zalogowany może ręcznie dodać użytkownika w zakładce Zespół: CRM zakłada konto z **losowym hasłem**, pokazuje je raz do skopiowania, a nowa osoba musi je zmienić przy pierwszym logowaniu. Na start jedno konto: **filip25060@gmail.com** |
| Role | brak. Wszyscy użytkownicy są równi |
| Migracja danych ze starego CRM | **nie**. Start od pustej bazy |
| Usuwane moduły | Nowe leady (inbox), Not for this service, Stos (zadania), zakładka API / tester webhooków |
| Nowe moduły | Start (wspólny ekran: wiadomości + statystyki kont), Wyszukiwanie (keyword + miasto → n8n), Analiza (wspólny stos leadów do przesuwania) |
| Pipeline | **osobny dla każdego konta**. Lead w pipeline widzi tylko jego właściciel |
| Wyszukiwanie | **asynchroniczne**: CRM wysyła zlecenie do n8n, n8n później wrzuca leady webhookiem do Analizy |
| Analiza | wspólna dla wszystkich. Przesunięcie w prawo = lead trafia do pipeline osoby, która przesunęła. W lewo = odrzucony |
| Odrzucony lead | **zapamiętany**, blokuje ponowny import tego samego leada z n8n |
| Kosz pipeline | **zostaje, uproszczony**. Usunięcie z pipeline można cofnąć |
| Kwoty | zostają: „Umówiona kwota” i „Zarobek”. Przy wejściu na „Wygrana” zarobek = kwota z **tego samego** formularza (naprawia błąd starego CRM) |
| Wiadomości na Start | trafiają do wszystkich. Każdy odbiorca klika „Widziałem” i wiadomość znika **tylko u niego**. Autor widzi, kto już przeczytał |
| Statystyki kont | wszyscy widzą statystyki wszystkich (ranking zespołu) |
| Design | nowocześnie, przejrzyście, prosto. **Bez fioletu.** Neutralna baza + niebieski jako akcent, czerwony oszczędnie (akcje destrukcyjne, „Przegrana”, zaległe) |

---

## 1. Docelowa architektura

```
Przeglądarka / PWA (React + Vite, Netlify static)
   │  @supabase/supabase-js (anon key + JWT użytkownika)
   ▼
Supabase
   ├─ Auth           email+hasło, konta zakładane ręcznie (bez maili)
   ├─ Postgres       tabele + RLS + funkcje RPC (cała logika biznesowa)
   ├─ Realtime       leads (Analiza), messages, message_reads
   └─ Edge Functions
        ├─ create-user      dodanie konta z losowym hasłem + reset hasła (service role)
        ├─ search-request   zapis zlecenia + POST do n8n
        └─ n8n-leads        webhook przyjmujący leady od n8n
                ▲
n8n ────────────┘  (scraping Google Maps, odpowiada asynchronicznie)
```

Zasady:

- **Logika biznesowa w SQL** (funkcje `security definer` wołane przez `supabase.rpc`). Klient nie robi wieloetapowych zapisów. Każda operacja, która zmienia stage, właściciela albo status, jest jedną transakcją w jednej funkcji.
- **Historia zdarzeń** zapisywana przez te funkcje, nie przez klienta.
- **Bez pollingu co 15 s.** Realtime dla Analizy i wiadomości. Pipeline i statystyki odświeżane po własnych akcjach i przy powrocie do zakładki (`visibilitychange`).
- **Czas:** wszystkie kolumny czasu to `timestamptz`. Granice dni w statystykach liczone w strefie `Europe/Warsaw` po stronie SQL. Koniec z timestampami bez strefy.
- **Jeden backend** dla lokalnego developmentu i produkcji: lokalnie `supabase start` (Supabase CLI), produkcyjnie projekt w chmurze. Te same migracje.

### Stos

- Frontend: React 18 + Vite 6 (zostaje), JavaScript (bez przechodzenia na TS — prostota), `react-router-dom` (prawdziwe URL-e zamiast `useState('pipeline')`), `@supabase/supabase-js` v2, `@dnd-kit/core` (zostaje — kanban i swipe), `lucide-react` (ikony).
- Style: zwykły CSS z tokenami w zmiennych CSS. Bez Tailwinda i bibliotek UI. Plik `index.css` zastąpić kilkoma plikami (`tokens.css`, `base.css`, `components.css`) albo CSS per komponent — ważne, żeby nie wrócił 2300-liniowy monolit.
- Usunąć z `package.json`: `express`, `cors`, `better-sqlite3`, `@netlify/blobs`, `jsonwebtoken`, `serverless-http`, `dotenv`, `concurrently` (chyba że potrzebny do `dev`), `@dnd-kit/sortable` jeśli nieużywany.

### Struktura repo (docelowa)

Uprościć do jednego pakietu w root (bez osobnego `client/package.json`), albo zostawić `client/` — wybierz jedno i zaktualizuj `netlify.toml`. Rekomendacja: przenieść frontend do root.

```
index.html
vite.config.js
package.json
netlify.toml
public/                 icon.svg, icon-192.png, icon-512.png, apple-touch-icon.png, manifest.json, sw.js
src/
  main.jsx
  App.jsx               tylko routing + layout + AuthGate
  lib/supabase.js       createClient
  lib/stages.js         lista stage (jedyne źródło prawdy na froncie)
  lib/format.js         daty, kwoty PLN, telefony
  hooks/                useSession, useProfiles, useLeads, useAnalysisQueue, useMessages, useStats
  pages/                LoginPage, ChangePasswordPage, StartPage, AnalysisPage, PipelinePage,
                        SearchPage, TrashPage, TeamPage
  components/           Layout (sidebar/bottom nav), LeadCard, LeadDrawer, MoveDialog,
                        SwipeCard, MessageComposer, MessageItem, StatsTable, EmptyState, Toast, ...
  styles/
supabase/
  config.toml
  migrations/           SQL (schemat, RLS, funkcje, seed stage)
  functions/
    create-user/index.ts
    search-request/index.ts
    n8n-leads/index.ts
    _shared/            cors.ts, normalizeLead.ts
```

Usunąć: `server/`, `netlify/functions/`, `client/src/endpoints.js`, `client/src/api.js` (zastąpić klientem Supabase), komponenty `NewLeadsPage`, `NotForThisServicePage`, `TasksPage`, `ApiPage`, `WebhookTester`, `StageShortcuts` (zastąpione prostszym UI), `utils/activityStats.js` (statystyki liczy SQL), `data/`, `.env.example` (nowy z nowymi zmiennymi).

---

## 2. Stage (nowa lista)

Usunięte ze starej listy: Not Qualified, Qualified - Website, Qualified SEO, Not for this service, Attempt 3, Missed Call 2, Gatekeeper 2. Dodany: **Nowy**. Wszystko po polsku. Ponieważ nie ma migracji danych, używamy czystych id (bez sufiksów `_new`).

Kolejność kolumn od lewej:

| # | id | etykieta UI | kolor (kropka/pasek) | uwagi |
|---|---|---|---|---|
| 1 | `new` | Nowy | neutralny `#94a3b8` | wejście do pipeline (z Analizy i ręcznie) |
| 2 | `attempt_1` | Próba 1 | niebieski jasny `#93c5fd` | |
| 3 | `attempt_2` | Próba 2 | niebieski `#60a5fa` | |
| 4 | `missed_call` | Nieodebrane | neutralny `#cbd5e1` | |
| 5 | `gatekeeper` | Sekretariat | neutralny `#a1a1aa` | dawny Gatekeeper |
| 6 | `contact_later` | Kontakt później | bursztynowy stonowany `#fbbf24` | jedyny ciepły akcent, opcjonalnie neutralny |
| 7 | `meeting_booked` | Spotkanie umówione | niebieski `#3b82f6` | liczone w statystykach |
| 8 | `after_meeting` | Po spotkaniu | niebieski ciemny `#2563eb` | |
| 9 | `in_progress` | W realizacji | niebieski głęboki `#1d4ed8` | |
| 10 | `won` | Wygrana | zielony `#16a34a` | zapisuje zarobek |
| 11 | `lost` | Przegrana | czerwony `#dc2626` | |

Lista stage żyje w **dwóch** miejscach, które muszą być zgodne: tabela/enum w SQL (walidacja) i `src/lib/stages.js` (kolejność, etykiety, kolory). Zrób test lub check w CI/README, że są zgodne — albo trzymaj je w tabeli `stages` w bazie i frontend pobiera listę przy starcie. **Rekomendacja:** `create type lead_stage as enum (...)` w SQL + stała w `stages.js`; prościej niż tabela.

Zielony dla „Wygrana” to jedyny wyjątek od palety niebiesko-czerwonej (semantyka sukcesu). Jeśli użytkownik zechce czysto, zamienić na niebieski wypełniony.

---

## 3. Model danych (Supabase / Postgres)

Wszystkie tabele w schemacie `public`, RLS **włączone na każdej**. Id leadów `bigint generated always as identity`, użytkownicy `uuid` z `auth.users`.

### `profiles`

| kolumna | typ | uwagi |
|---|---|---|
| `id` | uuid PK, FK `auth.users(id)` on delete cascade | |
| `email` | text not null unique | kopia z auth |
| `display_name` | text not null | domyślnie część emaila przed `@`, edytowalne |
| `created_by` | uuid null FK profiles | kto dodał konto (null dla pierwszego) |
| `must_change_password` | boolean not null default true | true po utworzeniu i po resecie hasła; false po ustawieniu własnego |
| `created_at` | timestamptz default now() | |

Trigger `on auth.users insert` → insert do `profiles` (`security definer`, `set search_path = ''`).

### `leads`

Jedna tabela na wszystkie stany leada — upraszcza deduplikację (odrzucone i usunięte też blokują duplikaty).

| kolumna | typ | uwagi |
|---|---|---|
| `id` | bigint identity PK | |
| `status` | enum `lead_status`: `analysis` \| `pipeline` \| `rejected` \| `deleted` | |
| `owner_id` | uuid null FK profiles | null gdy `analysis`/`rejected`; ustawiony w `pipeline`/`deleted` |
| `stage` | `lead_stage` null | null w `analysis`/`rejected`; `new` po przejęciu |
| `company_name` | text | wymagane company **albo** prospect (check constraint) |
| `prospect_name` | text | |
| `contact_name` | text | |
| `phone` | text | |
| `email` | text | nowe pole, edytowalne (stary CRM udawał, że je zapisuje) |
| `address` | text | |
| `city` | text | z wyszukiwania |
| `website` | text | |
| `maps_url` | text | |
| `rating` | numeric | |
| `rating_count` | int | |
| `note` | text | stała notatka o leadzie (edytowalna), osobno od notatek przy przeniesieniach |
| `agreed_sum` | numeric(12,2) | umówiona kwota, PLN |
| `earnings` | numeric(12,2) | zarobek; ustawiany przy wejściu na `won` |
| `next_contact_on` | date null | opcjonalne „zadzwoń wtedy” — zastępuje usunięty Stos w minimalnej formie |
| `search_id` | bigint null FK searches | skąd przyszedł |
| `source` | text: `n8n` \| `manual` | |
| `raw` | jsonb | oryginalny payload z n8n (debug, pola typu `Processed`) |
| `phone_norm`, `website_norm`, `maps_url_norm`, `company_norm`, `prospect_norm`, `contact_norm`, `address_norm` | text, **generated always as (...) stored** | do deduplikacji, liczone funkcjami `norm_text` / `norm_phone` (immutable) |
| `claimed_at`, `decided_by` | timestamptz, uuid | kto i kiedy przesunął w Analizie |
| `deleted_at` | timestamptz null | |
| `created_at`, `updated_at` | timestamptz | `updated_at` triggerem |

Indeksy: `(status)`, `(owner_id, status, stage)`, `(status, created_at desc)`, osobne indeksy na `phone_norm`, `website_norm`, `maps_url_norm`, `company_norm` (częściowe `where ... is not null`).

Check constraints:
- `status in ('pipeline','deleted') → owner_id is not null and stage is not null`
- `status in ('analysis','rejected') → owner_id is null`
- `coalesce(company_name, prospect_name) is not null`

### `lead_events` (historia, źródło statystyk)

| kolumna | typ | uwagi |
|---|---|---|
| `id` | bigint identity PK | |
| `lead_id` | bigint FK leads on delete cascade | |
| `actor_id` | uuid null FK profiles | null dla zdarzeń z n8n |
| `type` | enum: `imported`, `created_manual`, `claimed`, `rejected`, `stage_changed`, `deleted`, `restored`, `edited` | |
| `from_stage`, `to_stage` | `lead_stage` null | |
| `note` | text | opis przy przeniesieniu |
| `amount` | numeric null | kwota wpisana przy tym ruchu |
| `created_at` | timestamptz default now() | |

Indeksy: `(lead_id, created_at desc)`, `(actor_id, type, created_at)`.

Usunięcie leada do kosza **nie kasuje** historii (inaczej niż w starym CRM). Trwałe usunięcie z kosza kasuje kaskadowo.

### `searches`

| kolumna | typ | uwagi |
|---|---|---|
| `id` | bigint identity PK | |
| `keyword` | text not null | np. „dentysta” |
| `city` | text not null | np. „Kraków” |
| `requested_by` | uuid FK profiles | |
| `status` | enum: `pending`, `running`, `done`, `failed` | |
| `leads_received` | int default 0 | ile przyszło |
| `leads_skipped` | int default 0 | ile odrzucono jako duplikaty |
| `error` | text null | |
| `created_at`, `finished_at` | timestamptz | |

### `messages` i `message_reads`

`messages`: `id`, `author_id`, `body` (text, 1–1000 znaków), `kind` (enum `info` \| `tip` \| `win` — opcjonalna ikonka: „Spróbuj tego”, „Umówiłem spotkanie”), `created_at`.

`message_reads`: `message_id` FK on delete cascade, `user_id`, `read_at`, PK `(message_id, user_id)`.

Wiadomość jest widoczna na Start dla użytkownika U, gdy `author_id <> U` i brak wiersza w `message_reads` dla U. Autor widzi swoje wiadomości w sekcji „Wysłane” z listą „Widzieli: Anna, Piotr” / „Jeszcze nie: Kasia”, dopóki wszyscy nie przeczytają (potem znika też u autora albo po 7 dniach — wybierz: **znika u autora, gdy przeczytali wszyscy obecni użytkownicy**).

### RLS — reguły

| tabela | select | insert | update | delete |
|---|---|---|---|---|
| `profiles` | każdy zalogowany | — (trigger) | tylko własny wiersz (`display_name`) | — |
| `leads` | `status = 'analysis'` **lub** `owner_id = auth.uid()` | — (tylko RPC / edge function) | — (tylko RPC) | — (tylko RPC) |
| `lead_events` | gdy lead jest widoczny dla użytkownika (exists na `leads` z tą samą regułą) | — | — | — |
| `searches` | każdy zalogowany | — (edge function) | — | — |
| `messages` | każdy zalogowany | `author_id = auth.uid()` | — | własne |
| `message_reads` | każdy zalogowany | `user_id = auth.uid()` | — | — |

Polityki pisać z `(select auth.uid())` (wydajność), rola `authenticated`. Anonimowy nie widzi nic. Uruchomić `get_advisors` (security + performance) po migracjach.

### Funkcje RPC (`security definer`, `set search_path = ''`, sprawdzają `auth.uid() is not null`)

| funkcja | co robi |
|---|---|
| `claim_lead(p_lead_id)` | atomowo: `update leads set status='pipeline', owner_id=uid, stage='new', claimed_at=now(), decided_by=uid where id=p_lead_id and status='analysis'`. Jeśli 0 wierszy → błąd `already_taken`. Event `claimed` |
| `reject_lead(p_lead_id)` | `status='rejected'`, `decided_by=uid`, tylko z `analysis`. Event `rejected` |
| `move_lead(p_lead_id, p_to_stage, p_note, p_amount, p_next_contact_on)` | tylko właściciel i `status='pipeline'`. Ustawia stage; jeśli `p_amount` nie null → `agreed_sum = p_amount`; jeśli `p_to_stage = 'won'` → `earnings = coalesce(p_amount, agreed_sum)`; jeśli wychodzi z `won` → `earnings = null`. Ustawia/czyści `next_contact_on`. Event `stage_changed` z note i amount |
| `update_lead(p_lead_id, p_fields jsonb)` | whitelista: `company_name, prospect_name, contact_name, phone, email, address, city, website, note, agreed_sum, next_contact_on`. Tylko właściciel. Event `edited` (bez szczegółów albo z listą zmienionych kluczy) |
| `create_manual_lead(p_fields jsonb, p_note)` | dedupe (patrz niżej) → insert `status='pipeline', owner_id=uid, stage='new', source='manual'`. Event `created_manual` |
| `delete_lead(p_lead_id)` | właściciel, `pipeline → deleted`, `deleted_at=now()`. Event `deleted` |
| `restore_lead(p_lead_id)` | właściciel, `deleted → pipeline`, stage bez zmian. Event `restored` |
| `purge_lead(p_lead_id)` | właściciel, tylko `deleted` → trwały delete |
| `find_duplicate(p_fields jsonb, p_exclude_id bigint default null)` | zwraca `id, status, matched_fields[]` pierwszego duplikatu albo nic. Używana przez `create_manual_lead` i edge function `n8n-leads` |
| `team_stats(p_from date, p_to date)` | agregaty per użytkownik (patrz sekcja 8). Zwraca tylko liczby, nie leady innych osób |

Każdą funkcję: `revoke execute ... from public, anon; grant execute ... to authenticated`. `find_duplicate` dodatkowo dla `service_role`.

### Deduplikacja (przeniesiona z `server/db/leadUtils.js` do SQL)

Reguły bez zmian względem starego CRM, tylko w SQL:

- Normalizacja: trim, lower, zbite spacje; `'-'` = puste; telefon = same cyfry (dodatkowo: obetnij prefiks `48`, jeśli zostaje 9 cyfr — żeby `+48 600…` i `600…` były tym samym). Website: bez `http(s)://`, `www.`, końcowego `/`.
- Duplikat, gdy zgadza się **silne** pole (`phone`, `maps_url`, `website`) albo **co najmniej dwa** z: `company_name`, `prospect_name`, `contact_name`, `phone`, `maps_url`, `website`, `address`.
- Progi: company i prospect od 3 znaków, address od 6. Puste nigdy nie matchuje.
- Porównanie względem **wszystkich statusów** (`analysis`, `pipeline`, `rejected`, `deleted`) — odrzucony i usunięty blokują ponowny import.

Implementacja: najpierw zawęź kandydatów (`where phone_norm = x or website_norm = y or maps_url_norm = z or company_norm = c or address_norm = a ...`) po indeksach, potem policz dopasowania w SQL dla kandydatów.

Uwaga do UI: duplikat z cudzego pipeline blokuje dodanie, ale komunikat **nie** może ujawniać szczegółów cudzego leada. Pokaż: „Ten lead jest już w CRM (pipeline innej osoby / odrzucony / w koszu)”.

---

## 4. Kontrakty n8n

Stare webhooki (`/api/webhook/leads`, `/api/webhook/tasks`, `/api/webhook/test`) znikają. Po wdrożeniu **trzeba przepiąć workflow n8n** — zapisz to w checkliście wdrożenia i w README.

### 4.1 CRM → n8n (zlecenie wyszukiwania)

Edge function `search-request` (wołana z frontu z JWT użytkownika):

1. Waliduje `keyword` i `city` (trim, 2–80 znaków).
2. Insert do `searches` ze `status='pending'`.
3. `POST` na `N8N_SEARCH_WEBHOOK_URL` z nagłówkiem `x-webhook-secret: N8N_OUTBOUND_SECRET`:

```json
{
  "search_id": 42,
  "keyword": "dentysta",
  "city": "Kraków",
  "requested_by": "filip25060@gmail.com",
  "callback_url": "https://<project>.supabase.co/functions/v1/n8n-leads"
}
```

4. Jeśli n8n odpowie 2xx → `status='running'`. Jeśli nie → `status='failed'`, `error` z treścią i błąd do UI.
5. Zwraca `{ search }`.

Limit: maks. 1 aktywne (`pending`/`running`) wyszukiwanie na użytkownika naraz, żeby nie zasypać n8n. Wyszukiwanie `running` dłużej niż 30 min traktuj w UI jako „przekroczono czas” (bez crona — wystarczy warunek w widoku).

### 4.2 n8n → CRM (leady)

Edge function `n8n-leads`, `verify_jwt = false` w `supabase/config.toml`, autoryzacja nagłówkiem `x-webhook-secret: N8N_INBOUND_SECRET` (porównanie stałoczasowe). Brak/zły sekret → 401. Sekret **zawsze wymagany** (inaczej niż w starym CRM, gdzie pusty sekret otwierał webhook).

Body — akceptuj wszystkie trzy formy:

```json
{ "search_id": 42, "done": true, "leads": [ { ... }, { ... } ] }
```
```json
[ { ... }, { ... } ]
```
```json
{ ... }
```

Pola leada — te same aliasy co w starym CRM (n8n już je wysyła). Normalizacja w `_shared/normalizeLead.ts`, pierwsze niepuste:

| kanoniczne | aliasy |
|---|---|
| `company_name` | `Company_Name` |
| `maps_url` | `Maps_url` |
| `phone` | `Phone` |
| `address` | `Adress`, `Address` |
| `website` | `Website` |
| `rating` | `Rating` |
| `rating_count` | `Rating_count` |
| `contact_name` | `Contact_Name` |
| `prospect_name` | `Prospect_Name` |
| `email` | `Email` |
| `city` | `City` (fallback: `city` z rekordu `searches`) |
| `note` | `initial_description`, `description`, `note` |

`Processed` i wszystko inne ląduje w `raw`.

Przetwarzanie (inaczej niż w starym CRM — duplikat **nie przerywa** paczki):

- Dla każdego leada: brak company i prospect → `skipped: invalid`; duplikat → `skipped: duplicate`; inaczej insert `status='analysis', source='n8n', search_id`. Event `imported`.
- Aktualizacja `searches.leads_received` / `leads_skipped`. Jeśli `done: true` (albo brak `search_id`... wtedy nic) → `status='done', finished_at=now()`. Jeśli n8n nie wysyła `done`, ustaw `done` przy pierwszej paczce — udokumentuj, którą opcję wybrałeś.
- Odpowiedź 200: `{ "created": 12, "skipped": { "duplicate": 3, "invalid": 1 }, "ids": [...] }`.
- Opcjonalny endpoint błędu: body `{ "search_id": 42, "error": "..." }` → `status='failed'`.

Pozostaw w README przykładowe wywołanie `curl` dla obu kierunków.

---

## 5. Auth i dodawanie użytkowników (bez maili)

Aplikacja **nie wysyła żadnych maili**. Nie konfiguruj SMTP i nie używaj `inviteUserByEmail`, `resetPasswordForEmail` ani magic linków — domyślna poczta Supabase dociera tylko do członków zespołu projektu i ma limit kilku maili na godzinę. Konta zakłada się ręcznie, hasło przekazuje się poza aplikacją (SMS, WhatsApp, osobiście).

Konfiguracja Supabase Auth:

- Provider Email włączony, **„Allow new users to sign up” = off** (nikt obcy nie założy konta).
- **„Confirm email” = off** — konta tworzone przez admin API są od razu potwierdzone, żaden mail nie wychodzi.
- Minimalna długość hasła: 10 znaków.
- `Site URL`: produkcyjny URL Netlify (Redirect URLs nie są potrzebne, bo nie ma linków z maili).

Edge function `create-user` (`verify_jwt = true`, wymaga zalogowanego użytkownika, używa klucza service role). Dwie akcje:

- `{ "action": "create", "email": "...", "display_name": "..." }`
  1. Walidacja emaila (lowercase, trim, format), sprawdzenie, że nie ma go w `profiles` → inaczej 409 „Użytkownik z tym emailem już istnieje”.
  2. Wygenerowanie losowego hasła: 16 znaków z `crypto.getRandomValues`, alfabet bez mylących znaków (bez `0 O l 1 I`), np. format `xxxx-xxxx-xxxx-xxxx` dla łatwego przepisania.
  3. `supabase.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { display_name, created_by: <uid wołającego> } })`.
  4. Trigger tworzy `profiles` z `created_by` i `must_change_password = true`.
  5. Odpowiedź `{ user: { id, email, display_name }, password }`. **Hasło nie jest nigdzie zapisywane** (ani w bazie, ani w logach funkcji) — zwracane tylko raz.
- `{ "action": "reset_password", "user_id": "..." }`
  1. Nie można resetować własnego hasła tą drogą (do tego jest zmiana hasła w profilu).
  2. Nowe losowe hasło → `supabase.auth.admin.updateUserById(user_id, { password })`, `must_change_password = true`, wylogowanie jego sesji (`auth.admin.signOut` dla tego użytkownika, jeśli dostępne w używanej wersji SDK; inaczej pomiń).
  3. Odpowiedź `{ password }`.
- Rate limit: maks. 10 nowych kont na wołającego na dobę (liczone po `profiles.created_by` + `created_at`).

Bootstrap pierwszego konta **filip25060@gmail.com**: w panelu Supabase **Authentication → Users → Add user → Create new user**, email + losowe hasło, zaznaczone **Auto Confirm User**. Hasło przekaż użytkownikowi w podsumowaniu pracy. Trigger utworzy profil z `must_change_password = true`, więc Filip ustawi własne hasło przy pierwszym logowaniu. Alternatywnie skrypt `scripts/create-first-user.mjs` z kluczem service role z `.env.local` (nie commitować klucza).

Wymuszenie zmiany hasła:

- Po zalogowaniu `AuthGate` czyta `profiles.must_change_password`. Jeśli `true`, każda trasa przekierowuje na `/zmien-haslo` i nie da się z niej wyjść poza „Wyloguj”.
- `/zmien-haslo`: nowe hasło + powtórzenie (min. 10 znaków), opcjonalnie nazwa wyświetlana. `supabase.auth.updateUser({ password })`, potem RPC `mark_password_changed()` (security definer, ustawia `must_change_password = false` dla `auth.uid()`). Klient **nie** może sam aktualizować `must_change_password` — polityka update na `profiles` pozwala tylko na `display_name` (grant kolumnowy).
- Ta sama strona dostępna dobrowolnie z menu profilu („Zmień hasło”).

Strony:

- `/logowanie` — email + hasło. Zamiast „Nie pamiętasz hasła?” tekst: „Nie pamiętasz hasła? Poproś osobę z zespołu o nowe hasło.”
- `/zmien-haslo` — jak wyżej.
- `/zespol` — lista użytkowników + „Dodaj użytkownika” + „Nowe hasło” przy każdej osobie (patrz sekcja 6).

- Sesja: domyślna sesja Supabase z odświeżaniem tokenu (użytkownik zostaje zalogowany na tygodnie — wymaganie z poprzedniej wersji).
- Wylogowanie w menu profilu.

---

## 6. Ekrany i UX

### Nawigacja

Desktop: wąski lewy sidebar (logo OFI, ikony + etykiety). Mobile (< 768 px): dolny pasek z 4–5 ikonami. Kolejność:

1. **Start** `/`
2. **Analiza** `/analiza` — badge z liczbą leadów w kolejce
3. **Pipeline** `/pipeline`
4. **Wyszukiwanie** `/wyszukiwanie`
5. Menu profilu (avatar z inicjałami): Zespół `/zespol`, Kosz `/kosz`, Zmień hasło `/zmien-haslo`, Motyw jasny/ciemny, Wyloguj

Przycisk „+ Dodaj lead” w nagłówku Pipeline (nie globalnie).

### Start `/`

Wspólny dla wszystkich. Układ: duża sekcja wiadomości na górze, statystyki zespołu pod nią.

- **Composer**: jedno pole tekstowe + szybkie chipy szablonów („Spróbuj tego: …”, „Umówiłem spotkanie z …”, „Wygrana! …”) wstawiające początek tekstu i ustawiające `kind`. Enter wysyła, Shift+Enter nowa linia.
- **Nowe wiadomości**: karty od innych osób (autor, czas względny „5 min temu”, treść). Przycisk „Widziałem ✓” → insert `message_reads`, karta znika z animacją. Realtime: nowe wiadomości pojawiają się bez odświeżania.
- **Wysłane przez Ciebie** (zwijane): z „Widzieli: …”.
- Pusty stan: „Brak nowych wiadomości”.
- **Statystyki zespołu**: przełącznik zakresu Dziś / 7 dni / 30 dni / Ten miesiąc. Tabela (mobile: karty) per użytkownik, posortowana po spotkaniach: Przeanalizowane, Wzięte, Kontakty, Spotkania, Wygrane, Zarobek. Wiersz bieżącego użytkownika wyróżniony. Nad tabelą 3–4 kafle sumy zespołu.

### Wyszukiwanie `/wyszukiwanie`

- Formularz w jednej linii: „Słowo kluczowe” + „Miasto” + „Szukaj”. Podpowiedzi ostatnio używanych miast (z `searches`).
- Po wysłaniu: wiersz na liście „Dentysta · Kraków — szukam…” ze spinnerem; Realtime albo odświeżenie co 10 s **tylko gdy** jest aktywne wyszukiwanie.
- Lista ostatnich wyszukiwań całego zespołu: kto, kiedy, status, „12 nowych · 3 duplikaty”, przycisk „Przejdź do Analizy”.
- Błąd n8n pokazany po ludzku: „Nie udało się uruchomić wyszukiwania. Spróbuj ponownie.”

### Analiza `/analiza`

Wspólny stos leadów `status='analysis'`, najstarsze pierwsze (FIFO — sprawiedliwie, nic nie gnije na dnie). Opcjonalny filtr po wyszukiwaniu (chip „Dentysta · Kraków”).

- Jedna duża karta na środku (następne 2 widoczne pod spodem jako stos): firma, ocena ★ + liczba opinii, adres, telefon, strona (link), mapa (link), miasto, z jakiego wyszukiwania.
- **Przeciągnij w prawo → do mojego pipeline** (niebieski znacznik „Biorę”). **W lewo → odrzuć** (czerwony znacznik „Odrzuć”). Próg ~120 px albo szybki flick. Karta podąża za palcem/myszą z lekką rotacją. Zrób to na `@dnd-kit/core` albo na zwykłych pointer events (prościej i płynniej dla swipe — rekomendacja: własny hook `useSwipe` na pointer events).
- Przyciski pod kartą dla myszy i dostępności: ✕ Odrzuć / ✓ Biorę. Klawiatura: ← odrzuć, → biorę, Z cofnij.
- **Cofnij** (toast przez 5 s) po odrzuceniu: RPC `undo_reject(p_lead_id)` (tylko autor decyzji, tylko w ciągu 5 min) — dodaj tę funkcję. Po wzięciu cofnięcie = `release_lead` (wraca do analysis, event usunięty albo `released`) — opcjonalne, zrób jeśli proste.
- Konflikt: dwie osoby biorą ten sam lead → druga dostaje toast „Ktoś był szybszy” i karta znika.
- Realtime na `leads` (filtr `status=eq.analysis`): nowe leady dochodzą na koniec stosu, wzięte/odrzucone przez innych znikają.
- Pusty stan: „Kolejka pusta. Uruchom wyszukiwanie” + przycisk do `/wyszukiwanie`.

### Pipeline `/pipeline`

Tylko leady `owner_id = me, status='pipeline'`.

**Desktop:** kanban z 11 kolumnami, przewijany poziomo. Ulepszenia względem starego:
- Kolumny węższe (~260 px), nagłówek przyklejony: nazwa, licznik, kolorowa kropka. Kolumny `won`/`lost` domyślnie zwinięte do wąskiego paska z licznikiem (klik rozwija).
- Pasek nad tablicą: wyszukiwarka (firma/telefon/miasto), filtr „Do kontaktu dziś/zaległe” (po `next_contact_on`), przycisk „+ Dodaj lead”.
- Drag & drop karty między kolumnami → **lekki** dialog przeniesienia (patrz niżej). Upuszczenie od razu przesuwa kartę optymistycznie; dialog można zamknąć Esc = zapis bez notatki? **Nie** — Esc anuluje i karta wraca. Enter = zapisz.
- Klik karty → panel boczny (drawer) ze szczegółami, nie modal na środku.

**Mobile:** kanban jest niewygodny na telefonie. Zamiast tego: poziomy pasek chipów stage (z licznikami) + lista kart wybranego stage. Na karcie przycisk „Przenieś” otwiera bottom sheet z listą stage. Telefon na karcie jako duży przycisk `tel:`.

**Karta leada:** firma (pogrubiona), miasto, telefon (klikalny), ostatnia notatka (1 linia, wyszarzona), znaczniki: „Kontakt: dziś / jutro / zaległe 3 dni” (czerwony tylko dla zaległych), „Na etapie od 5 dni” gdy ≥ 2 dni (subtelnie), kwota: „Umówione 4 000 zł” albo na `won` „Zarobek 4 000 zł”. Logika kwot jedna, w `format.js`: na `won` pokazuj `earnings`, w pozostałych `agreed_sum`.

**Dialog przeniesienia** (`MoveDialog`):
- Nagłówek „Nowy → Próba 1”.
- Notatka (textarea, autofocus, opcjonalna).
- „Następny kontakt” — szybkie przyciski Jutro / Za 3 dni / Za tydzień / data / brak. Domyślnie pokazany przy `attempt_*`, `missed_call`, `gatekeeper`, `contact_later`, `after_meeting`.
- „Umówiona kwota (zł)” — pokazana przy `meeting_booked`, `after_meeting`, `in_progress`, `won`. Przy `won` etykieta „Zarobek (zł)”, prefill z `agreed_sum`, podpis „Ta kwota zostanie zapisana jako zarobek”.
- Jeden przycisk „Przenieś”. Woła `move_lead` (jedna transakcja).

**Panel szczegółów (drawer):**
- Edytowalne inline (zapis na blur przez `update_lead`): firma, osoba kontaktowa, telefon, email, adres, miasto, strona, notatka, umówiona kwota, następny kontakt. Wszystkie te pola **naprawdę się zapisują** (w starym CRM imię/nazwisko/email udawały zapis).
- Linki: Zadzwoń, Strona, Mapa.
- Szybkie „Przenieś do…” (select stage → MoveDialog).
- Oś czasu historii (`lead_events`): data, typ, z → do, notatka, kwota.
- „Usuń do kosza” na dole, czerwony tekstowy przycisk, bez strasznego confirmu — z toastem „Przeniesiono do kosza · Cofnij”.

**Dodaj lead ręcznie:** prosty dialog: firma lub prospekt (jedno wymagane), telefon, osoba, email, miasto, strona, notatka. Wchodzi na `new`. Błąd duplikatu po polsku (patrz sekcja 3).

### Kosz `/kosz`

Moje leady `status='deleted'`, najnowsze usunięcia na górze. Akcje: Przywróć (wraca na ten sam stage, z historią) / Usuń na stałe (confirm). Informacja: „Leady w koszu blokują ponowne dodanie tego samego klienta z wyszukiwania.”

### Zespół `/zespol`

Lista użytkowników: nazwa, email, od kiedy, kto dodał, status „Czeka na zmianę hasła” (gdy `must_change_password = true`). Edycja własnej nazwy wyświetlanej.

- **„Dodaj użytkownika”** — dialog: email + nazwa wyświetlana → `create-user` (`action: create`). Po sukcesie dialog pokazuje ekran z danymi logowania:
  - email, wygenerowane hasło dużą czcionką monospace, adres CRM,
  - przycisk **„Kopiuj dane logowania”** kopiujący gotowy tekst: „Konto w OFI CRM: <url> · login: <email> · hasło: <hasło> · przy pierwszym logowaniu ustawisz własne hasło”,
  - ostrzeżenie: „Hasło jest widoczne tylko teraz. Po zamknięciu okna trzeba będzie wygenerować nowe.”
- **„Nowe hasło”** przy każdej osobie poza sobą — confirm „Wygenerować nowe hasło dla Anny? Obecne przestanie działać.” → `create-user` (`action: reset_password`) → ten sam ekran z hasłem do skopiowania.
- Usuwanie kont poza zakresem (panel Supabase).

---

## 7. Design system

Cel: czysto, dużo powietrza, mało koloru, czytelność na telefonie. Inspiracja: Linear / Vercel dashboard. **Żadnego fioletu, gradientów i glow** (stare `--accent: #a855f7`, `--accent-glow`, `--login-gradient` usunąć).

Tokeny (`src/styles/tokens.css`), oba motywy, domyślnie **ciemny** (zostaje z poprzedniej wersji), przełącznik w menu, zapis w `localStorage['ofi-crm-theme']`, fallback `prefers-color-scheme`:

| token | ciemny | jasny |
|---|---|---|
| `--bg` | `#0b0d10` | `#f7f8fa` |
| `--surface` | `#13161b` | `#ffffff` |
| `--surface-2` | `#1a1e25` | `#f1f3f6` |
| `--border` | `#262b33` | `#e3e6eb` |
| `--text` | `#e9ecf1` | `#0f1720` |
| `--text-muted` | `#8a93a3` | `#5b6573` |
| `--accent` (niebieski) | `#3b82f6` | `#2563eb` |
| `--accent-soft` | `rgba(59,130,246,.14)` | `rgba(37,99,235,.08)` |
| `--danger` (czerwony) | `#ef4444` | `#dc2626` |
| `--danger-soft` | `rgba(239,68,68,.14)` | `rgba(220,38,38,.08)` |
| `--success` | `#22c55e` | `#16a34a` |

- Font: `Inter` (self-hosted albo `@fontsource/inter`), fallback system-ui. Rozmiary: 13 / 14 (bazowy) / 16 / 20 / 28. Liczby w statystykach `font-variant-numeric: tabular-nums`.
- Promienie: 8 px (inputy, przyciski), 12 px (karty), 16 px (dialogi).
- Cienie minimalne; separacja głównie borderem.
- Niebieski tylko dla: głównego przycisku, aktywnej zakładki, linków, fokusu, znacznika „Biorę”. Czerwony tylko dla: usuwania, „Odrzuć”, „Przegrana”, zaległego kontaktu, błędów.
- Dotyk: cele min. 44 px na mobile. Focus ring widoczny (`:focus-visible`).
- Animacje krótkie (150–200 ms), `prefers-reduced-motion` respektowane.
- Puste stany z jedną linijką tekstu i jedną akcją. Szkielety (skeleton) zamiast spinnerów przy ładowaniu list.
- Toasty w prawym dolnym rogu (mobile: nad dolną nawigacją), z akcją „Cofnij” gdzie ma sens.

Branding:
- `public/icon.svg` = SVG z ofi-app.pl (pobierz: `curl -o public/icon.svg https://ofi-app.pl/icon.svg`). W ciemnym motywie biały kwadrat z czarnym „OFI” wygląda dobrze jako logo w sidebarze.
- Wygeneruj PNG 192, 512 i `apple-touch-icon` 180 z SVG (np. `npx @resvg/resvg-js-cli` albo `sharp`). Uwaga: SVG używa fontu Arial Black — przy rasteryzacji upewnij się, że font jest dostępny albo zamień tekst na ścieżki, inaczej napis wyjdzie innym fontem.
- `manifest.json`: `name: "OFI CRM"`, `short_name: "OFI CRM"`, `theme_color` / `background_color` = `--bg` ciemnego motywu, ikony jak wyżej, `display: standalone`, `lang: pl`.
- `index.html`: `<title>OFI CRM</title>`, favicon SVG + PNG fallback, `apple-mobile-web-app-title` = „OFI CRM”.
- Service worker: nowa nazwa cache `ofi-crm-v1`, **nie** cache'uje żądań do `*.supabase.co`. Strategia: network-first dla `index.html`, cache-first dla zahashowanych assetów. Przy nowej wersji pokazuj toast „Dostępna nowa wersja · Odśwież”. Rozważ `vite-plugin-pwa` zamiast ręcznego `sw.js` (prościej, poprawne wersjonowanie) — rekomendacja: tak.

---

## 8. Statystyki — definicje

Liczone w SQL w `team_stats(p_from, p_to)` z `lead_events`, granice dni w `Europe/Warsaw`, zakres `[p_from 00:00, p_to + 1 dzień 00:00)`. Liczymy **unikalne leady** per metryka per użytkownik (jak w starym CRM), nie liczbę ruchów.

| metryka | reguła |
|---|---|
| Przeanalizowane | eventy `claimed` + `rejected` z `actor_id = user` |
| Wzięte | eventy `claimed` |
| Kontakty | `stage_changed` z `from_stage <> to_stage`, z wyłączeniem `new → lost` (odrzucenie bez kontaktu nie jest kontaktem) |
| Spotkania | `stage_changed` z `to_stage = 'meeting_booked'` |
| Wygrane | `stage_changed` z `to_stage = 'won'` |
| Zarobek | suma `leads.earnings` leadów użytkownika, które weszły na `won` w zakresie i nadal są na `won` (bez kosza) |
| W pipeline (stan bieżący, bez zakresu) | liczba `status='pipeline'` i rozkład po stage |

Zwracaj też wiersze użytkowników z zerami (left join z `profiles`). Wykres liniowy ze starego CRM nie jest wymagany — jeśli zostaje czas, mały sparkline „Kontakty dziennie” na Start.

---

## 9. Zadania — kolejność wykonania i checklisty

74 zadania, numerowane od 1. Podpunkty wcięte należą do zadania nad nimi i nie mają własnego numeru. Pracuj na branchu `ofi-crm`. Po każdej fazie aplikacja ma się budować.

### Faza 0 — przygotowanie

- [x] **1.** Przeczytaj `explanation.md` i ten plik w całości.
- [x] **2.** Załóż branch `ofi-crm`.
- [ ] **3.** Zainstaluj Supabase CLI (`brew install supabase/tap/supabase`), sprawdź Docker (potrzebny do `supabase start`).
- [x] **4.** Załóż projekt Supabase **„ofi-crm”** w regionie UE (Frankfurt, `eu-central-1`), w organizacji `gxwbxcveooehugbgylza` (filip25060@gmail.com). Przez MCP Supabase: `get_cost` → `confirm_cost` → `create_project`. Nie używaj projektu `PP_Estate`. Ref: `ojyulmbktfhxzyjbvmqn`.
- [ ] **5.** `supabase init`, `supabase link --project-ref <ref>`.
- [x] **6.** Zapisz `SUPABASE_URL` i publishable/anon key (`get_project_url`, `get_publishable_keys`) do `.env.local` jako `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. Nowy `.env.example` bez wartości.

### Faza 1 — sprzątanie repo

- [x] **7.** Usuń `server/`, `netlify/functions/`, `data/` (jeśli jest), komponenty i pliki wymienione w sekcji 1.
- [x] **8.** Przenieś frontend do root (albo zostaw `client/` — zdecyduj raz) i scal `package.json`.
- [x] **9.** Usuń zależności backendowe, dodaj `@supabase/supabase-js`, `react-router-dom`, `lucide-react`, `@fontsource/inter`, (opcjonalnie) `vite-plugin-pwa`.
- [x] **10.** Zaktualizuj `netlify.toml`: build `npm ci && npm run build`, publish `dist`, Node 20, **bez** `functions` i **bez** redirectu `/api/*`; zostaje SPA fallback `/* → /index.html 200`. Dodaj nagłówki: `Cache-Control: public, max-age=31536000, immutable` dla `/assets/*`, `no-cache` dla `/index.html` i `/sw.js`.
- [x] **11.** `npm run build` przechodzi (z pustym szkieletem aplikacji).

### Faza 2 — baza danych (migracje)

Przed pisaniem SQL wczytaj skill `supabase-postgres-best-practices`.

- [x] **12.** Migracja `001_types.sql`: enumy `lead_status`, `lead_stage` (kolejność z sekcji 2), `lead_event_type`, `search_status`, `message_kind`.
- [x] **13.** Migracja `002_helpers.sql`: `norm_text(text)`, `norm_phone(text)`, `norm_url(text)` jako `immutable`, trigger `set_updated_at`.
- [x] **14.** Migracja `003_tables.sql`: `profiles`, `searches`, `leads` (z kolumnami generated `*_norm`, check constraints), `lead_events`, `messages`, `message_reads`. Indeksy z sekcji 3.
- [x] **15.** Migracja `004_auth_trigger.sql`: trigger tworzący `profiles` z `auth.users` (`display_name` i `created_by` z `raw_user_meta_data`, `must_change_password = true`) oraz RPC `mark_password_changed()`.
- [x] **16.** Migracja `005_rls.sql`: włącz RLS na wszystkich tabelach, polityki z tabeli w sekcji 3.
- [x] **17.** Migracja `006_functions.sql`: `find_duplicate`, `claim_lead`, `reject_lead`, `undo_reject`, `move_lead`, `update_lead`, `create_manual_lead`, `delete_lead`, `restore_lead`, `purge_lead`, `team_stats`. Granty jak w sekcji 3.
- [x] **18.** Migracja `007_realtime.sql`: dodaj `leads`, `messages`, `message_reads`, `searches` do publikacji `supabase_realtime`.
- [ ] **19.** `supabase db reset` lokalnie przechodzi.
- [x] **20.** Testy SQL (pgTAP w `supabase/tests/` albo skrypt SQL uruchamiany ręcznie) dla minimum:
  - [ ] użytkownik A nie widzi pipeline B (select zwraca 0),
  - [ ] obaj widzą `analysis`,
  - [ ] `claim_lead` drugi raz → błąd `already_taken`,
  - [ ] `move_lead` na `won` z kwotą 5000 → `earnings = 5000` (także gdy wcześniej `agreed_sum` był null),
  - [ ] wyjście z `won` czyści `earnings`,
  - [ ] duplikat po telefonie `+48 600 100 200` vs `600100200` wykryty; odrzucony lead blokuje import,
  - [ ] dwa słabe pola (firma + adres) = duplikat, jedno słabe = nie,
  - [ ] `team_stats` nie liczy `new → lost` jako kontaktu,
  - [ ] użytkownik nie może sam ustawić `must_change_password = false` zwykłym update (tylko przez `mark_password_changed()`).
- [x] **21.** `supabase db push` na projekt w chmurze. `get_advisors` (security i performance) — zero ostrzeżeń krytycznych.
- [ ] **22.** `generate_typescript_types` niepotrzebne (JS), ale można zapisać do `supabase/types.ts` jako dokumentację.

### Faza 3 — Edge Functions

- [x] **23.** `_shared/cors.ts` (origin: produkcja Netlify + localhost), `_shared/normalizeLead.ts` (aliasy z sekcji 4.2).
- [ ] **24.** `create-user` (sekcja 5): akcje `create` i `reset_password`. Testuj lokalnie `supabase functions serve`. Sprawdź, że hasło nie trafia do logów funkcji.
- [x] **25.** `search-request` (sekcja 4.1).
- [x] **26.** `n8n-leads` (sekcja 4.2), `verify_jwt = false` w `config.toml`.
- [ ] **27.** Sekrety: `supabase secrets set N8N_SEARCH_WEBHOOK_URL=... N8N_OUTBOUND_SECRET=... N8N_INBOUND_SECRET=... SITE_URL=...`. Wygeneruj losowe sekrety (`openssl rand -hex 32`) i przekaż użytkownikowi do n8n.
- [x] **28.** Deploy: `supabase functions deploy create-user search-request n8n-leads`.
- [ ] **29.** Test `curl` na `n8n-leads`: bez sekretu 401; paczka 3 leadów z jednym duplikatem → `created: 2, skipped.duplicate: 1`; aliasy `Company_Name`, `Adress` działają.

### Faza 4 — Auth na froncie

- [x] **30.** `src/lib/supabase.js`, hook `useSession` (onAuthStateChange), `AuthGate` przekierowujący na `/logowanie`.
- [x] **31.** `LoginPage` (bez „Nie pamiętasz hasła?” jako linku — tylko tekst z sekcji 5), `ChangePasswordPage`, wymuszenie `/zmien-haslo` przy `must_change_password = true`.
- [ ] **32.** W panelu Supabase: wyłącz rejestrację, wyłącz „Confirm email”, min. długość hasła 10, Site URL. **Nie** konfiguruj SMTP.
- [ ] **33.** Utwórz konto **filip25060@gmail.com** z losowym hasłem (sekcja 5, bootstrap). Sprawdź: logowanie → wymuszona zmiana hasła → po zmianie dostęp do aplikacji, `must_change_password = false`.
- [x] **34.** `TeamPage`: „Dodaj użytkownika” i „Nowe hasło” przez `create-user`, ekran z hasłem do skopiowania.

### Faza 5 — layout i design system

- [x] **35.** Tokeny, base, komponenty bazowe: `Button` (primary/secondary/ghost/danger), `Input`, `Textarea`, `Dialog`, `Drawer`, `BottomSheet`, `Toast`, `Badge`, `Avatar`, `EmptyState`, `Skeleton`.
- [x] **36.** `Layout`: sidebar desktop + dolny pasek mobile, menu profilu, przełącznik motywu.
- [x] **37.** Branding: ikony, manifest, `index.html` (sekcja 7).

### Faza 6 — Wyszukiwanie i Analiza

- [x] **38.** `SearchPage`: formularz, lista wyszukiwań zespołu, statusy, Realtime/odświeżanie tylko przy aktywnym.
- [x] **39.** `useAnalysisQueue`: pobranie `status='analysis' order by created_at`, subskrypcja Realtime (insert/update/delete).
- [x] **40.** `SwipeCard` + `useSwipe` (pointer events, próg, rotacja, animacja wylotu), przyciski, skróty klawiszowe.
- [x] **41.** Obsługa `already_taken`, toast „Cofnij” po odrzuceniu.
- [x] **42.** Badge z liczbą w nawigacji.

### Faza 7 — Pipeline

- [x] **43.** `useLeads` (moje `pipeline`), aktualizacje optymistyczne z rollbackiem przy błędzie RPC.
- [x] **44.** Kanban desktop (dnd-kit), zwijane `won`/`lost`, pasek wyszukiwania i filtru.
- [x] **45.** Widok mobile: chipy stage + lista + bottom sheet „Przenieś”.
- [x] **46.** `LeadCard`, `MoveDialog`, `LeadDrawer` (edycja inline, historia, usuwanie z Cofnij).
- [x] **47.** Dialog ręcznego dodania leada (`create_manual_lead`), komunikaty duplikatu bez ujawniania cudzych danych.
- [x] **48.** `TrashPage`.

### Faza 8 — Start

- [x] **49.** `useMessages`: nieprzeczytane od innych + moje wysłane z odczytami, Realtime na `messages` i `message_reads`.
- [x] **50.** Composer z chipami szablonów, `MessageItem` z „Widziałem”.
- [x] **51.** `useStats` + `team_stats`, przełącznik zakresu, tabela/karty, kafle sum.

### Faza 9 — PWA i dopracowanie

- [x] **52.** Service worker / `vite-plugin-pwa`, toast nowej wersji, przycisk instalacji (zostaw logikę `beforeinstallprompt` z `InstallAppButton.jsx`).
- [x] **53.** Odświeżanie danych przy `visibilitychange` (powrót do aplikacji na telefonie).
- [ ] **54.** Przegląd dostępności: fokus, aria-labels na ikonach, kontrast (WCAG AA w obu motywach).
- [ ] **55.** Przegląd na szerokościach 375, 768, 1280, 1920.
- [ ] **56.** Brak `console.error` w normalnym użyciu.

### Faza 10 — wdrożenie

- [ ] **57.** Nowa strona Netlify (albo podmiana obecnej — **zapytaj użytkownika**, czy `filipscrm.netlify.app` ma zostać jako stary CRM; rekomendacja: nowa strona, np. `ofi-crm.netlify.app`, opcjonalnie domena `crm.ofi-app.pl`).
- [ ] **58.** Zmienne środowiskowe Netlify: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. Nic więcej — sekrety n8n są tylko w Supabase.
- [ ] **59.** Zaktualizuj w Supabase Auth: Site URL i Redirect URLs na produkcyjny adres. `SITE_URL` w sekretach funkcji.
- [ ] **60.** Przekaż użytkownikowi instrukcję dla n8n:
  - [ ] nowy trigger webhook przyjmujący `{ search_id, keyword, city, callback_url }` z nagłówkiem `x-webhook-secret`,
  - [ ] na końcu workflow: HTTP Request `POST callback_url` z `x-webhook-secret: N8N_INBOUND_SECRET`, body `{ search_id, done: true, leads: [...] }` (pola w dotychczasowym formacie),
  - [ ] przy błędzie: `{ search_id, error }`.
- [x] **61.** Nowy `README.md`: czym jest OFI CRM, uruchomienie lokalne (`supabase start`, `npm run dev`), migracje, funkcje, kontrakty n8n z przykładami `curl`, zmienne środowiskowe, jak utworzyć pierwszego użytkownika i jak dodawać kolejnych (losowe hasło, wymuszona zmiana). Usuń nieaktualne informacje ze starego README.
- [x] **62.** Zaktualizuj albo zastąp `explanation.md` opisem nowej aplikacji (krótko) — stary opis przenieś do `docs/legacy-filips-crm.md` albo usuń, jeśli użytkownik nie chce.

### Faza 11 — test akceptacyjny (ręczny, na produkcji, dwa konta)

- [ ] **63.** Filip loguje się, w Zespole dodaje drugie konto (np. własny drugi email), kopiuje wygenerowane hasło. Drugie konto loguje się tym hasłem, jest zmuszone ustawić własne, potem wchodzi do aplikacji.
- [ ] **64.** Filip klika „Nowe hasło” przy drugim koncie → stare hasło przestaje działać, nowe działa i znów wymusza zmianę.
- [ ] **65.** Filip uruchamia wyszukiwanie „dentysta / Kraków”. Status przechodzi pending → running → done. Leady pojawiają się w Analizie **u obu** bez odświeżania.
- [ ] **66.** Filip przesuwa lead w prawo → jest na „Nowy” w jego pipeline, znika z Analizy u drugiego konta, drugie konto go nie widzi nigdzie.
- [ ] **67.** Drugie konto przesuwa lead w lewo → odrzucony. Ponowne wyszukiwanie tego samego nie dodaje go znowu (`skipped.duplicate`).
- [ ] **68.** Przeniesienie Nowy → Próba 1 z notatką i „Jutro” → karta pokazuje notatkę i „Kontakt: jutro”, historia ma wpis.
- [ ] **69.** Spotkanie umówione z kwotą 3000 → Wygrana z kwotą 3500 → zarobek 3500, statystyki Start: Spotkania 1, Wygrane 1, Zarobek 3 500 zł.
- [ ] **70.** Usuń lead → kosz → przywróć → wraca na ten sam stage z historią.
- [ ] **71.** Wiadomość od Filipa pojawia się u drugiego konta na Start, „Widziałem” ją chowa tylko tam, Filip widzi „Widzieli: …”.
- [ ] **72.** Ręczne dodanie leada z telefonem istniejącego leada drugiej osoby → komunikat o duplikacie bez danych cudzego leada.
- [ ] **73.** Na telefonie: instalacja PWA, dolna nawigacja, swipe w Analizie, „Przenieś” w pipeline, `tel:` działa.
- [ ] **74.** Jasny i ciemny motyw wyglądają poprawnie, nigdzie nie ma fioletu.

---

## 10. Poza zakresem (nie rób bez pytania)

- Role / administrator, usuwanie kont z UI (na razie przez panel Supabase).
- Przekazywanie leada między pipeline'ami użytkowników.
- Zadania / Stos (zastąpione polem „Następny kontakt”).
- Migracja danych ze starego CRM.
- Integracje mailowe/SMS, kalendarz.
- Paginacja — przy jednym zespole i dziesiątkach–setkach leadów na osobę niepotrzebna. Jeśli Analiza przekroczy ~500 leadów, pobieraj partiami po 50.

## 11. Otwarte kwestie do potwierdzenia z użytkownikiem w trakcie

- [ ] Adres produkcyjny: nowa strona Netlify czy podmiana `filipscrm.netlify.app`; czy domena `crm.ofi-app.pl`.
- [ ] Czy n8n wysyła leady jedną paczką (`done: true` od razu) czy partiami.
- [ ] Czy „Wygrana” ma być zielona, czy wyłącznie niebiesko-czerwona paleta.
- [x] Organizacja Supabase: **filip25060@gmail.com's Org**, id `gxwbxcveooehugbgylza`. Połączenie MCP jest już na tym koncie. Nowy projekt `ofi-crm` zakładaj tylko w tej organizacji, region `eu-central-1` (Frankfurt). Istniejący projekt `PP_Estate` (`vbgqdbtpbvthzvjvzboj`, eu-west-1, obecnie wstrzymany) należy do innej aplikacji — nie używaj go i nie wznawiaj. Plan darmowy usypia projekt po około tygodniu bez aktywności; Pro to około 25 USD/mies.
