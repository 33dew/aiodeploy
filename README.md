<div align="center">

<img src="assets/icon.svg" width="88" height="88" alt="AioDeploy">

# AioDeploy

**Twój własny panel do stawiania apek na VPS. Jedna komenda i działa.**

Strony WWW, boty Discord, API i bazy danych na własnym serwerze, z panelu w przeglądarce.<br>
Automatyczne porty, domeny i darmowy SSL. Bez opłat za platformę i bez limitów.

[![Release](https://img.shields.io/github/v/release/33dew/aiodeploy?include_prereleases&label=release)](https://github.com/33dew/aiodeploy/releases)
[![CI](https://github.com/33dew/aiodeploy/actions/workflows/ci.yml/badge.svg)](https://github.com/33dew/aiodeploy/actions/workflows/ci.yml)
![Ubuntu | Debian](https://img.shields.io/badge/Ubuntu%20%7C%20Debian-amd64%20%C2%B7%20arm64-E95420)

**[Dokumentacja](https://33dew.github.io/aiodeploy/)**

</div>

---

## Instalacja

Na świeżym VPS z Ubuntu albo Debianem, jako root:

```sh
curl -fsSL https://github.com/33dew/aiodeploy/releases/latest/download/install.sh | sudo bash
```

Instalator stawia Caddy, Dockera i panel, ustawia firewall (22, 80, 443) i na końcu wypisuje link do założenia konta właściciela. Całość trwa około minuty.

Od razu z domeną i HTTPS:

```sh
curl -fsSL https://github.com/33dew/aiodeploy/releases/latest/download/install.sh \
  | sudo bash -s -- --domain panel.twojadomena.pl --email ty@twojadomena.pl
```

Rekord A domeny musi wskazywać na IP serwera. Domenę możesz też dodać później komendą `aio domain panel.twojadomena.pl`.

<details>
<summary>Wszystkie opcje instalatora</summary>

| Opcja                 | Co robi                                                   |
| --------------------- | --------------------------------------------------------- |
| `--domain <host>`     | domena panelu, np. `panel.example.com`                    |
| `--email <adres>`     | e-mail do powiadomień Let's Encrypt                       |
| `--version <tag>`     | konkretna wersja zamiast najnowszej                       |
| `--docker`            | instaluje Dockera bez pytania                             |
| `--no-docker`         | pomija Dockera                                            |
| `--yes`               | bez pytań, konto właściciela zakładasz w przeglądarce     |
| `--force`             | reinstalacja na istniejącej instalacji (dane zostają)     |
| `--tarball <plik>`    | instalacja z lokalnej paczki zamiast pobierania z GitHuba |
| `--repo <owner/name>` | inne repozytorium z wydaniami                             |

</details>

**Wymagania:** Ubuntu 22.04 / 24.04 / 26.04 albo Debian 12 / 13, amd64 lub arm64, 1 GB RAM, dostęp root. Panel zużywa około 50 MB RAM.

## Co potrafi

- **Apki w kilka kliknięć.** Z obrazu Dockera, repozytorium Git (także prywatnego) albo paczki ZIP. Gotowe szablony: strona statyczna, Node, Python, bot Discord. Własny `Dockerfile` też zadziała.
- **Domeny i SSL bez konfiguracji.** Dodajesz domenę do apki, a Caddy sam pobiera i odnawia certyfikat Let's Encrypt. Panel sprawdza, czy DNS wskazuje na serwer.
- **Porty same się przydzielają.** Apki słuchają tylko na `127.0.0.1`, a na zewnątrz wychodzą przez proxy.
- **Logi i konsola na żywo.** Podgląd logów, wysyłanie komend do procesu, zużycie CPU i RAM.
- **Menedżer plików** z edytorem Monaco, bez SSH i FTP.
- **Historia deployów i rollback** jednym kliknięciem.
- **Zmienne środowiskowe** szyfrowane na dysku.
- **Działa po restarcie serwera.** Baza panelu jest źródłem prawdy, a stan Dockera i Caddy jest z nią uzgadniany przy starcie.
- **Bazy danych jednym kliknięciem.** PostgreSQL, MySQL, MariaDB, Redis i MongoDB z przeglądarką tabel, konsolą zapytań i codziennymi backupami.
- **Zespół.** Zaproszenia linkiem, role i uprawnienia per apka, logowanie dwuskładnikowe.
- **Ciemny i jasny motyw**, działa też na telefonie.

## Zarządzanie serwerem: `aio`

| Komenda                     | Co robi                                                    |
| --------------------------- | ---------------------------------------------------------- |
| `aio status`                | stan panelu, proxy i Dockera                               |
| `aio logs`                  | logi panelu (`--caddy` dla proxy)                          |
| `aio domain <host>`         | ustawia domenę panelu i włącza HTTPS                       |
| `aio reset-password <user>` | nowe hasło (`--generate` losuje)                           |
| `aio reset-2fa <user>`      | wyłącza 2FA użytkownikowi bez dostępu do telefonu          |
| `aio backup`                | kopia bazy, klucza i konfiguracji (`--apps` z danymi apek) |
| `aio update`                | aktualizacja do najnowszego wydania                        |
| `aio uninstall`             | usuwa panel (`--purge` także apki i dane)                  |

## Jak to działa

```
            internet
               │ 80 / 443
         ┌─────▼─────┐
         │   Caddy   │  SSL, domeny, reverse proxy
         └─────┬─────┘
     ┌─────────┼──────────────┐
     ▼         ▼              ▼
  panel     apka A         apka B      ← tylko 127.0.0.1
 (Node)   (kontener)     (kontener)
     │
  SQLite  → źródło prawdy, z którym uzgadniany jest Docker i Caddy
```

- Panel to jeden proces Node (Hono + SQLite) uruchamiany przez systemd, razem z własną kopią Node w `/opt/aiodeploy`.
- Konfiguracja: `/etc/aiodeploy/aiodeploy.env`, dane: `/var/lib/aiodeploy`.
- Caddy konfigurowany jest przez admin API dostępne tylko lokalnie.

## Bezpieczeństwo

Panel z dostępem do Dockera i plików to w praktyce root na serwerze, więc:

- gdy jest domena, panel działa wyłącznie po HTTPS,
- każde wejście jest walidowane, komendy systemowe idą przez `execFile` z tablicą argumentów, nigdy przez shell,
- kontenery bez `--privileged` i bez dostępu do `docker.sock`, z limitami zasobów,
- sekrety szyfrowane kluczem z `/var/lib/aiodeploy/secret.key`,
- ochrona CSRF, rate limiting, nagłówki bezpieczeństwa i dziennik zdarzeń.

## Plan

- [x] Apki z Dockera, Git i ZIP, szablony, konsola, pliki, rollback
- [x] Domeny i SSL przez Caddy, instalator, CLI `aio`, wydania amd64/arm64
- [x] Bazy danych jednym kliknięciem (Postgres, MySQL, Redis, Mongo), backupy, konsola SQL
- [x] Zaproszenia, role i uprawnienia per apka, 2FA
- [ ] Tryb natywny bez Dockera (systemd)
- [ ] Auto-deploy po pushu, powiadomienia na Discordzie, docker-compose

Szczegóły w [PLAN.md](PLAN.md).

## Development

Wymagania: Node 24+, pnpm.

```sh
pnpm install
pnpm dev
```

- UI: http://localhost:5173 (proxy `/api` → serwer na porcie 3000).
- Przy pierwszym uruchomieniu serwer wypisuje link `/setup?token=...` do założenia konta właściciela.
- Dane deweloperskie lądują w `apps/server/.data`.

```
apps/server      API (Hono, SQLite + Drizzle), w produkcji serwuje też UI
apps/web         panel (React 19, Vite, TanStack Router/Query, Tailwind 4)
apps/docs        dokumentacja (Astro Starlight, GitHub Pages)
packages/shared  schematy Zod i typy wspólne dla API i UI
installer        install.sh, CLI aio, unit systemd
```

<details>
<summary>Komendy</summary>

| Komenda                                                      | Co robi                                           |
| ------------------------------------------------------------ | ------------------------------------------------- |
| `pnpm dev`                                                   | serwer + UI w trybie watch                        |
| `pnpm build`                                                 | buduje UI i bundluje serwer do `apps/server/dist` |
| `pnpm start`                                                 | uruchamia zbudowany panel                         |
| `pnpm lint` / `pnpm fix`                                     | Biome: sprawdzenie / automatyczne poprawki        |
| `pnpm typecheck`                                             | sprawdzanie typów                                 |
| `pnpm test`                                                  | testy                                             |
| `pnpm check`                                                 | lint, typy i testy                                |
| `pnpm --filter @aiodeploy/server db:generate --name <nazwa>` | migracja po zmianie `src/db/schema.ts`            |

</details>

<details>
<summary>Zmienne środowiskowe</summary>

| Zmienna            | Domyślnie                                  | Opis                                                                      |
| ------------------ | ------------------------------------------ | ------------------------------------------------------------------------- |
| `AIO_HOST`         | `127.0.0.1`                                | adres nasłuchu                                                            |
| `AIO_PORT`         | `3000`                                     | port                                                                      |
| `AIO_DATA_DIR`     | `.data` (dev), `/var/lib/aiodeploy` (prod) | katalog z bazą i danymi                                                   |
| `AIO_PUBLIC_URL`   | brak                                       | publiczny adres panelu; `https://` włącza ciasteczka `Secure`             |
| `AIO_TRUST_PROXY`  | `false`                                    | ufaj `X-Forwarded-*` (panel za Caddy)                                     |
| `AIO_CADDY_URL`    | `http://127.0.0.1:2019` (prod), brak (dev) | admin API Caddy; `off` wyłącza integrację                                 |
| `AIO_REPO`         | `33dew/aiodeploy`                          | repozytorium GitHub z wydaniami (`aio update` i sprawdzanie aktualizacji) |
| `AIO_UPDATE_CHECK` | `true` (prod), `false` (dev)               | co 12 h sprawdzaj, czy jest nowa wersja panelu                            |

</details>

Wydanie: tag `v*` uruchamia [workflow release](.github/workflows/release.yml), który buduje paczki amd64 i arm64, publikuje je razem z `install.sh` i `SHA256SUMS`.
