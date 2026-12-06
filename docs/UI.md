# aiodeploy — UI: mapa ekranów i prompt do Claude Design

## 1. Mapa ekranów

```
Logowanie / 2FA / Akceptacja zaproszenia / Pierwsze uruchomienie
│
└── Panel (sidebar + topbar)
    ├── Dashboard
    ├── Apki
    │   ├── Lista apek
    │   ├── Nowa apka (kreator 4 kroki)
    │   └── Apka
    │       ├── Przegląd
    │       ├── Konsola
    │       ├── Pliki
    │       ├── Deploye
    │       ├── Zmienne środowiskowe
    │       ├── Domeny
    │       └── Ustawienia
    ├── Bazy danych
    │   ├── Lista baz
    │   ├── Nowa baza
    │   └── Baza (Przegląd / Konsola SQL / Backupy / Ustawienia)
    ├── Domeny (wszystkie domeny i certyfikaty)
    ├── Użytkownicy (lista, zaproszenia, uprawnienia)
    ├── Serwer (zasoby, porty, firewall, logi audytu, aktualizacje)
    └── Konto (profil, hasło, 2FA, sesje)
```

## 2. Co jest na każdym ekranie

| Ekran                 | Zawartość                                                                                                                                                                                                               |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pierwsze uruchomienie | jeśli instalator nie ustawił admina: domena panelu, login, hasło, test DNS                                                                                                                                              |
| Logowanie             | login + hasło, potem kod TOTP                                                                                                                                                                                           |
| Zaproszenie           | „X zaprasza Cię do aiodeploy”, ustaw login i hasło                                                                                                                                                                      |
| Dashboard             | zasoby serwera (CPU, RAM, dysk, sieć), liczba apek działających/zatrzymanych/z błędem, ostatnie deploye, ostatnie zdarzenia (crash, certyfikat wystawiony), szybkie akcje                                               |
| Lista apek            | karty albo tabela: nazwa, typ (statyczna, Node, Python, bot Discord, obraz Docker), tryb (Docker/natywnie), status, domena, CPU/RAM, ostatni deploy; filtr, wyszukiwarka                                                |
| Kreator nowej apki    | 1) szablon, 2) źródło (Git / ZIP / obraz Docker), 3) konfiguracja (nazwa, tryb Docker/natywnie, wersja runtime, komenda startu, port wewnętrzny, limity RAM/CPU, env), 4) podsumowanie + log pierwszego deployu na żywo |
| Apka → Przegląd       | status i przyciski start/stop/restart/redeploy, przydzielony port, domeny, wykresy CPU/RAM, ostatni deploy, podłączone bazy                                                                                             |
| Apka → Konsola        | terminal z logami na żywo, pole do wpisania komendy (stdin), pauza/wyczyść/pobierz logi, filtr                                                                                                                          |
| Apka → Pliki          | drzewo + lista plików, breadcrumbs, upload drag & drop, edytor kodu w zakładkach, zip/unzip, zmiana nazwy, usuwanie                                                                                                     |
| Apka → Deploye        | historia (commit, autor, czas, status, czas trwania), log builda, rollback                                                                                                                                              |
| Apka → Env            | tabela klucz/wartość, ukrywanie wartości, import z `.env`, zmienne wstrzyknięte przez bazy oznaczone                                                                                                                    |
| Apka → Domeny         | lista domen, status DNS i certyfikatu SSL, instrukcja jaki rekord A ustawić                                                                                                                                             |
| Apka → Ustawienia     | nazwa, źródło, gałąź, auto-deploy (webhook), limity, auto-restart, strefa niebezpieczna (usuń)                                                                                                                          |
| Lista baz             | silnik (PostgreSQL, MySQL, Redis, MongoDB), wersja, status, rozmiar, podłączone apki                                                                                                                                    |
| Baza                  | connection string do skopiowania, reset hasła, „podłącz do apki”, konsola SQL z wynikami w tabeli, backupy (lista, utwórz, przywróć, pobierz)                                                                           |
| Domeny                | wszystkie domeny na serwerze, do czego wskazują, ważność certyfikatów                                                                                                                                                   |
| Użytkownicy           | lista, rola, ostatnie logowanie, 2FA tak/nie; zaproś (link jednorazowy); macierz uprawnień per apka: podgląd, konsola, pliki, deploy, ustawienia                                                                        |
| Serwer                | zasoby, zajęte porty (który port → która apka), reguły firewalla, log audytu (kto, co, kiedy), wersja panelu i aktualizacja                                                                                             |
| Konto                 | profil, zmiana hasła, włączenie 2FA (kod QR), aktywne sesje                                                                                                                                                             |

