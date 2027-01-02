# Plan zajęć – hybrydowy system informacyjny (Headless Ghost + mikro-backend w Pythonie)

Projekt zaliczeniowy (Ścieżka A, Projekt 09) z przedmiotu *Tworzenie stron WWW oraz systemy CMS*, 2026/2027.

## Opis

Serwis internetowy z planem zajęć dla studentów: widok tygodnia, najbliższe zajęcia z odliczaniem,
statystyki godzin nauki, znaczniki egzaminów i kolokwiów, wykrywanie zmian w planie, aktualności
redagowane w Ghost CMS oraz formularz „Zgłoś błąd w planie”, obsługiwany przez niezależne API
w Pythonie (FastAPI) z zapisem do SQLite.

## Architektura

```
przeglądarka ──> frontend (HTML/CSS/JS)
                   ├── wpisy      ──> Ghost Content API   (kontener `ghost`)
                   ├── plan       ──> FastAPI GET /api/v1/schedule
                   └── formularz  ──> FastAPI /api/v1/... (kontener `api`, SQLite)

harmonogram uczelni ──(Playwright: pełny semestr)──> FastAPI ──> SQLite (cache planu)
```

## Technologie

- Ghost 5 (headless CMS, Content API), kontener Docker/Podman
- Python 3.12, FastAPI, Pydantic v2, SQLite
- requests + Playwright (headless Chromium) – pobieranie planu zajęć z harmonogramu uczelni
- Frontend: HTML5 + CSS (Grid/Flexbox, animacje CSS, jasny motyw z pomarańczowym akcentem), JavaScript (moduły ES, bez frameworków)
- docker compose (`compose.yaml`)

## Uruchomienie lokalne

Wymagania: Docker Desktop (lub Podman) z compose oraz Python 3.

### Windows

Jeśli plik `.env` jeszcze nie istnieje, utwórz go z przykładu w PowerShell:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Uruchom `start-project.bat` dwukrotnym kliknięciem albo z PowerShell:

```powershell
.\start-project.bat
```

Skrypt buduje i uruchamia kontenery, otwiera frontend w osobnym oknie terminala
i przeglądarkę. Numer lub link do planu wpisuje się bezpośrednio na stronie.

### Inne systemy

Utwórz `.env` na podstawie `.env.example`, a następnie uruchom:

```bash
docker compose up -d --build
python3 -m http.server 8080 --directory frontend
```

| Usługa | Adres |
|---|---|
| Ghost (strona) | http://localhost:2368 |
| Ghost (panel admina, pierwsza konfiguracja) | http://localhost:2368/ghost |
| API + dokumentacja Swagger | http://localhost:8000/docs |
| Frontend | http://localhost:8080 |

Zatrzymanie: `docker compose down` (dane zostają w wolumenach; `docker compose down -v` je usuwa).
Na Windows zamknij też okno terminala frontendu (`Ctrl+C`).

## Testy

```bash
cd backend
pip install -r requirements-dev.txt
pytest
```

Frontend (Node.js 20 lub nowszy, bez instalowania pakietów):

```bash
cd frontend
node --test
```

Testy frontendu obejmują logikę (okresy, typy zajęć, podgrupy, znaczniki, zmiany w planie, statystyki,
parser CSV) oraz podstawowe scenariusze interfejsu uruchamiane na uproszczonym modelu DOM.

## Plan zajęć na stronie

Każdy odwiedzający wpisuje na stronie numer swojego planu (albo link z `harmonogramy.ideis.pl`) albo
importuje własny plik CSV. Numer jest zapamiętywany w przeglądarce i dodawany do adresu strony
(`?plan=...`), więc stronę można udostępnić jako link.

Funkcje strony:

- **Okresy:** Dzisiaj, Tydzień, Najbliższe, Semestr (przełącznik z płynnym suwakiem).
- **Tydzień:** siatka godzinowa z kolumnami dni, linia „teraz”, zajęcia nakładające się układają się obok siebie;
  na telefonie pasek dni tygodnia i lista wybranego dnia. Semestr to akordeon tygodni.
- **Następne zajęcia:** karta z odliczaniem („za 10 min”), paskiem postępu i oznaczeniem „Trwa teraz”.
- **Karta zajęć:** po rozwinięciu sala, typ, grupy, forma zaliczenia, uwagi i pełna data.
- **Typy i kolory:** typ wynika z oznaczenia grupy (Cw, ANG, LAB, WykS, Warszt, inne) lub z tekstu
  (egzamin, kolokwium); kolory można zmienić w ustawieniach.
- **Podgrupy:** wybór podgrupy osobno dla każdego przedmiotu (akordeon, przycisk „Wyczyść wszystko”).
- **Znaczniki:** egzamin, kolokwium lub własna notatka (do 40 znaków) przypisane do daty i przedmiotu,
  także z wyprzedzeniem, z możliwością przeniesienia na inną datę tego samego przedmiotu; znaczniki z
  przeszłości są usuwane automatycznie. Osobny ekran „Egzaminy i kolokwia”.
