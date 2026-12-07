# OFI CRM

Krótki opis aktualnej aplikacji. Stary Filip's CRM jest w `docs/legacy-filips-crm.md`.

OFI CRM to wspólne narzędzie zespołu. Konto to email i hasło w Supabase Auth. Nie ma ról i nie ma maili z aplikacji: nowe konto dostaje losowe hasło, które trzeba zmienić przy pierwszym logowaniu.

Lead z wyszukiwania (słowo + miasto) idzie asynchronicznie przez n8n do wspólnej Analizy. Przesunięcie w prawo bierze leada do prywatnego pipeline osoby, która go przesunęła. Przesunięcie w lewo odrzuca go i blokuje ponowny import. Kosz też blokuje duplikat i da się z niego przywrócić leada.

Start pokazuje wiadomości zespołu i statystyki wszystkich. Kwota przy wejściu na Wygrana zapisuje się jako zarobek z tego samego formularza.

Frontend jest statycznym SPA (React, Vite) pod Netlify. Logika zmian leada jest w funkcjach SQL. Realtime odświeża Analizę i wiadomości.
