---
title: Architektura
description: Jak zbudowany jest aiodeploy, dla osób, które chcą coś zmienić.
sidebar:
  order: 1
---

Monorepo pnpm z trzema pakietami:

```
apps/server      API (Hono, SQLite + Drizzle), w produkcji serwuje też UI
apps/web         panel (React 19, Vite, TanStack Router i Query, Tailwind 4)
apps/docs        ta dokumentacja (Astro Starlight)
packages/shared  schematy Zod i typy wspólne dla API i UI
installer        install.sh i unit systemd
```

## Serwer

- **Hono** na Node 24, jeden proces, bundlowany przez esbuild do jednego pliku.
- **SQLite** przez Drizzle. Migracje leżą w `apps/server/drizzle` i są wykonywane przy starcie.
- **Docker** przez Docker Engine API na gnieździe Unix, bez CLI.
- **Caddy** przez admin API na `127.0.0.1:2019`.
- Baza panelu jest źródłem prawdy. Przy starcie i cyklicznie panel uzgadnia z nią stan kontenerów i tras w Caddy.

## Zasady

- Każde wejście jest walidowane schematami Zod z `packages/shared`, wspólnymi dla API i UI.
- Komendy systemowe tylko przez `execFile` z tablicą argumentów.
- Każdy endpoint ma testy w `apps/server/test` (Vitest, baza w pamięci, atrapy Dockera i Caddy).
- Zmiana schematu bazy wymaga migracji generowanej przez Drizzle Kit, nigdy ręcznej edycji.
