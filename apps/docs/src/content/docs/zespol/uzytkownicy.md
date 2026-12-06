---
title: Użytkownicy i uprawnienia
description: Zaproszenia linkiem, role i dostęp do wybranych apek.
sidebar:
  order: 1
---

## Role

| Rola       | Co może                                                                    |
| ---------- | -------------------------------------------------------------------------- |
| **Owner**  | wszystko; jedyny, który zaprasza i awansuje adminów. Jest jeden na serwer. |
| **Admin**  | wszystko poza zarządzaniem adminami i ownerem                              |
| **Member** | tylko apki, które mu udostępniono, w zakresie nadanych uprawnień           |

Bazy danych, domeny, użytkownicy, dziennik zdarzeń i tworzenie nowych apek są dostępne tylko dla ownera i adminów.

## Zaproszenia

1. Na stronie **Users** kliknij **Invite user**.
2. Wybierz rolę, czas ważności linku (1 godzina, 2 dni albo 7 dni) i, dla membera, apki, do których ma mieć dostęp.
3. Skopiuj link i wyślij go zapraszanej osobie.

Link działa raz. Po otwarciu zapraszana osoba wybiera nazwę użytkownika i hasło i od razu jest zalogowana. Nieużyte zaproszenia widać na liście, można je skopiować ponownie albo unieważnić.

## Uprawnienia per apka

Dla każdego membera ustawiasz, co może robić w każdej apce:

| Uprawnienie  | Co daje                                                     |
| ------------ | ----------------------------------------------------------- |
| **View**     | widzi apkę, jej status, logi i historię deployów            |
| **Console**  | wysyła komendy do procesu przez stdin                       |
| **Files**    | przegląda i edytuje pliki                                   |
| **Deploy**   | uruchamia, zatrzymuje, restartuje, wdraża i cofa wersje     |
| **Settings** | zmienia konfigurację, zmienne środowiskowe, domeny i źródło |

Każde uprawnienie obejmuje też **View**. Apki bez żadnego uprawnienia są dla membera niewidoczne.

Uprawnienia zmieniasz na stronie **Users** po wybraniu membera, zaznaczając pola w tabeli apek. **Copy from…** kopiuje ustawienia innego membera. Zmiany działają od razu, bez ponownego logowania.

## Zmiana roli i usuwanie

Rolę zmienia się z listy użytkowników. Usunięcie użytkownika od razu kończy wszystkie jego sesje. Zaproszenia, które wysłał, a których nikt nie użył, przestają działać.
