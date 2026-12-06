---

title: Domeny i SSL
description: Własna domena z darmowym certyfikatem, bez ręcznej konfiguracji.
sidebar:
order: 4
---

## Dodawanie domeny

1. U swojego dostawcy DNS dodaj rekord **A** (i opcjonalnie **AAAA** dla IPv6) wskazujący na IP serwera. IP znajdziesz na stronie **Server** w panelu.
2. W zakładce **Domains** apki wpisz domenę, np. `api.twojadomena.pl`.
3. Panel sprawdzi DNS, a Caddy pobierze certyfikat Let's Encrypt. Zwykle trwa to kilkanaście sekund.

Certyfikaty odnawiają się same. Jedna apka może mieć kilka domen.

## Statusy

| DNS          | Znaczenie                        |
| ------------ | -------------------------------- |
| **ok**       | domena wskazuje na ten serwer    |
| **mismatch** | domena wskazuje na inny adres IP |
| **missing**  | brak rekordu A i AAAA            |

| Certyfikat  | Znaczenie                                                                   |
| ----------- | --------------------------------------------------------------------------- |
| **pending** | Caddy właśnie go pobiera                                                    |
| **active**  | HTTPS działa                                                                |
| **error**   | nie udało się go pobrać, najczęściej przez zły DNS albo zablokowany port 80 |

Panel co jakiś czas ponawia sprawdzenie. Możesz też wymusić je przyciskiem odświeżania.

<br>

:::caution[Cloudflare]
Jeśli domena jest za proxy Cloudflare (pomarańczowa chmurka), panel zobaczy adresy Cloudflare zamiast serwera. Na czas pobierania certyfikatu wyłącz proxy albo ustaw w Cloudflare tryb SSL _Full (strict)_.
:::

## Domena panelu

Sam panel też może mieć domenę z HTTPS. Ustawisz ją na serwerze:

```sh
aio domain panel.twojadomena.pl
```

`aio domain` bez argumentu pokazuje obecną domenę, a `aio domain --remove` ją usuwa. Gdy panel ma domenę, działa wyłącznie po HTTPS.
