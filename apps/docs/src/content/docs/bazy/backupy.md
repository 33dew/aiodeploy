---
title: Backupy
description: Codzienne kopie baz, pobieranie i przywracanie jednym kliknięciem.
sidebar:
  order: 3
---

Zakładka **Backups** w szczegółach bazy zbiera wszystkie kopie: ręczne, automatyczne i te zrobione przed przywróceniem.

## Kopie automatyczne

Domyślnie każda baza ma codzienny backup o 3:00 czasu serwera i trzyma 7 ostatnich kopii. W ustawieniach backupów możesz:

- wyłączyć automatyczne kopie,
- zmienić godzinę,
- ustawić, ile kopii trzymać (od 1 do 90).

Starsze automatyczne kopie są usuwane same. Kopie ręczne zostają, dopóki ich nie usuniesz.

## Kopia ręczna

**Create backup** robi kopię od razu. Baza działa normalnie w trakcie.

| Silnik         | Format                                                                      |
| -------------- | --------------------------------------------------------------------------- |
| PostgreSQL     | `pg_dump` w formacie custom, plik `.dump` (do wczytania przez `pg_restore`) |
| MySQL, MariaDB | `mysqldump`, plik `.sql.gz`                                                 |
| MongoDB        | `mongodump --archive`, plik `.archive.gz`                                   |
| Redis, Valkey  | snapshot, plik `.rdb`                                                       |

Każdą kopię możesz pobrać na swój komputer.

## Przywracanie

**Restore** zastępuje całą bazę zawartością kopii. Zanim to zrobi, panel automatycznie robi kopię bieżącego stanu (oznaczoną jako _pre-restore_), więc pomyłkę da się cofnąć.

Na czas przywracania apki podłączone do bazy mogą dostać błędy połączenia. Redis jest na chwilę restartowany.

## Gdzie leżą pliki

Kopie są w `/var/lib/aiodeploy/backups/databases` na serwerze. To ten sam dysk co baza, więc chronią przed pomyłką, ale nie przed awarią serwera. Ważne kopie pobieraj albo kopiuj w inne miejsce.
