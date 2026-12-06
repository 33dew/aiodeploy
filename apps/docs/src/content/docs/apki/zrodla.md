---
title: Źródła i szablony
description: Skąd panel bierze kod apki i jak ją buduje.
sidebar:
  order: 1
---

Każda apka ma **szablon** (czym jest) i **źródło** (skąd bierze się kod).

## Szablony

| Szablon          | Do czego                                                                     | Źródło          |
| ---------------- | ---------------------------------------------------------------------------- | --------------- |
| **Static site**  | HTML, Vite, Astro i inne strony statyczne. Budowane i serwowane przez Caddy. | Git, ZIP        |
| **Node.js app**  | Express, Next.js, Fastify. Obsługuje npm, pnpm, yarn i bun.                  | Git, ZIP        |
| **Python app**   | FastAPI, Flask, Django, workery. `requirements.txt` albo `pyproject.toml`.   | Git, ZIP        |
| **Discord bot**  | Bot w Node albo Pythonie. Bez portu, z konsolą na żywo.                      | Git, ZIP, obraz |
| **Docker image** | Dowolny obraz z Docker Hub, GHCR albo innego rejestru.                       | obraz           |

## Źródła

### Obraz Dockera

Podajesz nazwę obrazu, np. `nginx:alpine` albo `ghcr.io/ty/apka:latest`. Każdy deploy pobiera obraz na nowo i odtwarza kontener, więc tag `latest` daje najnowszą wersję.

### Repozytorium Git

Podajesz adres `https://`, gałąź (domyślnie `main`) i opcjonalnie podkatalog, jeśli apka nie leży w głównym katalogu repo.

Do prywatnego repozytorium dodaj token dostępu (na GitHubie: fine-grained token z uprawnieniem _Contents: Read_). Token jest szyfrowany na dysku i nigdy nie wraca do przeglądarki. Nie wklejaj go do adresu repo, panel to odrzuci.

### Paczka ZIP

Wrzucasz archiwum z kodem prosto z przeglądarki. Kolejne deploye budują z plików w katalogu `source/`. Nową paczkę wgrywasz w ustawieniach apki, a pojedyncze pliki możesz poprawić w [menedżerze plików](../konsola-i-pliki/).

## Jak panel buduje apkę

Jeśli w kodzie jest `Dockerfile`, panel używa go bez zmian. W przeciwnym razie sam generuje obraz:

**Node.js**

- Wersję Node bierze z pola `engines.node` w `package.json` (18, 20, 22 albo 24, domyślnie 22).
- Menedżera pakietów rozpoznaje po pliku blokady: `pnpm-lock.yaml`, `yarn.lock`, `bun.lock` albo `package-lock.json`.
- Jeśli jest skrypt `build`, uruchamia go.
- Startuje skryptem `start`, a gdy go nie ma, pierwszym znalezionym z plików `index.js`, `server.js`, `bot.js`, `app.js`, `main.js`, `src/index.js`.

**Python**

- Wersję bierze z `.python-version`, domyślnie 3.12.
- Instaluje zależności z `requirements.txt` albo `pyproject.toml`.
- Startuje pierwszym znalezionym z plików `main.py`, `bot.py`, `app.py`, `run.py`, `server.py`.

**Strona statyczna**

- Jeśli `package.json` ma skrypt `build`, panel go uruchamia i serwuje pierwszy znaleziony katalog: `dist`, `build`, `out`, `public` albo `_site`.
- Bez skryptu serwuje pliki tak, jak leżą. Nieznane ścieżki trafiają do `index.html`, więc działają aplikacje SPA.

Gdy panel nie wie, jak uruchomić apkę, ustaw własną **komendę startową** w konfiguracji, np. `python -m mojpakiet`.

## Bot Discord

Bot nie potrzebuje portu ani domeny. Token bota dodaj jako [zmienną środowiskową](../zmienne/), np. `DISCORD_TOKEN`. Logi i komendy wysyłane do procesu znajdziesz w [konsoli](../konsola-i-pliki/).
