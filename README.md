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
i przeglądarkę. Aby wyświetlić plan, ustaw `SCHEDULE_SOURCE` w `.env` przed uruchomieniem.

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

Backend sam pobiera plan z harmonogramu uczelni (przy starcie i potem co `SCHEDULE_REFRESH_MINUTES`),
zapisuje go w SQLite i udostępnia przez `GET /api/v1/schedule?group=...&days=14`.
Strona (`frontend/js/schedule.js`) wyświetla zajęcia na dwa tygodnie do przodu i filtruje je po grupie.

1. W pliku `.env` ustaw `SCHEDULE_SOURCE` na link do planu lub jego numer, np.
   `https://harmonogramy.ideis.pl/Plany/PlanyTokow/<ID>`.
2. Uruchom `start-project.bat` w Windows albo `docker compose up -d --build` na innych platformach.
   Pierwsze pobranie trwa kilkanaście sekund (strona pokaże komunikat).
3. Otwórz http://localhost:8080. Adres API dla frontendu ustawia `frontend/js/config.js`.

Jeśli pobranie się nie uda, API zwraca ostatnie poprawne dane (albo status `error`), a powód jest w polu `error`.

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
