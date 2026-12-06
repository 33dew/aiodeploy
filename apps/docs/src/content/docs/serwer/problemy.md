---
title: Rozwiązywanie problemów
description: Najczęstsze kłopoty i jak je naprawić.
sidebar:
  order: 5
---

Zacznij od:

```sh
sudo aio status
sudo aio logs -n 200
```

## Panel się nie otwiera

- Sprawdź, czy usługa działa: `sudo systemctl status aiodeploy`.
- Sprawdź proxy: `sudo aio logs --caddy`.
- Upewnij się, że firewall u dostawcy VPS (osobny od `ufw`) przepuszcza porty 80 i 443.

## Nie pamiętam hasła

```sh
sudo aio reset-password <nazwa-użytkownika> --generate
```

Telefon z kodami 2FA zaginął? Użyj kodu zapasowego albo `sudo aio reset-2fa <nazwa-użytkownika>`.

## Certyfikat się nie pobiera

- Status DNS w zakładce **Domains** musi być **ok**. Zmiany DNS potrafią się rozchodzić nawet godzinę.
- Port 80 musi być otwarty, bo Let's Encrypt sprawdza domenę przez HTTP.
- Domena za proxy Cloudflare: zobacz [uwagę o Cloudflare](../../apki/domeny/#statusy).
- Let's Encrypt ma limity prób. Po wielu nieudanych próbach odczekaj godzinę.

## Deploy się nie udaje

Pełny log budowania jest w zakładce **Deployments**. Najczęstsze przyczyny:

- **Could not find how to start this app**: dodaj skrypt `start` w `package.json` albo ustaw komendę startową.
- **Could not detect the project type**: w katalogu apki nie ma `package.json`, `requirements.txt`, `pyproject.toml`, `index.html` ani `Dockerfile`. Sprawdź ustawiony podkatalog.
- Brak pamięci przy budowaniu: na serwerze z 1 GB RAM duże projekty Node mogą potrzebować pliku wymiany (swap).

## Apka ciągle się restartuje

Status **Crashed** albo rosnący licznik restartów oznacza, że proces kończy się błędem. Przyczynę znajdziesz w [konsoli](../../apki/konsola-i-pliki/). Często to:

- apka słucha na innym porcie niż ustawiony; użyj zmiennej `PORT`,
- apka słucha na `localhost` zamiast `0.0.0.0` wewnątrz kontenera,
- brakuje zmiennej środowiskowej,
- apka przekracza limit pamięci.

## Docker niedostępny

`aio status` pokazuje, czy panel widzi Dockera. Jeśli nie: `sudo systemctl restart docker`. Po restarcie panel sam uzgodni stan apek.
