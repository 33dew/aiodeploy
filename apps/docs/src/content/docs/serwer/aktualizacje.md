---
title: Aktualizacje
description: Jak sprawdzić i zainstalować nową wersję panelu.
sidebar:
  order: 2
---

## Powiadomienie w panelu

Panel co 12 godzin sprawdza na GitHubie, czy jest nowsze wydanie. Gdy jest, owner i admini widzą w menu bocznym kafelek **Update available**, a na stronie **Server** kartę z numerem wersji, najważniejszymi zmianami i linkiem do changelogu. Przycisk **Check now** sprawdza od razu.

Sprawdzanie wyłączysz zmienną `AIO_UPDATE_CHECK=false` w [konfiguracji](../konfiguracja/).

## Instalacja nowej wersji

Na serwerze:

```sh
sudo aio update
```

Komenda:

1. pobiera paczkę dla architektury serwera i sprawdza jej sumę SHA-256,
2. robi kopię bazy panelu,
3. rozpakowuje nową wersję obok starej i przełącza na nią,
4. restartuje panel i czeka, aż odpowie. Jeśli nowa wersja nie wstanie, wraca do poprzedniej.

Apki działają przez cały czas, a panel jest niedostępny przez około 20 sekund. Na dysku zostają dwie ostatnie wersje.

| Opcja             | Co robi                                            |
| ----------------- | -------------------------------------------------- |
| `--check`         | tylko sprawdza, czy jest nowsza wersja             |
| `--version <tag>` | instaluje konkretną wersję, np. `v0.2.0`           |
| `--force`         | instaluje ponownie, nawet gdy wersja jest aktualna |
