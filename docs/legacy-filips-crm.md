# Jak działa obecna aplikacja (Filip's CRM)

Ten plik opisuje **obecne zachowanie** kodu w tym repozytorium. Jest dla modelu, który ma zrobić kompletną przebudowę. Nie jest briefem nowej architektury. Zachowaj kontrakty zewnętrzne (webhooki n8n, pola leadów, stage id, semantyka inbox vs kosz) albo świadomie je zmień i zaktualizuj n8n. Resztę można przebudować.

Produkcja: https://filipscrm.netlify.app  
Stare repo (historia do v 3.1): https://github.com/Filip4534543/crm

Aplikacja to jednoosobowy CRM sprzedażowy (strony www / SEO). Jeden użytkownik, jedno wspólne hasło, brak ról i kont. Lead z Google Maps wchodzi przez n8n, ląduje w skrzynce „Nowe leady”, potem jest ręcznie wrzucany na kanban. Obok leży stos zadań i statystyki liczone z historii zmian stage.

Język UI jest mieszany: nawigacja po polsku, nazwy stage po angielsku.

---

## Stos i uruchomienie

- **Frontend:** React 18 + Vite 6, jeden plik `client/src/App.jsx` trzyma cały stan. Brak routera — zakładki to `useState('pipeline')`.
- **Backend:** Express 4 w `server/app.js`. Wspólny dla lokalnego Node i Netlify Function.
- **Baza lokalna:** SQLite (`better-sqlite3`), plik `data/crm.db` (gitignored).
- **Baza na Netlify:** jeden dokument JSON w Netlify Blobs. Store `filips-crm-data`, klucz `crm-main`.
- **Auth:** JWT (`jsonwebtoken`), ważność 30 dni, payload `{ app: 'filips-crm' }`. Token w `localStorage` pod kluczem `filips_crm_token`.
- **Drag and drop:** `@dnd-kit/core`.
- **PWA:** `client/public/manifest.json` + `client/public/sw.js` (cache sieciowy GET, poza `/api`). Przycisk instalacji nasłuchuje `beforeinstallprompt`.

```bash
npm run install:all   # root + client
npm run dev           # API :3847 i Vite :5173 równolegle
npm run build && NODE_ENV=production npm start   # statyczny client/dist z tego samego Expressa
```

Na Vite (`port === 5173`) klient woła API wprost na `http://localhost:3847`, nie przez proxy Vite. Serwer ma `cors()`. Proxy w `client/vite.config.js` istnieje, ale `resolveApiUrl` go omija.

Netlify (`netlify.toml`):

- build: `npm run install:all && npm run build`, publish `client/dist`, functions `netlify/functions`, Node 20
- `NETLIFY=true`
- redirect `/api/*` → `/.netlify/functions/api` (200)
- reszta → `index.html` (SPA)
- function (`netlify/functions/api.js`) owija Express przez `serverless-http`, dopisuje prefix `/api` i woła `connectLambda` dla Blobs

Wybór storage (`server/db/index.js`): `CRM_STORAGE=sqlite|blobs` wygrywa. Inaczej Blobs gdy `NETLIFY` jest true/1 albo jest `AWS_LAMBDA_FUNCTION_NAME`. Lokalnie zawsze SQLite. Oba backendy (`sqlite.js` i `blobs.js`) mają ten sam publiczny interfejs i powinny zachowywać się tak samo. SQLite opakowuje sync funkcje w `Promise.resolve`.

### Zmienne środowiskowe

Patrz `.env.example`.

| Zmienna | Rola |
|---|---|
| `PORT` | lokalny port API, domyślnie 3847 |
| `LOGIN_PASSWORD` | jedyne hasło logowania. Fallback zahardkodowany w `server/app.js` |
| `JWT_SECRET` | podpis JWT. Fallback lokalny w kodzie |
| `WEBHOOK_SECRET` | jeśli ustawione, webhooki POST wymagają nagłówka `x-webhook-secret` albo `?secret=` |
| `URL` / `DEPLOY_PRIME_URL` | publiczny host wpisywany w odpowiedź `/api/webhook/test`. Fallback `https://filipscrm.netlify.app` |
| `SITE_ID`, `NETLIFY_BLOBS_TOKEN` | zapasowe poświadczenia Blobs, gdy automatyczny kontekst Lambdy nie wystarcza |

