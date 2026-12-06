---
title: Komenda aio
description: Zarządzanie panelem z wiersza poleceń na serwerze.
sidebar:
  order: 1
---

Instalator dodaje komendę `aio`. Większość podkomend wymaga roota, więc uruchamiaj je przez `sudo`.

| Komenda                     | Co robi                                                                                                                   |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `aio status`                | stan panelu, proxy i Dockera oraz liczba apek, domen i użytkowników                                                       |
| `aio logs`                  | logi panelu na żywo; `-n 200` zmienia liczbę linii, `--no-follow` wypisuje i kończy, `--caddy` pokazuje logi proxy        |
| `aio setup`                 | zakłada konto ownera i ustawia adres panelu (`--domain`, `--email`)                                                       |
| `aio domain [host]`         | pokazuje, ustawia albo z `--remove` usuwa domenę panelu                                                                   |
| `aio reset-password <user>` | ustawia nowe hasło; `--generate` losuje je i wypisuje                                                                     |
| `aio reset-2fa <user>`      | wyłącza 2FA użytkownikowi, który stracił telefon                                                                          |
| `aio backup`                | kopia bazy panelu, klucza szyfrującego i konfiguracji; `--apps` dołącza pliki apek, `-o <katalog>` zmienia miejsce zapisu |
| `aio update`                | aktualizacja do najnowszego wydania, [szczegóły](../aktualizacje/)                                                        |
| `aio uninstall`             | usuwa panel; `--purge` usuwa też apki i wszystkie dane                                                                    |
| `aio version`               | wypisuje zainstalowaną wersję                                                                                             |

## Kopia całego panelu

```sh
sudo aio backup --apps
```

Tworzy archiwum `aiodeploy-<wersja>-<data>.tar.gz` w `/var/lib/aiodeploy/backups`. Zawiera bazę panelu, klucz szyfrujący sekrety, plik konfiguracji i, z `--apps`, pliki wszystkich apek.

:::caution
Archiwum zawiera klucz, którym zaszyfrowane są zmienne środowiskowe i hasła baz. Trzymaj je tak samo bezpiecznie jak dostęp do serwera.
:::

Bazy danych mają osobne [backupy](../../bazy/backupy/) w panelu.
