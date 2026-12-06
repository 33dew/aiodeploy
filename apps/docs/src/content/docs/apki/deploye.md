---
title: Deploye i rollback
description: Historia wdrożeń, ponowny deploy i powrót do poprzedniej wersji.
sidebar:
  order: 6
---

Zakładka **Deployments** pokazuje historię wdrożeń: kiedy, kto, z jakiego commita, ile trwało i pełny log budowania.

## Redeploy

Przycisk **Redeploy** zależy od źródła apki:

- **Git:** pobiera najnowszy commit z gałęzi, buduje obraz i podmienia kontener.
- **ZIP:** buduje od nowa z plików w `source/`.
- **Obraz:** pobiera obraz ponownie i odtwarza kontener.

Stary kontener działa, dopóki nowy obraz się nie zbuduje. Jeśli budowanie się nie uda, apka zostaje na poprzedniej wersji.

## Rollback

Panel trzyma 3 ostatnie obrazy. Przy każdym z nich w historii jest przycisk **Roll back to this**, który od razu uruchamia tę wersję, bez budowania.

Rollback nie rusza katalogu [`/data`](../konfiguracja/#dane-trwałe) ani zmiennych środowiskowych.
