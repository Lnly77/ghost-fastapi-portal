# Plan zajęć – hybrydowy system informacyjny (Headless Ghost + mikro-backend w Pythonie)

Projekt zaliczeniowy (Ścieżka A, Projekt 09) z przedmiotu *Tworzenie stron WWW oraz systemy CMS*, 2026/2027.

## Opis

Serwis internetowy z planem zajęć dla studentów: czytelny widok najbliższych dwóch tygodni,
aktualności redagowane w Ghost CMS oraz formularz „Zgłoś błąd w planie”, obsługiwany przez
niezależne API w Pythonie (FastAPI) z zapisem do SQLite.

## Architektura

```
przeglądarka ──> frontend (HTML/CSS/JS)
                   ├── wpisy      ──> Ghost Content API   (kontener `ghost`)
                   ├── plan       ──> FastAPI GET /api/v1/schedule
                   └── formularz  ──> FastAPI /api/v1/... (kontener `api`, SQLite)

harmonogram uczelni ──(cyklicznie: HTTP lub Playwright)──> FastAPI ──> SQLite (cache planu)
```

## Technologie

- Ghost 5 (headless CMS, Content API), kontener Docker/Podman
- Python 3.12, FastAPI, Pydantic v2, SQLite
- requests + Playwright (headless Chromium) – pobieranie planu zajęć z harmonogramu uczelni
- Frontend: HTML5 + CSS (Grid/Flexbox, motyw jasny/ciemny), JavaScript (fetch)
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

## Testy backendu

```bash
cd backend
pip install -r requirements-dev.txt
pytest
```

## Plan zajęć na stronie

Każdy odwiedzający wpisuje na stronie numer swojego planu (albo link z `harmonogramy.ideis.pl`),
wybiera grupę i widzi zajęcia na dwa tygodnie do przodu. Numer i grupa są zapamiętywane w przeglądarce
i dodawane do adresu strony (`?plan=...&group=...`), więc stronę można udostępnić jako link.

Backend (`GET /api/v1/schedule?schedule=...&group=...&days=14`) pobiera plan z harmonogramu uczelni
w tle (zwykłe HTTP, a w razie potrzeby Playwright), zapisuje go w SQLite i serwuje z pamięci podręcznej.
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
compose.yaml          # Ghost + API
.env.example          # wzór konfiguracji (prawdziwy .env nie jest w repozytorium)
backend/              # FastAPI: app/main.py, schemas.py (Pydantic), db.py (SQLite),
                      # schedule_fetcher.py / schedule_parser.py / schedule_service.py, testy
frontend/             # strona: index.html, css/style.css
```

## Wersja online

Brak. Projekt uruchamiany lokalnie w kontenerach, instrukcja powyżej (wymaganie A3).

## Źródła

- Grafiki: brak (projekt używa czcionek systemowych i CSS).
- Dokumentacja: Ghost Content API, FastAPI, Pydantic.
- Dane planu w makiecie są przykładowe.