## 3. Stany do zaprojektowania

- Status apki: działa, zatrzymana, deploy w toku, crash/błąd, restartuje się
- Status domeny: DNS nie wskazuje na serwer, wystawianie certyfikatu, aktywna, błąd
- Puste stany: brak apek, brak baz, brak domen
- Ładowanie, błędy, potwierdzenie usuwania (wpisz nazwę, żeby potwierdzić)
- Uprawnienia: użytkownik bez dostępu do zakładki widzi ją wyszarzoną lub ukrytą

---

## 4. Prompt do Claude Design

Skopiuj wszystko poniżej linii.

---

Zaprojektuj interfejs webowego panelu **aiodeploy**: lekkiego, samodzielnie hostowanego panelu do stawiania aplikacji na własnym VPS.

**Czym jest produkt:** użytkownik na czystym serwerze Ubuntu wpisuje jedną komendę, a potem w przeglądarce dodaje strony WWW, boty Discord, API i bazy danych. Panel sam przydziela porty, podpina domeny z automatycznym SSL (Let's Encrypt), pokazuje logi na żywo, daje konsolę, menedżer plików i zarządzanie bazami. Aplikacje mogą działać w Dockerze albo natywnie na serwerze. Korzysta z niego właściciel serwera i kilka zaproszonych osób (znajomi, mały zespół). To połączenie wygody Vercela/Coolify z poczuciem kontroli jak w Pterodactylu.

**Odbiorcy:** programiści i hobbyści, którzy hostują własne projekty. Znają terminal, ale chcą, żeby codzienne rzeczy dało się zrobić w kilka kliknięć.

**Kierunek wizualny:**

- Narzędzie dla developerów: spokojne, precyzyjne, gęste informacyjnie, ale czytelne. Nie korporacyjny dashboard i nie strona marketingowa.
- Domyślnie ciemny motyw, do tego pełny jasny motyw.
- Neutralna, chłodna paleta z jednym wyrazistym kolorem akcentu; kolory statusów (działa, zatrzymana, deploy w toku, błąd) czytelne i spójne w całym panelu.
- Czcionka bezszeryfowa do interfejsu i monospace do logów, portów, komend, ścieżek i connection stringów.
- Subtelne obramowania zamiast ciężkich cieni, umiarkowane zaokrąglenia, małe ikony liniowe.
- Język interfejsu: angielski.

**Układ:** lewy sidebar z nawigacją (Dashboard, Apps, Databases, Domains, Users, Server) i przełącznikiem konta na dole; topbar z breadcrumbs, globalną wyszukiwarką / paletą komend (Cmd+K) i statusem serwera. Na telefonie sidebar chowa się w menu, a najważniejsze akcje (start/stop/restart, logi) muszą być wygodne kciukiem.

**Ekrany do zaprojektowania (w tej kolejności ważności):**

1. **Dashboard** – zasoby serwera (CPU, RAM, dysk, sieć z małymi wykresami), liczniki apek: running / stopped / failed, ostatnie deploye, oś zdarzeń (crash, certyfikat wystawiony, użytkownik dołączył), szybkie akcje.
2. **Lista aplikacji** – widok kart i tabeli; każda apka: nazwa, typ (Static site, Node.js, Python, Discord bot, Docker image) z ikoną, tryb (Docker / Native), status, domena, zużycie CPU/RAM, czas ostatniego deployu. Filtry i wyszukiwarka. Pusty stan zachęcający do dodania pierwszej apki.
3. **Szczegóły aplikacji** z zakładkami:
   - **Overview** – duży status, przyciski Start / Stop / Restart / Redeploy, przydzielony port wewnętrzny (np. 127.0.0.1:20431), domeny z kłódką SSL, wykresy CPU/RAM, ostatni deploy, podłączone bazy.
   - **Console** – terminal z logami na żywo (kolorowane poziomy logów), pole do wysyłania komend na stdin, pauza, wyczyść, pobierz, filtr. Ma przypominać konsolę serwera gry: ciemna, czytelna, pełna szerokość.
   - **Files** – menedżer plików: drzewo katalogów, lista plików z rozmiarem i datą, breadcrumbs, upload drag & drop z paskiem postępu, edytor kodu w zakładkach z podświetlaniem składni, akcje: nowy plik/folder, zmień nazwę, usuń, pobierz, rozpakuj ZIP.
   - **Deployments** – historia: commit (hash + wiadomość), autor, czas, czas trwania, status; rozwijany log builda; przycisk Rollback.
   - **Environment** – tabela zmiennych klucz/wartość z ukrywaniem wartości, edycja inline, import z pliku .env, oznaczenie zmiennych dodanych automatycznie przez podłączoną bazę.
   - **Domains** – lista domen ze statusem DNS i certyfikatu (DNS not pointing / Issuing certificate / Active / Error) i jasną instrukcją, jaki rekord A ustawić u rejestratora.
   - **Settings** – źródło (repo, gałąź), auto-deploy z GitHuba, limity RAM/CPU, auto-restart, strefa niebezpieczna z usuwaniem potwierdzanym wpisaniem nazwy.
4. **Kreator nowej aplikacji** (4 kroki z paskiem postępu): wybór szablonu (karty: Static site, Node.js app, Python app, Discord bot, Docker image) → źródło (Git repo / upload ZIP / obraz Docker) → konfiguracja (nazwa, przełącznik Docker / Native z krótkim wyjaśnieniem różnic, wersja runtime, komenda startowa, port wewnętrzny, limity, zmienne) → podsumowanie i log pierwszego deployu na żywo, z sukcesem kończącym się linkiem do apki.
5. **Bazy danych** – lista (PostgreSQL, MySQL, Redis, MongoDB z logo/ikoną, wersja, status, rozmiar, podłączone apki) oraz szczegóły bazy: connection string do skopiowania jednym kliknięciem (z ukrytym hasłem), Reset password, „Connect to app”, konsola SQL z edytorem zapytań i wynikami w tabeli, zakładka backupów (lista, utwórz, przywróć, pobierz).
6. **Users** – lista użytkowników (rola Owner / Admin / Member, ostatnie logowanie, 2FA włączone lub nie), modal zaproszenia generujący jednorazowy link, macierz uprawnień per aplikacja z kolumnami: View, Console, Files, Deploy, Settings.
7. **Server** – zasoby, tabela zajętych portów (port → apka), reguły firewalla, log audytu (kto, co, kiedy), wersja panelu z przyciskiem aktualizacji.
8. **Logowanie** z krokiem 2FA, **akceptacja zaproszenia** oraz **ustawienia konta** (hasło, włączanie 2FA z kodem QR, aktywne sesje).

**Stany, które mają być widoczne:** apka działająca, zatrzymana, w trakcie deployu (animowany wskaźnik), po crashu (czerwony stan z ostatnimi liniami logów i przyciskiem Restart); domena w trakcie wystawiania certyfikatu; puste stany; ładowanie (skeletony); toasty sukcesu i błędu; modal potwierdzenia usuwania.

**Przykładowe dane do makiet:** apki „portfolio” (Static site, portfolio.example.dev), „music-bot” (Discord bot, Node.js, Docker), „shop-api” (Node.js, Native, api.example.dev), „scraper” (Python, crashed), baza „shop-db” (PostgreSQL 17) podłączona do shop-api, cache „redis-main”; serwer 2 vCPU / 2 GB RAM / 40 GB dysku; trzech użytkowników.

**Najważniejsze:** codzienne akcje (sprawdzić, czy apka działa, zobaczyć logi, zrestartować, poprawić plik) mają być osiągalne w jednym–dwóch kliknięciach. Interfejs ma wyglądać na dopracowane, nowoczesne narzędzie, z którego chce się korzystać na co dzień.
