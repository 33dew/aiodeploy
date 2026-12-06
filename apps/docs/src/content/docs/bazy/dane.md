---
title: Przeglądarka i konsola
description: Podgląd tabel z filtrami i konsola zapytań w przeglądarce.
sidebar:
  order: 2
---

## Przeglądarka danych

Zakładka **Tables** (w MongoDB **Collections**, w Redisie **Keys**) pokazuje listę tabel i ich zawartość:

- sortowanie po kolumnie i stronicowanie,
- filtry po kolumnach: równe, różne, zawiera, zaczyna się od, większe, mniejsze, puste i niepuste,
- podgląd całego wiersza w okienku, wygodny przy długich tekstach i JSON-ach.

Przeglądarka tylko czyta dane. Do zmian służy konsola.

## Konsola zapytań

Zakładka **SQL console** (w MongoDB i Redisie **Commands**) to edytor z podświetlaniem składni:

- SQL w PostgreSQL, MySQL i MariaDB,
- komendy w Redisie, np. `GET klucz` albo `HGETALL user:1`,
- komendy bazy w MongoDB jako JSON, np. `{ "find": "orders", "filter": {}, "limit": 20 }`.

Zapytanie uruchamiasz przyciskiem albo skrótem **⌘↵** (**Ctrl+Enter**). Wynik pokazuje się w tabeli i możesz go skopiować jako CSV. Zwracanych jest najwyżej 1000 wierszy, a zapytanie trwające dłużej niż 30 sekund zostaje przerwane. Panel pamięta historię zapytań w przeglądarce.

:::caution
Konsola działa z pełnymi uprawnieniami użytkownika bazy, więc `DROP TABLE` naprawdę usuwa tabelę. Przed większymi zmianami zrób [backup](../backupy/).
:::
