# aiodeploy — plan projektu

Lekki, samodzielnie hostowany panel do stawiania apek na własnym VPS.
Jedna komenda instaluje wszystko, potem w przeglądarce dodajesz strony WWW, boty Discord, API i bazy danych.
Dla siebie i osób, które zaprosisz.

**Wyróżnik:** feeling Pterodactyla (konsola na żywo, file manager, start/stop) + wygoda Coolify (domena + SSL jednym kliknięciem), ale lekkie — ma działać komfortowo na VPS z 1 GB RAM.

---

## 1. Założenia

| Cel                     | Konkretnie                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------- |
| Instalacja              | `curl -fsSL https://<domena>/install.sh \| sudo bash` na czystym Ubuntu 22.04 / 24.04 |
| Zużycie                 | panel < 150 MB RAM w spoczynku                                                        |
| Tryby uruchamiania apek | **Docker** albo **natywnie** (systemd), wybór per apka                                |
| Sieć                    | apki słuchają tylko na `127.0.0.1`, na świat wystawione tylko 80/443 przez Caddy      |
| SSL                     | automatyczny Let's Encrypt dla każdej podpiętej domeny                                |
| Użytkownicy             | owner + zaproszeni, uprawnienia per apka                                              |

**Poza zakresem MVP:** wiele serwerów (klaster), billing, serwery gier, Kubernetes.

---

## 2. Stack

| Warstwa                        | Wybór                                                          | Dlaczego                                                                                     |
| ------------------------------ | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Runtime                        | **Node.js 24 LTS** + TypeScript                                | stabilny, wszystkie biblioteki działają; Bun jako opcja później                              |
| API                            | **Hono** (albo Fastify)                                        | lekki, szybki, dobre typy, WebSockety                                                        |
| Walidacja / typy współdzielone | **Zod**                                                        | te same schematy w API i froncie                                                             |
| Baza panelu                    | **SQLite** + **Drizzle ORM** (`better-sqlite3`)                | zero konfiguracji, jeden plik, łatwy backup                                                  |
| Frontend                       | **React + Vite + TanStack Query/Router**, Tailwind + shadcn/ui | szybko się pisze, ładnie wygląda                                                             |
| Edytor plików                  | **Monaco**                                                     | ten sam co w VS Code                                                                         |
| Terminal / logi                | **xterm.js** po WebSocket                                      | konsola jak w Pterodactylu                                                                   |
| Reverse proxy + SSL            | **Caddy** (admin API na `127.0.0.1:2019`)                      | sam robi certyfikaty, konfiguracja zmieniana w locie przez API, bez generowania plików nginx |
| Docker                         | **dockerode**                                                  | oficjalne Docker Engine API                                                                  |
| Natywne procesy                | **systemd** (unity per apka) + **mise** do wersji Node/Python  | restart po crashu, limity RAM/CPU, logi w journald                                           |
| Monorepo                       | **pnpm workspaces**                                            |                                                                                              |
| Bundling                       | **esbuild** (API do jednego pliku), Vite (front)               | release = jeden tarball                                                                      |

### TS vs Go vs Rust — czy to robi różnicę?

Dla tego projektu **nie na tyle, żeby rezygnować z TS**. Panel głównie woła Dockera, systemd i Caddy oraz przesyła logi — wąskim gardłem nigdy nie będzie szybkość języka.

|                            | TypeScript (Node)                                           | Go                                  | Rust                          |
| -------------------------- | ----------------------------------------------------------- | ----------------------------------- | ----------------------------- |
| RAM panelu                 | ~60–120 MB                                                  | ~15–40 MB                           | ~5–20 MB                      |
| Dystrybucja                | tarball z Node (albo `bun build --compile` → 1 plik ~90 MB) | 1 mała binarka                      | 1 mała binarka                |
| Tempo pisania              | najszybsze, ten sam język co front                          | szybkie                             | najwolniejsze                 |
| Ekosystem do tego projektu | dockerode, ssh2, xterm, zod — wszystko jest                 | bardzo dobry (Docker sam jest w Go) | OK, ale więcej ręcznej roboty |
| Wspólne typy z frontem     | tak                                                         | nie                                 | nie                           |