Hasło i sekrety produkcyjne są w zmiennych Netlify, nie w repo. `.env` jest gitignored.

---

## Mapa plików

```
server/app.js            wszystkie endpointy
server/index.js          listen + serwowanie client/dist w produkcji lokalnej
server/constants.js      stage id, etykiety, mapowanie legacy, pipeline id
server/db/index.js       wybór sqlite vs blobs
server/db/sqlite.js      schemat, migracje, cała logika
server/db/blobs.js       ten sam kontrakt na jednym JSON-ie
server/db/leadUtils.js   deduplikacja
server/db/sortTasks.js   kolejność stosu
netlify/functions/api.js adapter Lambda
client/src/App.jsx       stan, zakładki, polling, akcje
client/src/api.js        fetch + Bearer
client/src/endpoints.js  bazowy URL API (edytowalny w zakładce API, localStorage)
client/src/constants.js  kolejność i kolory kolumn kanbanu
client/src/utils/activityStats.js  metryki analityczne
client/src/components/*  ekrany
```

`README.md` jest częściowo nieaktualny: stara ścieżka katalogu, stara lista stage (Not contacted yet → Win/Lost) i tekst „każdy nowy lead trafia do Not contacted yet”. Prawda jest w kodzie poniżej.

---

## Auth

`POST /api/auth/login` z `{ password }`. Złe hasło → 401 `{ error: 'Nieprawidłowe hasło' }`. Dobre → `{ token }`.

`GET /api/auth/check` z `Authorization: Bearer …` → `{ ok: true }` albo 401.

Middleware chroni wszystko poza `/api/auth/login`, `/api/webhook/test` (GET i POST) oraz POST `/api/webhook/leads` i `/api/webhook/tasks`. GET testu **nie** sprawdza sekretu. POST testu, leadów i zadań sprawdza `WEBHOOK_SECRET`, jeśli jest ustawiony. Pusty sekret = webhook otwarty.

401 na dowolnym chronionym żądaniu czyści token i przeładowuje stronę.

Po starcie: jeśli jest token, `checkAuth` + `refresh()`. Zalogowany klient odświeża leady, statystyki, usunięte i zadania co **15 sekund**.

Motyw jasny/ciemny: `localStorage['filips-crm-theme']`, atrybut `data-theme` na `<html>`. Domyślnie ciemny.

---

## Dwa „miejsca” leada: pipeline

Pole `pipeline` to nie lejek sprzedaży. To kubełek:

| id | UI | Skąd się bierze |
|---|---|---|
| `inbox` | zakładka **Nowe leady** | webhook n8n (`insertLead` bez `source: 'manual'`) |
| `pipeline` | kanban **Pipeline** | lead ręczny albo przypisanie z inbox |

`ASSIGNABLE_PIPELINES = ['pipeline']`. Z inbox można przenieść tylko do `pipeline`. Nie da się wrócić do inbox przez API.

**Legacy (migrowane przy odczycie / starcie SQLite):**

- `pipeline` o wartościach `websites`, `new` albo `null` → `pipeline`
- stare stage id (poniżej) są przepisywane na nowe

Historia stage zostaje podpięta po `lead_id` (albo jest remapowana w Blobs). Po soft-delete historia jest kasowana razem z leadem — archiwum jej nie trzyma.

---

## Stage — kanban

Źródło prawdy kolejności **na tablicy** to `PIPELINE_STAGES` w `client/src/constants.js` (nie tablica `STAGES` na serwerze — tam inna kolejność gatekeeper vs missed call). Kolumny od lewej:

