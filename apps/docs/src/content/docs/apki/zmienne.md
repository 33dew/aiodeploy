---
title: Zmienne środowiskowe
description: Sekrety i konfiguracja apki bez trzymania ich w kodzie.
sidebar:
  order: 3
---

W zakładce **Environment** dodajesz pary klucz i wartość, np. `DISCORD_TOKEN` albo `API_KEY`. Apka widzi je jako zwykłe zmienne środowiskowe.

- Wartości są szyfrowane na dysku kluczem z `/var/lib/aiodeploy/secret.key`.
- Klucz może zawierać litery, cyfry i podkreślenia i nie może zaczynać się od cyfry.
- Po zapisaniu (**Save & redeploy**) działająca apka startuje ponownie z nowymi wartościami, bez budowania obrazu.
- Przycisk **Import .env** pozwala wkleić całą zawartość pliku `.env` naraz.

## Zmienne ustawiane przez panel

| Zmienna               | Skąd                                                                  |
| --------------------- | --------------------------------------------------------------------- |
| `PORT`                | [port wewnętrzny](../konfiguracja/#port) apki, nie da się go nadpisać |
| `DATABASE_URL` i inne | [podłączone bazy danych](../../bazy/tworzenie/#podłączanie-do-apki)   |
