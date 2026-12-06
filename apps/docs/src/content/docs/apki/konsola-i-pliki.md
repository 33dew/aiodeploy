---
title: Konsola i pliki
description: Logi na żywo, komendy do procesu i edycja plików bez SSH.
sidebar:
  order: 5
---

## Konsola

Zakładka **Console** pokazuje logi apki na żywo, z poziomami (info, warn, error) i filtrowaniem.

Pole na dole wysyła tekst na **stdin** procesu. Przydaje się w botach i serwerach gier, które przyjmują komendy z konsoli. Strzałki w górę i w dół przewijają historię komend.

## Menedżer plików

Zakładka **Files** to przeglądarka plików apki:

- edytor z podświetlaniem składni (Monaco, ten sam co w VS Code),
- wgrywanie plików przeciąganiem, tworzenie katalogów, zmiana nazw i usuwanie,
- pobieranie pojedynczych plików.

Widoczne są dwa katalogi: `source/` z kodem apki i `data/`, czyli to, co apka widzi jako [`/data`](../konfiguracja/#dane-trwałe). Zmiany w `source/` wejdą w życie przy następnym deployu.