| id | etykieta | kolor |
|---|---|---|
| `not_qualified` | Not Qualified | `#64748b` |
| `qualified` | Qualified - Website | `#6366f1` |
| `qualified_seo` | Qualified SEO | `#0ea5e9` |
| `not_for_this_service` | Not for this service | `#94a3b8` |
| `attempt_1` | Attempt 1 | `#7c3aed` |
| `attempt_2` | Attempt 2 | `#8b5cf6` |
| `attempt_3` | Attempt 3 | `#a855f7` |
| `missed_call_new_1` | Missed Call 1 | `#f97316` |
| `missed_call_new_2` | Missed Call 2 | `#f43f5e` |
| `gatekeeper_new_1` | Gatekeeper 1 | `#9333ea` |
| `gatekeeper_new_2` | Gatekeeper 2 | `#c026d3` |
| `meeting_booked_new` | Meeting Booked | `#d946ef` |
| `after_meeting_new` | After Meeting | `#ec4899` |
| `contact_later_new` | Contact Later | `#f59e0b` |
| `in_progress` | In progress | `#eab308` |
| `lost` | Lost | `#374151` |
| `won` | Won | `#22c55e` |

Wejście do każdego kubełka (`entryStageForPipeline`) to zawsze `not_qualified`. Dotyczy i inbox, i ręcznego leada, i przypisania z inbox na tablicę.

### Mapowanie starych stage (websites → obecny kanban)

Z `WEBSITES_TO_PIPELINE_STAGES` w `server/constants.js`. Stare etykiety nadal są w `STAGE_LABELS` na wypadek historii.

| stary id | nowy id |
|---|---|
| `not_contacted_yet` | `not_qualified` |
| `gatekeeper_1` / `_2` | `gatekeeper_new_1` / `_2` |
| `missed_call_1` / `_2` | `missed_call_new_1` / `_2` |
| `meeting_booked` | `meeting_booked_new` |
| `after_meeting` | `after_meeting_new` |
| `interested_in_demo`, `demo_send`, `written_message_send`, `in_process` | `in_progress` |
| `contact_later` | `contact_later_new` |
| `win` | `won` |

`lost` nie miał odpowiednika w tej mapie i zostaje `lost`.

Modal ręcznego leada nadal mówi „Not contacted yet”. Faktyczny stage to `not_qualified`.

---

## Model danych

### Lead (`leads`)

| pole | typ | uwagi |
|---|---|---|
| `id` | int, auto | |
| `company_name` | text | wymagane company **albo** prospect |
| `prospect_name` | text | |
| `contact_name` | text | |
| `phone` | text | |
| `address` | text | n8n czasem przysyła literówkę `Adress` |
| `website` | text | |
| `maps_url` | text | |
| `rating` | number | |
| `rating_count` | number | |
| `processed` | text | flaga z n8n, CRM jej nie interpretuje |
| `stage` | text | domyślnie `not_qualified` |
| `pipeline` | text | `inbox` albo `pipeline` |
| `agreed_sum` | number | „umówiona suma”, PLN, wpisywana przy przeniesieniu |
| `earnings` | number | „zarobek”; ustawiane przy wejściu na Won |
| `created_at`, `updated_at` | text | SQLite `datetime('now')` = UTC `YYYY-MM-DD HH:MM:SS` bez strefy. Blobs: ten sam format z `toISOString` |

Odpowiedź API dokleja: `pipeline_label`, `stage_label`, `history` (malejąco po `created_at`), `last_description` (pierwszy niepusty opis w tej historii).

Klient dokleja `last_contact_at` = max z `updated_at`, dat historii i dat zadań przypiętych do leada. To „ostatnia aktywność”, nie prawdziwy kontakt.

**Nie ma w schemacie** pól `first_name`, `last_name`, `email`. Inline edit na karcie je pokazuje i wysyła, ale `updateLeadFields` je ignoruje. Zapisuje się tylko telefon (oraz `agreed_sum`, `earnings`, `contact_name`, `prospect_name`).

### Historia (`stage_history`)

`id`, `lead_id`, `from_stage` (null przy utworzeniu i przy restore), `to_stage`, `description`, `created_at`.

Każde utworzenie, zmiana stage, przypisanie z inbox i przywrócenie z kosza dopisuje wpis. Soft-delete **kasuje** historię. Dlatego analityka „analyzed” dla usuniętych z Not Qualified opiera się na `deleted_leads.stage` + `deleted_at`, nie na historii.

### Usunięte (`deleted_leads`)

Kopia pól leada + `original_id` + `deleted_at`. W odpowiedzi `deleted_id` = id wiersza archiwum (to tego id używa restore i trwałe kasowanie). `id` w archiwum **nie** jest id leada.

