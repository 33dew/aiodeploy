---
title: Czym jest aiodeploy
description: Lekki, samodzielnie hostowany panel do stawiania apek na własnym VPS.
sidebar:
  order: 1
---

aiodeploy to panel w przeglądarce, który zamienia zwykły VPS w prywatną platformę do hostingu. Wrzucasz kod albo podajesz obraz Dockera, a panel buduje apkę, uruchamia ją w kontenerze, przydziela port, podpina domenę i załatwia certyfikat SSL.

Nie płacisz za platformę, nie masz limitów na liczbę apek i wszystko zostaje na Twoim serwerze.

## Dla kogo

- Masz bota Discord, który ma działać 24/7.
- Stawiasz kilka małych stron, API albo projektów pobocznych i nie chcesz płacić za każdy osobno.
- Chcesz wygody Heroku czy Railway, ale na własnym sprzęcie.
- Dzielisz serwer ze znajomymi i każdy ma mieć dostęp tylko do swoich apek.

## Jak to działa

```
            internet
               │ 80 / 443
         ┌─────▼─────┐
         │   Caddy   │  SSL, domeny, reverse proxy
         └─────┬─────┘
     ┌─────────┼──────────────┐
     ▼         ▼              ▼
  panel     apka A         apka B      ← tylko 127.0.0.1
 (Node)   (kontener)     (kontener)
     │
  SQLite  → źródło prawdy, z którym uzgadniany jest Docker i Caddy
```

- **Panel** to jeden proces Node (Hono i SQLite) uruchamiany przez systemd. Ma własną kopię Node w `/opt/aiodeploy`, więc nie koliduje z niczym, co już masz na serwerze.
- **Apki** działają w kontenerach Dockera i słuchają tylko na `127.0.0.1`. Z internetu są dostępne wyłącznie przez Caddy.
- **Caddy** jest reverse proxy i automatycznie pobiera certyfikaty. Panel konfiguruje go przez admin API, dostępne tylko lokalnie.
- **Baza panelu** jest źródłem prawdy. Po restarcie serwera panel porównuje ją ze stanem Dockera i Caddy i przywraca to, czego brakuje.

## Wymagania

|              |                                               |
| ------------ | --------------------------------------------- |
| System       | Ubuntu 22.04, 24.04, 26.04 albo Debian 12, 13 |
| Architektura | amd64 lub arm64                               |
| Pamięć       | 1 GB RAM (sam panel zużywa około 50 MB)       |
| Dostęp       | root albo `sudo`                              |

Instalator sam doinstaluje Dockera i Caddy. Szczegóły w [Instalacji](../instalacja/).
