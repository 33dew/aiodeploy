<div align="center">

<img src="assets/icon.svg" width="88" height="88" alt="AioDeploy">

# AioDeploy

**Samodzielnie hostowany panel do wdrażania aplikacji na własnym VPS.**

Strony WWW, boty Discord, API i bazy danych na Twoim serwerze, zarządzane z przeglądarki.<br>
Instalacja jedną komendą, automatyczne porty, domeny i certyfikaty SSL.

[![Release](https://img.shields.io/github/v/release/33dew/aiodeploy?include_prereleases&label=release)](https://github.com/33dew/aiodeploy/releases)
[![CI](https://github.com/33dew/aiodeploy/actions/workflows/ci.yml/badge.svg)](https://github.com/33dew/aiodeploy/actions/workflows/ci.yml)
![Ubuntu | Debian](https://img.shields.io/badge/Ubuntu%20%7C%20Debian-amd64%20%C2%B7%20arm64-E95420)

[Dokumentacja](https://33dew.github.io/aiodeploy/) ·
[Instalacja](https://33dew.github.io/aiodeploy/start/instalacja/) ·
[Pierwsza apka](https://33dew.github.io/aiodeploy/start/pierwsza-apka/) ·
[Wydania](https://github.com/33dew/aiodeploy/releases)

</div>

---

## Szybki start

Na świeżym serwerze z Ubuntu lub Debianem:

```sh
curl -fsSL https://github.com/33dew/aiodeploy/releases/latest/download/install.sh | sudo bash
```

Instalator konfiguruje Caddy, Dockera, firewall (22, 80, 443) i usługę systemd, a na końcu wyświetla link do utworzenia konta właściciela. Cały proces trwa około minuty.

Instalacja od razu z domeną i HTTPS:

```sh
curl -fsSL https://github.com/33dew/aiodeploy/releases/latest/download/install.sh \
  | sudo bash -s -- --domain panel.example.com --email admin@example.com
```

Rekord A domeny musi wskazywać na adres IP serwera. Domenę panelu można też ustawić później poleceniem `aio domain panel.example.com`.

<details>
<summary>Opcje instalatora</summary>

| Opcja                 | Opis                                                      |
| --------------------- | --------------------------------------------------------- |
| `--domain <host>`     | domena panelu, np. `panel.example.com`                    |
| `--email <adres>`     | adres do powiadomień Let's Encrypt                        |
| `--version <tag>`     | konkretna wersja zamiast najnowszej                       |
| `--docker`            | instaluje Dockera bez pytania                             |
| `--no-docker`         | pomija instalację Dockera                                 |
| `--yes`               | tryb nieinteraktywny, konto właściciela w przeglądarce    |
| `--force`             | ponowna instalacja na istniejącej (dane zostają)          |
| `--tarball <plik>`    | instalacja z lokalnej paczki zamiast pobierania z GitHuba |
| `--repo <owner/name>` | inne repozytorium z wydaniami                             |

</details>

### Wymagania

- Ubuntu 22.04, 24.04, 26.04 lub Debian 12, 13
- amd64 lub arm64
- 1 GB RAM (sam panel zużywa około 50 MB)
- dostęp root lub sudo

## Funkcje

**Aplikacje**

- Wdrażanie z obrazu Dockera, repozytorium Git (również prywatnego) lub archiwum ZIP.
- Automatyczne rozpoznawanie Node, Pythona i stron statycznych, obsługa własnego `Dockerfile`.
- Historia wdrożeń i przywracanie poprzedniej wersji jednym kliknięciem.
- Zmienne środowiskowe szyfrowane na dysku.

**Sieć**

- Domeny z automatycznym certyfikatem Let's Encrypt i odnawianiem przez Caddy.
- Weryfikacja rekordów DNS i CAA przed wystawieniem certyfikatu.
- Automatyczny przydział portów, aplikacje nasłuchują wyłącznie na `127.0.0.1`.

**Bazy danych**

- PostgreSQL, MySQL, MariaDB, Redis, Valkey i MongoDB tworzone jednym kliknięciem.
- Przeglądarka tabel, konsola zapytań i codzienne kopie zapasowe.

**Praca na żywo**

- Logi w czasie rzeczywistym i konsola z dostępem do stdin procesu.
- Zużycie CPU i pamięci dla każdej aplikacji.
- Menedżer plików z edytorem Monaco, bez potrzeby SSH czy FTP.

**Zespół**

- Zaproszenia przez link, role i uprawnienia na poziomie aplikacji.
- Uwierzytelnianie dwuskładnikowe (TOTP) i dziennik zdarzeń.

**Panel**

- Ciemny i jasny motyw, pełna obsługa urządzeń mobilnych.
- Po restarcie serwera stan Dockera i Caddy jest automatycznie uzgadniany z bazą panelu.

## Architektura

```
                internet
                   │ 80 / 443
             ┌─────▼─────┐
             │   Caddy   │  TLS, domeny, reverse proxy
             └─────┬─────┘
       ┌───────────┼───────────────┐
       ▼           ▼               ▼
     panel      aplikacja A     aplikacja B     127.0.0.1
    (Node)      (kontener)      (kontener)
       │
     SQLite     źródło prawdy dla Dockera i Caddy
```

- Panel to pojedynczy proces Node (Hono i SQLite) zarządzany przez systemd, dostarczany z własnym środowiskiem Node w `/opt/aiodeploy`.
- Konfiguracja znajduje się w `/etc/aiodeploy/aiodeploy.env`, dane w `/var/lib/aiodeploy`.
- Caddy jest konfigurowany przez admin API dostępne wyłącznie lokalnie.

Więcej w dokumentacji: [Architektura](https://33dew.github.io/aiodeploy/rozwoj/architektura/).

## Zarządzanie z terminala

Polecenie `aio` jest instalowane razem z panelem.

| Polecenie                   | Opis                                                            |
| --------------------------- | --------------------------------------------------------------- |
| `aio status`                | stan panelu, proxy i Dockera                                    |
| `aio logs`                  | logi panelu (`--caddy` dla proxy)                               |
| `aio domain <host>`         | ustawia domenę panelu i włącza HTTPS                            |
| `aio reset-password <user>` | ustawia nowe hasło (`--generate` generuje losowe)               |
| `aio reset-2fa <user>`      | wyłącza 2FA dla użytkownika, który utracił dostęp               |
| `aio backup`                | kopia bazy, klucza i konfiguracji (`--apps` z danymi aplikacji) |
| `aio update`                | aktualizacja do najnowszego wydania z automatycznym rollbackiem |
| `aio uninstall`             | usuwa panel (`--purge` również aplikacje i dane)                |

Pełna lista opcji: [CLI](https://33dew.github.io/aiodeploy/serwer/cli/).

## Bezpieczeństwo

Panel z dostępem do Dockera i systemu plików ma w praktyce uprawnienia administratora serwera, dlatego:

- po skonfigurowaniu domeny panel działa wyłącznie przez HTTPS;
- wszystkie dane wejściowe są walidowane, a polecenia systemowe uruchamiane bez pośrednictwa powłoki;
- kontenery działają bez `--privileged`, bez dostępu do `docker.sock` i z limitami zasobów;
- sekrety są szyfrowane kluczem przechowywanym w `/var/lib/aiodeploy/secret.key`;
- panel stosuje ochronę CSRF, limity żądań, nagłówki bezpieczeństwa i dziennik zdarzeń.

Szczegóły: [Bezpieczeństwo](https://33dew.github.io/aiodeploy/serwer/bezpieczenstwo/).

## Rozwój

Wymagania: Node 24 lub nowszy i pnpm.

```sh
pnpm install
pnpm dev
```

Interfejs działa pod `http://localhost:5173`, a przy pierwszym uruchomieniu serwer wyświetla link do utworzenia konta właściciela. Przed wysłaniem zmian uruchom `pnpm check` (lint, typy i testy).

```
apps/server      API (Hono, SQLite, Drizzle), w produkcji serwuje również interfejs
apps/web         interfejs panelu (React 19, Vite, TanStack Router i Query, Tailwind 4)
apps/docs        dokumentacja (Astro Starlight)
packages/shared  schematy Zod i typy wspólne dla API i interfejsu
installer        instalator, polecenie aio, usługa systemd
```

Polecenia, zmienne środowiskowe i proces wydawania: [Rozwój lokalny](https://33dew.github.io/aiodeploy/rozwoj/lokalnie/) oraz [Konfiguracja serwera](https://33dew.github.io/aiodeploy/serwer/konfiguracja/).
