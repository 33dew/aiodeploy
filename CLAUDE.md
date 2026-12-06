# aiodeploy

Lekki, samodzielnie hostowany panel do stawiania apek (strony WWW, boty Discord, API, bazy danych) na własnym VPS. Instalacja jedną komendą, panel w przeglądarce, apki w Dockerze albo natywnie (systemd), automatyczne porty, domeny i SSL przez Caddy.

## Architektura

Szczegóły: `PLAN.md` (stack, moduły, etapy, bezpieczeństwo) i `docs/UI.md` (mapa ekranów). Przed pracą przeczytaj oba. Design UI: `docs/design/` (eksport z Claude Design, źródło prawdy dla wyglądu).

- `apps/server`: API w Hono na Node 24, SQLite + Drizzle (migracje w `apps/server/drizzle`), w produkcji serwuje też zbudowane UI.
- `apps/web`: React 19, Vite, TanStack Router i Query, Tailwind 4. Tokeny i klasy komponentów z designu w `apps/web/src/styles.css`.
- `packages/shared`: schematy Zod i typy wspólne dla API i UI. Walidacja wejścia zawsze przez te schematy.
- Baza panelu jest źródłem prawdy; stan Dockera, systemd i Caddy jest z nią uzgadniany.
- Komendy systemowe tylko przez `execFile` z tablicą argumentów, nigdy przez sklejanie stringów do shella.

## Zasady

- Bez komentarzy w kodzie. Wyjątek: adnotacje dla narzędzi (`@ts-expect-error`, `@param`, `@returns`, `@template`, dyrektywy lintera, `biome-ignore` z uzasadnieniem).
- Po każdym skończonym zadaniu: `pnpm lint`, `pnpm typecheck` i `pnpm test` muszą przejść (skrót: `pnpm check`), potem code review zmian.
- TypeScript strict, Biome bez błędów i ostrzeżeń.
- Nowy endpoint = test w `apps/server/test` (Vitest, `app.request`, baza `:memory:`).
- Zmiana schematu bazy = migracja przez `pnpm --filter @aiodeploy/server db:generate --name <nazwa>`, nigdy ręczna edycja wygenerowanych plików.
- UI zgodne z designem: kolory tylko z tokenów, ciemny i jasny motyw, działa na telefonie.
- Wątki nie commitują i nie pushują; commity robi użytkownik po weryfikacji.
- Commity: tylko dane użytkownika z git config, bez `Co-Authored-By` i bez żadnych podpisów AI. Format: `feat/<zakres>: <krótki opis>`.

## Komendy

`pnpm dev`, `pnpm build`, `pnpm start`, `pnpm lint`, `pnpm fix`, `pnpm typecheck`, `pnpm test`, `pnpm check`, `pnpm --filter @aiodeploy/server db:generate --name <nazwa>`.