### Zadanie (`tasks`)

| pole | uwagi |
|---|---|
| `title` | wymagane |
| `notes` | |
| `due_date` | sam dzień `YYYY-MM-DD` albo null. Bez godziny |
| `lead_id` | opcjonalne powiązanie |
| `done` | 0/1, na froncie boolean |
| `stack_position` | int; wyższe = wyżej wśród zadań bez daty |
| `created_at`, `updated_at` | |

`GET /api/tasks` zwraca `{ active, done }`. `done` sortowane po `updated_at` DESC. Aktywne: `sortActiveTasks` — najpierw bez daty (wyższy `stack_position`, potem wyższe id), potem z datą rosnąco (najbliższy termin na górze). Nowe zadanie dostaje `MAX(stack_position)+1`, więc wśród bezdatowych ląduje na górze. Odznaczenie „done” nadaje nowy, najwyższy `stack_position`.

---

## Deduplikacja

`server/db/leadUtils.js`. Używana przy insercie (webhook i ręczny), przy restore i przy „Usuń duplikaty” w Not Qualified.

Normalizacja: trim, lower, zbite spacje; telefon = same cyfry; `'-'` traktowane jak puste.

Para jest duplikatem, gdy zgadza się **silne** pole (`phone`, `maps_url`, `website`) albo **co najmniej dwa** dowolne z: `company_name`, `prospect_name`, `contact_name`, `phone`, `maps_url`, `website`, `address`.

Progi: `company_name` i `prospect_name` liczą się dopiero od 3 znaków, `address` od 6. Puste pole nigdy nie matchuje.

Insert odrzuca duplikat względem **aktywnych i usuniętych** (409-klasowy błąd jako 400/500 z komunikatem po polsku, z listą pól i id). Dlatego lead w koszu blokuje ponowny import z n8n.

**Wyjątek — purge inbox.** Usunięcie z „Nowych leadów” (pojedyncze i „usuń wszystkie”) kasuje leada, jego historię i zadania **bez** wpisu w `deleted_leads`. Ten sam rekord może przyjść z n8n jeszcze raz. UI mówi o tym wprost.

Bulk „Usuń duplikaty” działa tylko dla stage `not_qualified` (assert w `BULK_STAGES`). Sortuje po rosnącym id (zostaje najstarszy). Lead wypada, jeśli matchuje: aktywnego poza tym stage/pipeline, cokolwiek w koszu, albo już zostawionego w tym stage. Usunięte duplikaty idą do kosza (soft delete), nie purge.

---

## Przepływy UI

Nagłówek: Nowe leady (badge = liczba inbox), Pipeline, Not for this service (badge), Statystyki, Stos, API, Usunięte. Akcje: instalacja PWA, „Dodaj lead”, motyw, Odśwież, Wyloguj.

### Nowe leady

Lista inbox, najnowsze `created_at` na górze. Przypisz jeden lead do Pipeline albo hurtowo. Hurt pyta o liczbę (domyślnie wszystkie; „wszystkie” / „all” też). Limit bierze najnowsze (`created_at DESC, id DESC`). Przypisanie ustawia `pipeline = 'pipeline'`, `stage = not_qualified` i dopisuje historię „Przeniesiono do pipeline Pipeline”.

Purge jednego / wszystkich — bez kosza.

### Pipeline (kanban)

Tylko leady `pipeline === 'pipeline'`. Kolumny z droppable id = stage id. Karta jest draggable (`lead-${id}`), próg 8 px.

- klik = zaznaczenie (lewy panel skrótów)
- dwuklik = modal szczegółów
- upuszczenie na kolumnę albo na skrót (`shortcut-${stageId}`) otwiera modal przeniesienia, nie przenosi od razu
- klik skrótu scrolluje do kolumny; jeśli coś jest zaznaczone, też otwiera modal przeniesienia

Modal przeniesienia (`StageMoveModal`): opcjonalny opis, umówiona suma PLN, opcjonalne zadanie (tytuł, notatka, data) przypięte do tego leada. Zadanie powstaje **osobnym** `POST /api/tasks` po udanym PATCH stage. Przy celu `won` lub `win` jest komunikat, że umówiona suma stanie się zarobkiem.

