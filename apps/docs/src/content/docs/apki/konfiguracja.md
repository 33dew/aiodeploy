---
title: Konfiguracja
description: Port, komenda startowa, limity zasobów i dane trwałe.
sidebar:
  order: 2
---

Ustawienia apki znajdziesz w zakładce **Settings**. Po zapisaniu działająca apka jest od razu wdrażana ponownie z tym samym obrazem, bez budowania od nowa.

## Port

**Port wewnętrzny** to port, na którym apka słucha w kontenerze. Panel przekazuje go w zmiennej `PORT`, więc najprościej napisać apkę tak, żeby z niej korzystała:

```js
app.listen(process.env.PORT ?? 3000);
```

Na serwerze panel przydziela apce wolny port z zakresu 20000–29999, dostępny tylko na `127.0.0.1`. Z internetu apka jest widoczna wyłącznie przez [domenę](../domeny/) i Caddy.

Strony statyczne zawsze słuchają na porcie 80. Apki bez portu, np. boty, nie dostają ani portu, ani domeny.

## Komenda startowa

Nadpisuje komendę, którą panel wykrył albo którą ma obraz. Przydaje się, gdy apka startuje nietypowo, np. `node dist/server.js` albo `gunicorn app:app`.

## Limity zasobów

- **Pamięć:** od 32 MB wzwyż. Po przekroczeniu limitu proces zostaje zabity i, jeśli włączony jest auto restart, uruchomiony ponownie.
- **CPU:** ułamek rdzeni, np. `0.5` to połowa jednego rdzenia.

Bieżące zużycie CPU i RAM widać na stronie apki.

## Auto restart

Gdy jest włączony, Docker podnosi apkę po awarii i po restarcie serwera. Zostaw go włączonego, chyba że apka ma się wykonać raz i skończyć.

## Dane trwałe

Kontener jest odtwarzany przy każdym deployu, więc wszystko, co apka zapisze w swoim katalogu, znika. Do trwałych danych służy katalog **`/data`**: jest montowany z serwera i przetrwa deploye, restarty i rollbacki.

```python
db = sqlite3.connect("/data/bot.db")
```

Zawartość `/data` widać w [menedżerze plików](../konsola-i-pliki/) i trafia do kopii `aio backup --apps`.