- **Zmiany w planie:** porównanie nowego planu z ostatnio zatwierdzonym (nowe, odwołane, przeniesione,
  zmiana godziny, sali, grupy, uwag lub formy zaliczenia), plakietka w nagłówku, przekreślone karty
  odwołanych zajęć, lista zmian i przycisk „Oznacz jako widziane”.
- **Godziny nauki:** wykres słupkowy (tydzień lub miesiąc) z podziałem na typy, przełącznik „Wliczaj wykłady”,
  szczegóły po kliknięciu słupka. Liczone są rzeczywiste minuty.
- **Udostępnianie:** plan wybranego dnia i lista ważnych dat jako obraz PNG albo tekst (Web Share API,
  a bez niego pobranie pliku lub kopiowanie do schowka).
- **Import CSV** i **pamięć podręczna offline:** ostatni plan jest zapisany w przeglądarce; podpis
  „Zaktualizowano X min temu”, a bez internetu pokazywana jest zapisana wersja.
- **Dostępność i ruch:** nawigacja klawiaturą, etykiety ARIA, wsparcie `prefers-reduced-motion`.

Wszystkie dane użytkownika (plan, znaczniki, podgrupy, kolory) są zapisane tylko w przeglądarce
(`localStorage`), serwer ich nie przechowuje.

Backend (`GET /api/v1/schedule?schedule=...&days=400&past_days=400`) pobiera cały semestr z harmonogramu uczelni
w tle przez HTTP z wyborem zakresu na stronie uczelni, a przy błędzie używa Playwright; zapisuje go w SQLite
i serwuje z pamięci podręcznej. Widoki dnia, tygodnia i semestru
filtrują ten sam pełny zestaw, więc zmiana okresu nie uruchamia kolejnego pobrania.
Przycisk „Odśwież i synchronizuj” wysyła `refresh=true` (plan musi mieć co najmniej kilka minut).
Pierwsze pobranie nowego planu trwa kilkanaście sekund, strona pokazuje wtedy komunikat.

Zabezpieczenia, bo każdy może podać dowolny numer:

- przyjmowany jest tylko numer lub link z domeny `harmonogramy.ideis.pl`, adres pobierania budowany jest po stronie serwera,
- jedno pobieranie naraz, ten sam plan nie jest pobierany równolegle,
- plan jest odświeżany najwyżej raz na `SCHEDULE_REFRESH_MINUTES`, a po błędzie ponowna próba dopiero po 5 minutach,
- jeden adres może uruchomić najwyżej `FETCH_LIMIT_PER_HOUR` nowych pobrań na godzinę (potem odpowiedź 429),
- w pamięci podręcznej jest najwyżej `SCHEDULE_CACHE_LIMIT` planów, najdawniej używane są usuwane.

W Windows uruchom `start-project.bat`; na innych platformach uruchom Compose i frontend zgodnie
z instrukcją powyżej. Adres API dla frontendu ustawia `frontend/js/config.js`. Jeśli pobranie się
nie uda, API zwraca ostatnie poprawne dane (albo status `error`), a powód jest w polu `error`.
Aktualności wymagają klucza Content API z Ghost Admin → Settings → Integrations; wpisz go w
`ghostContentApiKey` w tym samym pliku. Jest to publiczny klucz odczytu, używany przez przeglądarkę.

Czego nie ma: logowania przez Google i synchronizacji z Kalendarzem Google (wymagają kluczy OAuth
i usług zewnętrznych).

## Pobieranie planu zajęć

Moduł `backend/app/schedule_fetcher.py` pobiera plik CSV z harmonogramu uczelni, a `schedule_parser.py`
zamienia go na listę zajęć. Próba z konsoli (w działającym kontenerze `api`):

```bash
docker compose exec api python -m app.fetch_schedule <link-lub-ID-planu> --head 20
```

Opcje: `--method auto|plain|browser` (domyślnie `auto`: najpierw zwykłe HTTP, potem przeglądarka),
`--period today|week|upcoming|semester`, `--days 14`, `--group Cw1S`, `--head N` (pierwsze N linii surowego CSV).

## Struktura repozytorium

```
compose.yaml          # ghost and API services
.env.example          # configuration template; the real .env is not tracked
backend/              # the FastAPI app, schemas, SQLite database, schedule fetcher and parser
frontend/             # framework-free website
  index.html          # page shell and SVG icon sprite
  css/style.css       # styles and animations
  js/lib/             # date, CSV, type, subgroup, period, mark, change and stats logic
  js/ui/              # plan, stats, marks, settings, changes and sharing views
  tests/               # logic and interface tests (node --test)
```

## Wersja online

Brak. Projekt uruchamiany lokalnie w kontenerach, instrukcja powyżej.

## Źródła

- Grafiki: brak (ikony to własne SVG, obrazy do udostępniania rysowane na canvas).
- Czcionka: Inter (Google Fonts, licencja SIL OFL), z zapasowymi czcionkami systemowymi.
- Układ i kolory wzorowane na makiecie z archiwum `web-schedule`.
- Dokumentacja: Ghost Content API, FastAPI, Pydantic.
- Dane planu w makiecie są przykładowe.