**Faktyczne liczenie zarobku** (`updateLeadStage`): `earnings` kopiuje **dotychczasowe** `lead.agreed_sum`, i tylko gdy nie jest null. Nowa suma z tego samego żądania aktualizuje `agreed_sum`, ale nie jest źródłem `earnings`. Skutek: pierwsza suma wpisana dopiero przy wejściu na Won nie tworzy zarobku; zmiana sumy przy tym ruchu zapisuje w zarobku starą wartość. `COALESCE` nie czyści pól, gdy w UPDATE idzie null.

Lewy panel skrótów pokazuje liczniki i podpowiedź.

Kolumna Not Qualified ma dwa bulk przyciski: „Usuń duplikaty” i „Usuń wszystkie”. Oba soft-delete (trafiają do Usuniętych), mimo że confirm mówi „nie można cofnąć”. To da się przywrócić. Przycisk kosza na karcie jest tylko na `not_qualified` i też robi soft-delete.

Karta (`LeadCard`): tytuł = firma albo prospect. Telefon, kontakt, ostatni opis, liczba zadań, „Last contact” z `last_contact_at`. Jeśli ostatnie wejście na bieżący stage było ≥ 2 dni temu, karta dostaje klasę `stale` („Na tym stage od N dni”). Wiek stage liczy pierwszy (najnowszy, bo historia jest DESC) wpis historii z `to_stage === lead.stage`.

Kwota na karcie: „Zarobek” tylko gdy `stage === 'win'` (stary id). Dla aktualnego `won` karta **nie** pokazuje zarobku. „Umówiona” pokazuje się gdy `stage !== 'win'` i jest `agreed_sum` — więc na `won` umówiona suma nadal może wisieć jako „Umówiona”.

### Modal szczegółów

Pola kontaktowe (tylko do odczytu, link `tel:`, website, maps), stage, edycja umówionej sumy na blur (`PATCH` pól), zarobek jeśli nie-null, ostatni opis, historia przeniesień, „Usuń lead” = soft-delete.

### Not for this service

Osobna tabela leadów ze `stage === 'not_for_this_service'` (niezależnie od pipeline — praktycznie są też na kanbanie). Sort po `updated_at`. Klik otwiera szczegóły. Usuwanie = soft-delete. To nie jest osobny pipeline, tylko widok tego stage.

### Stos

Formularz: tytuł, notatka, data. Bez przypinania leada z tego formularza (przypięcie jest tylko z modalu przeniesienia). Aktywne jako wizualny stos (z-index). Checkbox = done. Link do leada otwiera modal szczegółów. Ukończone pod spodem, da się zwinąć i odhaczyć z powrotem. Usunięcie zadania jest trwałe.

„Kolejny kontakt” w statystykach to aktywne zadania z `lead_id` i `due_date`: planned / overdue (`due_date < dziś`) / dziś / przyszłość. Porównanie stringów `YYYY-MM-DD` w lokalnej dacie przeglądarki.

### Usunięte

Lista archiwum. Przywróć: insert nowego leada (nowe id), stage zmapowany, pipeline `websites`/`new`/puste → `pipeline`, historia tylko „Przywrócono z kosza”, wiersz archiwum znika. Restore blokuje się, gdy istnieje aktywny duplikat. „Usuń na stałe” kasuje tylko wiersz archiwum. Stare zadania i stara historia nie wracają.

### API (zakładka)

Dokumentacja pól n8n, przykładowy JSON, edycja URL-i trzymana w `localStorage['filips_crm_endpoints']`, przycisk „Ustaw URL Netlify”, tester webhooków (GET/POST test, POST lead, POST task) z opcjonalnym sekretem. Na hoście `*.netlify.app` zapisane URL-e są nadpisywane domyślnymi z originu; zostaje tylko `webhookSecret`.

Domyślny host: na `*.netlify.app` = `location.origin`; na Vite 5173 = `http://localhost:3847`; inaczej origin. Stała `PRODUCTION_HOST = https://filipscrm.netlify.app`.

### Statystyki

Dwa niezależne liczenia.

