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
                   └── formularz  ──> FastAPI /api/v1/... (kontener `api`, SQLite)
```

## Technologie

- Ghost 5 (headless CMS, Content API), kontener Docker/Podman
- Python 3.12, FastAPI, Pydantic v2, SQLite
- Frontend: HTML5 + CSS (Grid/Flexbox, motyw jasny/ciemny), JavaScript (fetch)
- docker compose (`compose.yaml`)

## Uruchomienie lokalne

Wymagania: Docker (lub Podman) z compose, Python 3 (tylko do serwowania frontendu).

```bash
cp .env.example .env
docker compose up -d --build
```

| Usługa | Adres |
|---|---|
| Ghost (strona) | http://localhost:2368 |
| Ghost (panel admina, pierwsza konfiguracja) | http://localhost:2368/ghost |
| API + dokumentacja Swagger | http://localhost:8000/docs |
| Frontend | `python3 -m http.server 8080 --directory frontend`, potem http://localhost:8080 |

Zatrzymanie: `docker compose down` (dane zostają w wolumenach; `docker compose down -v` je usuwa).

## Testy backendu

```bash
cd backend
pip install -r requirements-dev.txt
pytest
```

## Struktura repozytorium

```
compose.yaml          # Ghost + API
.env.example          # wzór konfiguracji (prawdziwy .env nie jest w repozytorium)
backend/              # FastAPI: app/main.py, schemas.py (Pydantic), db.py (SQLite), testy
frontend/             # strona: index.html, css/style.css
```

## Status etapów

- [x] Etap 1 – repozytorium, Ghost w kontenerze, szkielet API w Pythonie, makieta strony głównej
- [ ] Etap 2 – modele bazy danych i endpointy API
- [ ] Etap 3 – frontend: wpisy z Ghosta + działający formularz
- [ ] Etap 4 – integracja w `compose.yaml`, testy, audyt Lighthouse, dokumentacja

## Wersja online

Brak. Projekt uruchamiany lokalnie w kontenerach, instrukcja powyżej (wymaganie A3).

## Źródła

- Grafiki: brak (projekt używa czcionek systemowych i CSS).
- Dokumentacja: Ghost Content API, FastAPI, Pydantic.
- Dane planu w makiecie są przykładowe.
