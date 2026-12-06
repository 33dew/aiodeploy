---
title: Logowanie dwuskładnikowe
description: Kody z aplikacji uwierzytelniającej i kody zapasowe.
sidebar:
  order: 2
---

Logowanie dwuskładnikowe (2FA) wymaga przy logowaniu, oprócz hasła, 6-cyfrowego kodu z aplikacji takiej jak Google Authenticator, 1Password, Bitwarden czy Aegis.

## Włączanie

1. Na stronie **Account** kliknij **Set up two-factor authentication**.
2. Zeskanuj kod QR aplikacją albo wpisz klucz ręcznie.
3. Wpisz kod z aplikacji, żeby potwierdzić.
4. Zapisz **10 kodów zapasowych**. Każdy działa raz i zastępuje kod z aplikacji, gdy nie masz telefonu.

Nowe kody zapasowe wygenerujesz w każdej chwili. Stare przestają wtedy działać. Do wyłączenia 2FA i generowania kodów potrzebne jest hasło.

## Logowanie

Po wpisaniu hasła panel poprosi o kod. Ten sam kod nie zadziała drugi raz, a po 5 błędnych próbach trzeba zacząć logowanie od nowa.

## Utrata dostępu

- Owner albo admin może wyłączyć 2FA innemu użytkownikowi na stronie **Users**.
- Gdy dostęp straci sam owner, na serwerze:

```sh
aio reset-2fa <nazwa-użytkownika>
```