**1. Słupki stage** — `GET /api/stats` bez query. Serwer liczy leady z `pipeline != 'inbox'` (aktywne, nie kosz). Zwraca wszystkie stage z `STAGES`, nawet z zerem. UI: suma, „w trakcie” = suma minus won/win minus lost, karty Won i Lost, zarobek = suma `earnings` leadów na `won` lub `win`. Inbox nie wchodzi do tych liczb.

**2. Pipeline analytics** — czysto na kliencie, `buildNewPipelineStats`. Tylko leady `pipeline === 'pipeline'` albo legacy `'new'`. Liczy **unikalne leady**, nie liczbę ruchów. Dzień zdarzenia = lokalny dzień przeglądarki, ale timestamp bez strefy dostaje dopisane `Z` (traktowany jako UTC). Cutoff: zdarzenia przed `ACTIVITY_STATS_START = 2026-06-07` są ignorowane.

| metryka | reguła |
|---|---|
| Analyzed | historia: `from_stage === not_qualified` i `to_stage` inny. Dodatkowo soft-delete leada, który w momencie kasowania był na `not_qualified` (id syntetyczne `deleted:…`, dzień = `deleted_at`) |
| Qualified | jakikolwiek ruch na `qualified` albo `qualified_seo` |
| Contacted | zmiana stage (`from` nie-null, from ≠ to), z wyłączeniem ruchu na qualified / qualified_seo, na `not_for_this_service` oraz `not_qualified → lost` |
| Meeting Booked | ruch na `meeting_booked_new` |

Wykres liniowy SVG, presety 7/14/30/90/całość i własny zakres dat. Oś dni od pierwszego zdarzenia (nie wcześniej niż cutoff) do dziś.

---

## API HTTP

Wszystko JSON. Błąd: `{ error: string }` i 400/401/403/404/500.

### Publiczne

- `POST /api/auth/login` `{ password }` → `{ token }`
- `GET /api/webhook/test` → opis serwisu, `secretRequired`, `storage` (`netlify-blobs` | `sqlite`), URL-e webhooków, czas
- `POST /api/webhook/test` → echo body, czy był nagłówek sekretu
- `POST /api/webhook/leads` — body: jeden obiekt, tablica, albo `{ leads: [...] }`. 201 `{ created, leads }`
- `POST /api/webhook/tasks` — jeden obiekt zadania. 201 task

### Chronione

- `GET /api/auth/check`
- `GET /api/leads` — wszystkie aktywne, `updated_at DESC`, z historią
- `POST /api/leads` — ręczny; serwer wymusza `source: 'manual'` → pipeline `pipeline`, opis domyślny „Lead dodany ręcznie”
- `GET /api/leads/:id`
- `PATCH /api/leads/:id` — tylko whitelista pól
- `PATCH /api/leads/:id/stage` `{ stage, description, agreed_sum }`
- `PATCH /api/leads/:id/pipeline` `{ pipeline }` — tylko z inbox
- `POST /api/leads/inbox/assign-all` `{ pipeline, limit? }` → `{ moved, pipeline }`. `limit` musi być nieujemną liczbą całkowitą
- `DELETE /api/leads/inbox/:id` — purge, `{ ok: true }`
- `DELETE /api/leads/inbox` — purge wszystkich, `{ deleted }`
- `DELETE /api/leads/:id` — soft-delete
- `GET /api/leads/deleted/all`
- `POST /api/leads/deleted/:id/restore` — `:id` to `deleted_id`
- `DELETE /api/leads/deleted/:id` — trwałe skasowanie archiwum
- `DELETE /api/leads/stage/not_qualified?pipeline=pipeline` → `{ deleted, stage, pipeline }`
- `POST /api/leads/stage/not_qualified/dedupe?pipeline=pipeline` → `{ deleted, stage, pipeline, groupsAffected }`
- `GET /api/stats?pipeline=` — bez parametru wyklucza inbox; z parametrem liczy tylko ten pipeline
- `GET/POST /api/tasks`, `PATCH/DELETE /api/tasks/:id`

Id w ścieżkach leadów (poza deleted) to `(\d+)`, żeby nie zjadały tras `deleted` i `inbox`.

### Webhook leada — aliasy pól n8n

`normalizeLeadInput` bierze pierwsze niepuste:

| kanoniczne | aliasy |
|---|---|
| `company_name` | `Company_Name` |
| `maps_url` | `Maps_url` |
| `phone` | `Phone` |
| `address` | `Adress`, `Address` |
| `website` | `Website` |
| `rating` | `Rating` |
| `rating_count` | `Rating_count` |
| `processed` | `Processed` |
| `contact_name` | `Contact_Name` |
| `prospect_name` | `Prospect_Name` |
| opis startowy | `initial_description`, `description`, `note` |

Webhook bez `source: 'manual'` → pipeline `inbox`, opis domyślny „Nowy lead z n8n”. Brak firmy i prospecta → błąd „Podaj nazwę firmy lub prospecta”. Duplikat przerywa **całą** paczkę (pętla nie jest transakcją — wcześniejsze obiekty w tablicy już są zapisane, a odpowiedź i tak jest 500).

Zadanie z webhooka: `{ title, notes?, due_date?, lead_id? }`.

---

## Zachowanie, którego nie widać z UI

- Na Netlify ścieżka w funkcji bywa bez `/api`; middleware w `app.js` i `fixEventPath` dopisują prefix. Podwójne `/api/api` nie powinno powstać, bo dopisywanie jest tylko gdy prefiksu nie ma.
- Blobs: cały stan (leady, kosz, historia, zadania, liczniki id) to jeden JSON. Zapis to pełny `set`. Równoległe requesty mogą się nadpisać. SQLite tego problemu nie ma.
- Migracja stage/pipeline leci przy każdym loadzie Blobs (i przy otwarciu SQLite) i zapisuje się, jeśli coś zmieniła.
- `loadData` przy uszkodzonym JSON zwraca **pusty** stan. Nie kasuje klucza, ale następny zapis nadpisze stary dokument.
- Soft-delete kasuje zadania leada. Zadanie bez leada zostaje.
- Klik „Usuń” na karcie Not Qualified i bulk „Usuń wszystkie” mówią, że operacja jest nieodwracalna. Jest odwracalna z zakładki Usunięte, ale bez historii i zadań.
- Zarobek vs `won`/`win` jest niespójny między modalem, kartą i statystykami (opisane wyżej).
- Inline edit imienia, nazwiska i emailu nic nie zapisuje.
- README i hint w modalu ręcznego dodawania opisują nieistniejący już stage „Not contacted yet”.
- Polling co 15 s nadpisuje lokalny stan. Otwarty modal szczegółów nie jest podmieniany, dopóki użytkownik nie zapisze sumy albo nie przeniesie leada.
- Service worker nie cache'uje API. Stare assety mogą zostać w cache `filips-crm-v1` do następnego udanego GET.
- Brak testów automatycznych, brak wielu użytkowników, brak paginacji. `GET /api/leads` zwraca wszystko, z pełną historią każdego leada (SQLite robi osobne zapytanie historii na wiersz).

---

## Czego przebudowa nie powinna zgubić, jeśli produkt ma zostać tym samym narzędziem

1. Jeden operator, hasło, sesja na tygodnie, praca z telefonu (PWA, `tel:`, ciemny motyw).
2. n8n wrzuca surowe leady do skrzynki, nie od razu na kanban. Skrzynkę można wyczyścić bez blokowania ponownego importu. Kosz **blokuje** duplikat.
3. Kanban z listą stage powyżej, przeniesienie zawsze z notatką i opcjonalną sumą oraz zadaniem.
4. Won zapisuje umówioną kwotę jako zarobek (dziś z błędem opisanym wyżej — przy przebudowie warto brać sumę z tego samego formularza).
5. Stos zadań: bez daty na górze, z datą chronologicznie, powiązanie z leadem, liczniki „kolejny kontakt”.
6. Analityka analyzed / qualified / contacted / meeting booked z dokładnie tą semantyką wyjątków (qualified nie jest kontaktem, `not_qualified → lost` nie jest kontaktem, usunięcie z Not Qualified jest „analyzed”).
7. Aliasów pól n8n (`Company_Name`, `Adress`, …) i trzech webhooków.
8. Dwóch trybów storage albo jednego, który da się uruchomić lokalnie i na Netlify. Dane produkcyjne są w Blobs, nie w SQLite.