Wniosek: **TS**. Różnica ~80 MB RAM nie ma znaczenia przy 1 GB. Jeśli kiedyś będzie trzeba, małego agenta (np. do multi-serwer) można dopisać w Go, a panel zostaje w TS.

---

## 3. Architektura

```
                 Internet
                    │ 80/443
              ┌─────▼─────┐
              │   Caddy   │  ← konfigurowany przez admin API
              └─┬───────┬─┘
     panel.domena│       │ app.domena / bot-api.domena
          ┌──────▼──┐  ┌─▼──────────────────────────────┐
          │ aiodeploy│  │ apki na 127.0.0.1:20000–29999 │
          │  (Node)  │  │  • kontenery Docker            │
          │ API + UI │  │  • usługi systemd (natywne)    │
          └──┬───┬───┘  └────────────────────────────────┘
             │   │
   SQLite ◄──┘   ├──► Docker Engine API (/var/run/docker.sock)
                 ├──► systemctl / journalctl
                 └──► Caddy admin API (127.0.0.1:2019)
```

### Struktura repo

```
aiodeploy/
├── apps/
│   ├── server/          API, WebSockety, sterowniki, CLI
│   │   └── src/
│   │       ├── routes/        auth, apps, files, databases, domains, users
│   │       ├── drivers/       docker.ts, native.ts  (wspólny interfejs RuntimeDriver)
│   │       ├── services/      ports, caddy, git, builds, files, db-engines
│   │       ├── db/            schema.ts (Drizzle), migracje
│   │       ├── ws/            logi, konsola, statystyki
│   │       └── cli/           komenda `aio`
│   └── web/             React UI
├── packages/
│   └── shared/          schematy Zod, typy, stałe
├── installer/
│   └── install.sh
└── templates/           definicje szablonów apek (JSON/TS)
```

### Kluczowy interfejs: sterownik uruchamiania

```ts
interface RuntimeDriver {
  deploy(app: App, build: BuildResult): Promise<void>;
  start(app: App): Promise<void>;
  stop(app: App): Promise<void>;
  restart(app: App): Promise<void>;
  remove(app: App): Promise<void>;
  status(app: App): Promise<AppStatus>;
  logs(app: App, opts: { follow: boolean; tail: number }): AsyncIterable<string>;
  stats(app: App): Promise<{ cpu: number; memory: number }>;
  sendInput?(app: App, line: string): Promise<void>;
}
```

Reszta panelu nie wie, czy apka stoi w Dockerze czy natywnie — to pozwala dodać tryb natywny później bez przepisywania UI.

---

## 4. Moduły

### 4.1 Instalator (`install.sh`)

1. Sprawdza: root, Ubuntu 22.04/24.04, architektura (amd64/arm64), wolne porty 80/443.
2. Instaluje: `curl git ufw`, **Caddy** (oficjalne repo), opcjonalnie **Docker** (oficjalne repo), **mise**.
3. Pobiera release (tarball z Node + zbudowany panel) do `/opt/aiodeploy`, dane w `/var/lib/aiodeploy`.
4. Tworzy usługę `aiodeploy.service`, włącza UFW (22, 80, 443).
5. Interaktywny setup w CLI: domena panelu (albo samo IP), login i hasło admina, czy instalować Dockera.
6. Wypisuje link do panelu.

Bez domeny: panel na `http://IP:PORT` z wyraźnym ostrzeżeniem i sugestią tunelu SSH, dopóki nie podepniesz domeny.

### 4.2 CLI `aio`

`aio status` · `aio logs` · `aio reset-password <user>` · `aio update` · `aio backup` · `aio uninstall`

### 4.3 Apki

- **Źródła:** repo Git (publiczne / token / deploy key), upload ZIP, gotowy obraz Docker.
- **Szablony na start:** Strona statyczna · Node.js (API/bot) · Python (API/bot) · Bot Discord (Node/Python) · Dowolny obraz Docker.
- **Build:**
  - Docker: własny `Dockerfile` albo auto-detekcja (Railpack/Nixpacks) → obraz `aiodeploy/<app>:<deploy-id>`.
  - Natywnie: `mise` instaluje wersję runtime, `npm ci` / `pip install` w katalogu apki.
  - Strona statyczna: brak procesu — Caddy serwuje pliki bezpośrednio.
