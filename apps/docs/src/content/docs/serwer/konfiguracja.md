---
title: Konfiguracja
description: Zmienne środowiskowe panelu i ścieżki na serwerze.
sidebar:
  order: 3
---

Konfiguracja panelu leży w `/etc/aiodeploy/aiodeploy.env`. Po zmianie zrestartuj panel:

```sh
sudo systemctl restart aiodeploy
```

| Zmienna            | Domyślnie                        | Opis                                                                 |
| ------------------ | -------------------------------- | -------------------------------------------------------------------- |
| `AIO_HOST`         | `127.0.0.1`                      | adres nasłuchu                                                       |
| `AIO_PORT`         | `3000`, instalator wybiera wolny | port panelu                                                          |
| `AIO_DATA_DIR`     | `/var/lib/aiodeploy`             | katalog z bazą i danymi                                              |
| `AIO_PUBLIC_URL`   | brak                             | publiczny adres panelu; `https://` włącza ciasteczka `Secure`        |
| `AIO_TRUST_PROXY`  | `true` po instalacji             | ufaj nagłówkom `X-Forwarded-*` od Caddy                              |
| `AIO_CADDY_URL`    | `http://127.0.0.1:2019`          | admin API Caddy; `off` wyłącza integrację                            |
| `AIO_ACME_EMAIL`   | brak                             | e-mail do Let's Encrypt                                              |
| `AIO_PUBLIC_IP`    | wykrywany                        | publiczne IP serwera, po przecinku, gdy wykrywanie zawodzi           |
| `AIO_REPO`         | `33dew/aiodeploy`                | repozytorium z wydaniami dla `aio update` i sprawdzania aktualizacji |
| `AIO_UPDATE_CHECK` | `true`                           | co 12 h sprawdzaj, czy jest nowa wersja                              |

Domenę panelu zmieniaj komendą [`aio domain`](../cli/), a nie ręcznie w tym pliku.

## Ścieżki

| Ścieżka                           | Zawartość                          |
| --------------------------------- | ---------------------------------- |
| `/opt/aiodeploy/releases/`        | zainstalowane wersje panelu        |
| `/opt/aiodeploy/current`          | dowiązanie do aktywnej wersji      |
| `/var/lib/aiodeploy/aiodeploy.db` | baza panelu (SQLite)               |
| `/var/lib/aiodeploy/secret.key`   | klucz szyfrujący sekrety           |
| `/var/lib/aiodeploy/apps/<id>/`   | `source/` i `data/` każdej apki    |
| `/var/lib/aiodeploy/backups/`     | kopie z `aio backup` i backupy baz |
