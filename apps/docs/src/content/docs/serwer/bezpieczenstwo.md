---
title: Bezpieczeństwo
description: Jak panel chroni serwer i co warto zrobić samemu.
sidebar:
  order: 4
---

Panel ma dostęp do Dockera i plików, więc w praktyce jest rootem na serwerze. Dlatego jest zbudowany ostrożnie.

## Co robi panel

- **HTTPS.** Gdy panel ma domenę, działa wyłącznie po HTTPS, a ciasteczka sesji mają flagi `Secure`, `HttpOnly` i `SameSite`.
- **Hasła** są hashowane algorytmem argon2id. Logowanie ma limit prób na adres IP i na konto.
- **2FA** z kodami TOTP i kodami zapasowymi, [szczegóły](../../zespol/2fa/).
- **Sekrety** (zmienne środowiskowe, tokeny Git, hasła baz) są szyfrowane kluczem z `/var/lib/aiodeploy/secret.key`.
- **Walidacja** każdego wejścia. Komendy systemowe są wywoływane z tablicą argumentów, nigdy przez shell.
- **Izolacja apek.** Kontenery bez `--privileged`, bez dostępu do `docker.sock` i z limitami zasobów. Apki i bazy słuchają tylko na `127.0.0.1`.
- **Firewall.** Instalator otwiera tylko porty 22, 80 i 443.
- **Ochrona CSRF**, nagłówki bezpieczeństwa i **dziennik zdarzeń**: kto, co i kiedy zrobił, widoczny na stronie **Server**.

## Co warto zrobić samemu

- Ustaw [domenę panelu](../../apki/domeny/#domena-panelu), żeby hasło nie szło otwartym tekstem.
- Włącz 2FA na koncie ownera.
- Logując się przez SSH, używaj kluczy zamiast haseł.
- Dawaj ludziom rolę **member** z dostępem do konkretnych apek zamiast admina.
- Rób kopie `sudo aio backup --apps` i trzymaj je poza serwerem.

## Zgłaszanie podatności

Znalazłeś lukę? Nie zakładaj publicznego issue, tylko zgłoś ją przez [GitHub Security Advisories](https://github.com/33dew/aiodeploy/security/advisories/new).