- **Per apka:** start/stop/restart, logi na żywo, konsola (stdin), zmienne środowiskowe (szyfrowane w bazie), limity RAM/CPU, historia deployów z rollbackiem, auto-restart po crashu.

### 4.4 Porty

- Pula `20000–29999`, przydział zapisany w SQLite (unikalny indeks).
- Przed przydzieleniem test `net.createServer().listen()` czy port faktycznie wolny.
- Apka dostaje `PORT` w env i bind na `127.0.0.1` (Docker: `-p 127.0.0.1:PORT:PORT_W_KONTENERZE`).
- Konflikt niemożliwy, bo jedynym źródłem prawdy jest panel. Ręczne wystawienie portu na świat (np. bot z UDP) — opcja z ostrzeżeniem, automatycznie dodaje regułę UFW.

### 4.5 Domeny i SSL

- Podpięcie domeny do apki = route w Caddy przez admin API (`reverse_proxy 127.0.0.1:PORT` albo `file_server`).
- Caddy sam wystawia i odnawia certyfikat Let's Encrypt.
- Panel sprawdza przed zapisaniem, czy rekord A/AAAA domeny wskazuje na IP serwera, i podpowiada, co ustawić.
- Konfiguracja Caddy odtwarzana z bazy przy starcie panelu (baza = źródło prawdy).

### 4.6 File manager

- Zakres: tylko katalog danej apki (`/var/lib/aiodeploy/apps/<id>`), ochrona przed path traversal (`realpath` + sprawdzenie prefiksu, blokada symlinków wychodzących poza katalog).
- Lista, upload (drag & drop, duże pliki chunkami), pobieranie, edycja w Monaco, zmiana nazwy, usuwanie, tworzenie folderów, zip/unzip.

### 4.7 Bazy danych

- Jednym kliknięciem: **PostgreSQL, MySQL/MariaDB, Redis, MongoDB** (kontenery Docker; wymaga Dockera).
- Wygenerowane hasło, connection string do skopiowania, przycisk „podłącz do apki” (wstrzykuje `DATABASE_URL` do env).
- Dostęp: tylko `127.0.0.1` / wewnętrzna sieć Docker; opcjonalnie wystawienie na zewnątrz z ostrzeżeniem.
- Zarządzanie: lista baz i użytkowników, reset hasła, backup (dump) i restore, prosta konsola SQL. Później przeglądarka tabel.

### 4.8 Użytkownicy i uprawnienia

- Role globalne: `owner`, `admin`, `member`.
- Uprawnienia per apka: `view`, `console`, `files`, `deploy`, `settings`.
- Zaproszenia linkiem jednorazowym z czasem wygaśnięcia.
- Hasła: argon2id; sesje w ciasteczku `HttpOnly` + `SameSite`; **2FA TOTP**; rate limit logowania; log audytowy (kto co zrobił).

### 4.9 Monitoring (lekki)

- CPU/RAM/dysk serwera i per apka na dashboardzie (odświeżane po WebSocket).
- Status apek, powiadomienia o crashu na webhook Discorda.

---

## 5. Bezpieczeństwo

Panel z konsolą, plikami i dostępem do Dockera = de facto root na serwerze. Zasady od pierwszego dnia:

1. Panel nigdy nie jest wystawiony bez HTTPS, gdy jest domena.
2. Wszystkie wejścia walidowane Zodem, komendy systemowe tylko przez `execFile` z tablicą argumentów (nigdy sklejanie stringów do shella).
3. Natywne apki: osobny użytkownik systemowy per apka (`aio-<id>`), `ProtectSystem=strict`, `ProtectHome=yes`, `NoNewPrivileges=yes`, `MemoryMax`, `CPUQuota` w unicie systemd.
4. Kontenery: bez `--privileged`, bez montowania docker.sock, limity zasobów.
5. Sekrety (env, hasła baz) szyfrowane kluczem z `/var/lib/aiodeploy/secret.key` (chmod 600).
6. CSRF, rate limiting, nagłówki bezpieczeństwa, audyt log.
7. Etap późniejszy: rozdzielenie na nieuprzywilejowany panel + mały uprzywilejowany agent na unix sockecie.

