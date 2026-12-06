---
title: Rozwój lokalny
description: Uruchomienie panelu i dokumentacji na własnym komputerze.
sidebar:
  order: 2
---

Wymagania: Node 24 lub nowszy, pnpm, opcjonalnie Docker.

```sh
pnpm install
pnpm dev
```

- UI: `http://localhost:5173`, z proxy `/api` do serwera na porcie 3000.
- Przy pierwszym uruchomieniu serwer wypisuje link `/setup?token=...` do założenia konta ownera.
- Dane deweloperskie lądują w `apps/server/.data`.

## Komendy

| Komenda                                                      | Co robi                                           |
| ------------------------------------------------------------ | ------------------------------------------------- |
| `pnpm dev`                                                   | serwer i UI w trybie watch                        |
| `pnpm build`                                                 | buduje UI i bundluje serwer do `apps/server/dist` |
| `pnpm start`                                                 | uruchamia zbudowany panel                         |
| `pnpm lint` / `pnpm fix`                                     | Biome: sprawdzenie i automatyczne poprawki        |
| `pnpm typecheck`                                             | sprawdzanie typów                                 |
| `pnpm test`                                                  | testy                                             |
| `pnpm check`                                                 | lint, typy i testy                                |
| `pnpm --filter @aiodeploy/server db:generate --name <nazwa>` | migracja po zmianie `src/db/schema.ts`            |

## Dokumentacja

```sh
pnpm --filter @aiodeploy/docs dev
```

Strony leżą w `apps/docs/src/content/docs` jako pliki Markdown. Po wypchnięciu zmian na `main` GitHub Actions publikuje je na GitHub Pages.

## Wydania

Tag `v*` uruchamia workflow release, który buduje paczki amd64 i arm64 i publikuje je na GitHubie razem z `install.sh` i `SHA256SUMS`.

```sh
git tag v0.2.0
git push origin v0.2.0
```
