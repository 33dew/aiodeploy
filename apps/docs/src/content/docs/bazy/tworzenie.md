---
title: Tworzenie i podłączanie
description: Baza danych jednym kliknięciem, z gotowymi zmiennymi w apce.
sidebar:
  order: 1
---

Bazy danych działają w osobnych kontenerach, z danymi na wolumenie, który przetrwa restarty i aktualizacje.

## Silniki

| Silnik     | Wersje                    |
| ---------- | ------------------------- |
| PostgreSQL | 17, 16, 15                |
| MySQL      | MySQL 8.4 LTS, MariaDB 11 |
| Redis      | Redis 7.4, Valkey 8       |
| MongoDB    | 8.0, 7.0                  |

## Tworzenie

W zakładce **Databases** kliknij **New database**, wybierz silnik i wersję i nadaj nazwę. Panel wygeneruje użytkownika i silne hasło, uruchomi kontener i poczeka, aż baza będzie gotowa.

Bazy dostępne są tylko z serwera: port jest wystawiony na `127.0.0.1`, nigdy na zewnątrz. Żeby połączyć się z bazą z własnego komputera, użyj tunelu SSH:

```sh
ssh -L 5432:127.0.0.1:<port-bazy> root@twoj-serwer
```

Port i connection string znajdziesz w szczegółach bazy. Hasło jest ukryte, dopóki go nie odsłonisz, a przycisk **Copy** kopiuje pełny adres.

## Podłączanie do apki

Przycisk **Connect to app** wpina bazę w apkę. Apka dostaje gotowe zmienne środowiskowe i od razu się restartuje:

| Silnik         | Zmienne                                                                                      |
| -------------- | -------------------------------------------------------------------------------------------- |
| PostgreSQL     | `DATABASE_URL`, `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`                     |
| MySQL, MariaDB | `DATABASE_URL`, `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE` |
| Redis, Valkey  | `REDIS_URL`, `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`                                    |
| MongoDB        | `MONGODB_URI`, `MONGO_URL`                                                                   |

Apka łączy się z bazą po wewnętrznej sieci Dockera, po nazwie kontenera. Nie musisz niczego wpisywać ręcznie:

```js
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
```

Jedna baza może być podłączona do kilku apek.

## Reset hasła

**Reset password** generuje nowe hasło, zmienia je w bazie i aktualizuje zmienne we wszystkich podłączonych apkach, które od razu startują ponownie.