---

## 6. Etapy

### Etap 0 — fundamenty (tydzień 1)

- [x] Monorepo pnpm, TS strict, Biome, Vitest
- [x] Szkielet `server` (Hono) i `web` (Vite + React), wspólne `shared`
- [x] SQLite + Drizzle + migracje
- [x] Logowanie admina, sesje

**Gotowe gdy:** logujesz się do pustego panelu lokalnie.

### Etap 1 — Docker + konsola (tygodnie 2–3)

- [x] Sterownik Docker: deploy z obrazu, start/stop/restart/remove
- [x] Przydział portów
- [x] Logi na żywo + konsola (WebSocket, stdin)
- [x] Zmienne środowiskowe, statystyki CPU/RAM

**Gotowe gdy:** odpalasz `nginx:alpine` albo bota z obrazu i widzisz jego logi w panelu.

### Etap 2 — Git, build, file manager (tygodnie 4–5)

- [x] Deploy z repo Git i ZIP, build Dockerfile / auto-detekcja
- [x] Szablony: statyczna, Node, Python, bot Discord
- [x] File manager z Monaco
- [x] Historia deployów + rollback

**Gotowe gdy:** wrzucasz link do repo bota Discord i bot działa.

### Etap 3 — domeny, SSL, instalator (tydzień 6)

- [x] Integracja z Caddy admin API, sprawdzanie DNS
- [x] `install.sh` + CLI `aio`
- [x] Release w GitHub Actions (tarball amd64/arm64)

**Gotowe gdy:** na świeżym VPS jedna komenda → panel na `https://panel.twojadomena.pl` → strona na `https://strona.twojadomena.pl`.

**→ Tu jest MVP, którego już realnie używasz.**

### Etap 4 — bazy danych i użytkownicy (tygodnie 7–8)

- [x] Postgres/MySQL/Redis/Mongo jednym kliknięciem, „podłącz do apki”, reset hasła
- [x] Backup/restore (ręczne i nocne z retencją, pobieranie, kopia bezpieczeństwa przed restore), konsola SQL/Mongo/Redis, przeglądarka tabel z filtrami, sortowaniem i paginacją
- [x] Zaproszenia, role, uprawnienia per apka, 2FA, audyt log

### Etap 5 — tryb natywny (tygodnie 9–10)

- [ ] Sterownik systemd + mise, użytkownik systemowy per apka, limity
- [ ] Logi z journald, stdin przez named pipe / socket

### Etap 6 — dopracowanie

- [ ] Webhooki GitHub (auto-deploy po pushu)
- [ ] Backupy na S3 (lokalne nocne backupy baz są w etapie 4)
- [ ] Powiadomienia Discord, `aio update` z migracjami
- [ ] docker-compose jako typ apki

---

## 7. Ryzyka

| Ryzyko                                  | Jak ograniczyć                                                              |
| --------------------------------------- | --------------------------------------------------------------------------- |
| Tryb natywny okaże się studnią bez dna  | jest dopiero w etapie 5, za wspólnym interfejsem; Docker działa od początku |
| Dziura bezpieczeństwa = przejęty serwer | zasady z sekcji 5 od pierwszego commita, testy path traversal i uprawnień   |
| Rozjazd stanu (baza vs Docker vs Caddy) | baza = źródło prawdy, przy starcie panel uzgadnia stan (reconcile)          |
| Rozrost zakresu                         | trzymać się etapów; MVP = koniec etapu 3                                    |

---

## 8. Pierwsze kroki

1. Postawić szkielet monorepo (etap 0).
2. Do testów: lokalny VM z Ubuntu (Multipass/OrbStack) albo tani VPS testowy.
3. Najpierw przejść etap 1 z jednym obrazem Dockera, dopiero potem rozbudowywać.
