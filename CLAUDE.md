# Czy kosmos dotrzymał słowa? – specyfikacja projektu

> Plik dla Claude Code. Umieść go w głównym folderze repozytorium jako `CLAUDE.md`.
> Claude Code wczytuje go automatycznie przy każdej sesji.

## 1. O projekcie

Statyczna strona po polsku, która **sprawdza trafność prognoz pogody kosmicznej**.
Codziennie zapisujemy prognozy aktywności geomagnetycznej (indeks Kp) wydawane przez NOAA SWPC
i porównujemy je z tym, co faktycznie zmierzono (oficjalny indeks Kp z GFZ Potsdam).
Wyniki pokazujemy w formie pięknych, zrozumiałych i uczciwych wizualizacji.

Pytanie przewodnie strony: **„Zorza miała być. Czy była?”**

Projekt jest najpierw ćwiczeniem i ciekawostką dla autora. Jeśli wyjdzie dobrze, zostanie udostępniony publicznie.

## 2. Kim jest autor (ważne dla Claude Code)

- Autor jest **początkujący**: nigdy wcześniej nie publikował strony internetowej.
- Pracuj **etapami** (sekcja 9). Po każdym etapie krótko wyjaśnij, co zostało zrobione i jak to sprawdzić, potem poczekaj na akceptację.
- Tłumacz decyzje prostym językiem. Unikaj zbędnych narzędzi i zależności.
- Komunikacja, komentarze w kodzie dla użytkownika i cała treść strony: **po polsku**. Nazwy plików, zmiennych i funkcji: po angielsku.

## 3. Twarde zasady (nie łamać)

1. **Strona w pełni statyczna.** Żadnego backendu, bazy danych, kont, logowania ani formularzy.
2. **Zero danych o użytkownikach.** Bez cookies, bez Google Analytics, bez pikseli śledzących, bez localStorage z danymi osobowymi.
3. **Żadnych zewnętrznych zasobów ładowanych w przeglądarce.** Czcionki, biblioteki JS i tekstury trzymamy w repozytorium (`site/vendor/`, `site/fonts/`). Nie używamy Google Fonts z CDN ani CDN-ów bibliotek, bo przekazują adres IP odwiedzającego osobom trzecim (RODO).
4. **Przeglądarka nie pobiera danych bezpośrednio z NOAA/GFZ.** Dane pobiera skrypt w GitHub Actions i zapisuje je jako pliki JSON w repozytorium. Strona czyta tylko własne pliki.
5. **Uczciwość danych:**
   - każda liczba ma źródło i datę („dane z dnia…, źródło: …”),
   - wyraźne rozróżnienie: *dane zmierzone* / *prognoza* / *nasze przybliżenie lub interpretacja*,
   - niepewność zawsze widoczna (nie chowamy jej w przypisach),
   - skale wykresów uczciwe, bez sztucznego podbijania efektu,
   - jeśli danych brakuje lub są nieaktualne, strona mówi to wprost, zamiast pokazywać stare dane jako bieżące.
6. **Licencje:** w stopce i na stronie „Metodologia” podajemy źródła zgodnie z sekcją 4. Nie używamy liczby plam słonecznych (SN) z plików GFZ (licencja CC BY-NC).

## 4. Źródła danych

### 4.1 Prognozy (NOAA SWPC) – domena publiczna

- **Archiwum historyczne (NCEI):**
  https://www.ncei.noaa.gov/products/space-weather/space-weather-prediction-center/products-and-data
  - „3-day Forecast”: wydawana co 12 h (00:30 i 12:30 UT), archiwum od 03/2022.
    Pliki: `yyyymmdd0030three_day_forecast.txt`, `yyyymmdd1230three_day_forecast.txt`.
  - „3-day Geomagnetic Forecast”: dzienna, archiwum od 11/2022. Pliki: `YYYYMMDDgeomag_forecast.txt`.
- **Bieżące produkty SWPC:** `https://services.swpc.noaa.gov/text/` (m.in. trzydniowa prognoza) oraz `https://services.swpc.noaa.gov/json/`.
- Dodatkowe archiwum SWPC: `ftp.swpc.noaa.gov/pub/warehouse` (FTP).

Format prognozy to tekst. Zawiera tabelę „NOAA Kp index breakdown” z wartościami Kp w 3-godzinnych przedziałach na 3 dni.
Wartości mogą mieć dopiski, np. `5.00 (G1)`. **Zanim napiszesz parser, pobierz kilka prawdziwych plików z różnych lat i obejrzyj ich format.** Format mógł się zmieniać w czasie.

Przypis na stronie: „Prognozy: NOAA Space Weather Prediction Center (domena publiczna)”.

### 4.2 Pomiary (GFZ Potsdam) – CC BY 4.0

- Strona danych: https://kp.gfz.de/en/ (pobieranie przez HTTPS, FTP i API).
- Dane definitywne (z DOI): https://datapub.gfz-potsdam.de/download/10.5880.Kp.0001/
- Najnowsze wartości (nowcast): https://www-app3.gfz-potsdam.de/kp_index/Kp_ap_Ap_SN_F107_nowcast.txt
- Indeks Kp jest 3-godzinny, czyli tak samo jak w prognozie NOAA.
- Dane definitywne pojawiają się z opóźnieniem. Do weryfikacji używamy definitywnych, gdy są dostępne, a w przeciwnym razie nowcast, **wyraźnie oznaczając to na stronie**.

Wymagany przypis (CC BY 4.0):
„Indeks Kp: GFZ Helmholtz Centre for Geosciences, Matzka, J., Bronkalla, O., Tornow, K., Elger, K. and Stolle, C., 2021. Geomagnetic Kp index. V. 1.0. GFZ Data Services, https://doi.org/10.5880/Kp.0001, licencja CC BY 4.0”.

### 4.3 Uwaga o sieci

Jeśli jakiś serwer blokuje pobieranie albo wymaga FTP, nie obchodź tego na siłę. Opisz problem i zaproponuj alternatywę (np. inne oficjalne źródło tych samych danych albo ręczne pobranie przez autora).

## 5. Co liczymy (weryfikacja prognoz)

Dla każdej prognozy zapisujemy: moment wydania, przedział 3-godzinny, którego dotyczy, i **wyprzedzenie** (dzień 1, 2 lub 3).
Porównujemy z Kp zmierzonym w tym samym przedziale.

Konwersja Kp z GFZ: wartości typu `5-`, `5o`, `5+` (lub ich zapis liczbowy 4.667 / 5.000 / 5.333) sprowadzamy do jednej skali liczbowej, tej samej co w prognozie NOAA. Udokumentuj wybór w Metodologii.

Metryki (osobno dla dnia 1, 2 i 3):

| Metryka | Opis prostym językiem |
|---|---|
| Średni błąd bezwzględny (MAE) | O ile średnio prognoza się myli |
| Obciążenie (bias) = średnia(prognoza − pomiar) | Czy prognozy systematycznie przesadzają (+) czy nie doszacowują (−) |
| % trafień ±1 Kp | Jak często prognoza była „prawie dokładna” |
| Tablica zdarzeń dla burz (Kp ≥ 5) | trafione / fałszywe alarmy / przegapione / spokój zgodny z prognozą |
| Prawdopodobieństwo wykrycia (POD) | Ile prawdziwych burz prognoza przewidziała |
| Wskaźnik fałszywych alarmów (FAR) | Jaka część zapowiedzianych burz nie nastąpiła |

**Kąt polski (zorza):** dodatkowa tablica zdarzeń dla progu Kp ≥ 6, opisanego jako „próg, od którego zorza bywa widoczna w Polsce”.
Zawsze oznaczaj go jako **przybliżenie**: Kp to wskaźnik globalny i nie mówi, czy nad konkretnym miastem było widać zorzę (zachmurzenie, zanieczyszczenie światłem itd.).

Każda metryka ma na stronie jednozdaniowe wyjaśnienie dla laika.

### 5.1 Ustalenia z Etapu 1 (zaakceptowane przez autora)

- **Progi w skali co 1/3:** „Kp ≥ 5” liczymy jako **Kp ≥ 4.67** (`5-`), a „Kp ≥ 6” jako **Kp ≥ 5.67** (`6-`).
  NOAA oznacza 4.67 jako G1, więc próg 5.00 pominąłby ok. 30% burzowych przedziałów.
- **Które wydanie:** weryfikujemy prognozę z **00:30 UT** i tylko przedziały, które zaczynają się **po** wydaniu
  (w tabeli NOAA przedziały z przeszłości są wypełnione obserwacjami, a nie prognozą). Wydanie 12:30 i dodatkowe
  wydania (np. `…2011three_day_forecast.txt`) pomijamy.
- **Format:** w 2022 r. NOAA podawała Kp w liczbach całkowitych, później co 1/3 (np. `3.67`). Parser czyta oba.
- **Archiwum NCEI** (`www.ngdc.noaa.gov/stp/space-weather/swpc-products/daily_reports/3day_forecast/RRRR/MM/`)
  ma `Crawl-delay: 60` w robots.txt – pobieramy jeden plik na minutę. Luki: 2022-09/10, 2023-09 – 2024-02, 2024-05-15…31.
- **Pomiar:** `https://www-app3.gfz-potsdam.de/kp_index/Kp_ap_since_1932.txt` (bez SN), znacznik D=1 definitywny / D=0 wstępny.
- **Zakres na start:** wersja próbna na ostatnich 90 dniach; resztę archiwum autor dobierze, jeśli projekt mu się spodoba.

## 6. Struktura repozytorium

```
/
├─ CLAUDE.md                 ← ten plik
├─ README.md                 ← krótki opis dla ludzi
├─ scripts/                  ← Python 3, tylko biblioteka standardowa + ewentualnie requests
│  ├─ fetch_forecasts.py     ← pobiera prognozy NOAA (archiwum + bieżące)
│  ├─ fetch_kp.py            ← pobiera Kp z GFZ
│  ├─ parse_forecast.py      ← tekst prognozy → rekordy
│  ├─ verify.py              ← łączy prognozy z pomiarami, liczy metryki
│  └─ build_site_data.py     ← zapisuje małe pliki JSON dla strony
├─ data/
│  ├─ raw/                   ← pobrane surowe pliki (cache)
│  └─ processed/             ← wyniki pośrednie (CSV/JSON)
├─ site/                     ← to publikujemy na GitHub Pages
│  ├─ index.html
│  ├─ methodology.html       ← „Metodologia i źródła”
│  ├─ privacy.html           ← krótka nota o prywatności
│  ├─ css/
│  ├─ js/
│  ├─ data/                  ← małe JSON-y generowane przez build_site_data.py
│  ├─ fonts/                 ← czcionki trzymane lokalnie
│  └─ vendor/                ← biblioteki JS trzymane lokalnie (np. d3)
├─ tests/                    ← testy parsera i obliczeń
└─ .github/workflows/
   └─ update.yml             ← codzienne pobranie danych i przebudowa JSON-ów
```

Pliki JSON dla strony mają być **małe**: przeliczone podsumowania zamiast surowych danych.

## 7. Technologia

- **Bez kroku budowania** (bez Reacta, Vite itp.): zwykłe HTML + CSS + JavaScript (moduły ES). Łatwiej to zrozumieć i utrzymać.
- Wykresy: **D3.js** (licencja ISC), plik w `site/vendor/`.
- Glob 3D (etap późniejszy, opcjonalny): **globe.gl** lub **three.js** (licencja MIT), także lokalnie. Tekstura Ziemi z NASA Blue Marble (domena publiczna).
- Czcionki: Space Grotesk (nagłówki) i Inter (tekst), obie na licencji SIL OFL, pliki woff2 w `site/fonts/`.
- Hosting: **GitHub Pages**. Automatyzacja: **GitHub Actions**.
- Skrypty danych: Python 3.

## 8. Wygląd i strona

Wzorzec wizualny: prototyp „Czy kosmos dotrzymał słowa?” (ciemne tło `#070B14`, akcenty zorzy: zieleń `#4BE3A0` i fiolet `#C77DFF`, pomarańcz `#FF9F5A` dla chybionych prognoz, karty `#0E1526`).

Sekcje strony głównej:

1. **Teraz**: aktualny Kp (z datą pomiaru) i owal zorzy, którego wielkość zależy od Kp. Na start wystarczy stylizowany glob w SVG.
2. **Prognoza kontra rzeczywistość** (ostatnie 30 dni): prognoza jako rozmyta poświata (szerokość = niepewność), pomiar jako jasna linia rysująca się animacją, chybione dni na pomarańczowo.
3. **Tarcza trafności**: każda prognoza to punkt; oś pionowa = błąd (w górę = prognoza za wysoka). Punkty pojawiają się animacją. Obok liczby: % trafień ±1, % przesadzonych, % niedoszacowanych. Przełącznik dnia 1 / 2 / 3.
4. **Trafność a wyprzedzenie**: jak spada jakość prognozy dla dnia 1, 2 i 3.
5. **Burze i alerty zorzowe**: tablica zdarzeń (trafione, fałszywe alarmy, przegapione) przedstawiona obrazowo, nie jako tabelka.
6. **Paski Słońca 1932–dziś**: jeden pasek na rok, kolor = średnia aktywność geomagnetyczna z danych definitywnych GFZ; po najechaniu pokazuje się rok i wartość.
7. **Stopka**: źródła, licencje, data ostatniej aktualizacji, link do Metodologii i noty o prywatności.

Zasady:

- Każda wizualizacja ma przycisk/przełącznik **„pokaż liczby i źródło”** (tabela lub opis tekstowy). To pomaga też w dostępności.
- Animacje respektują `prefers-reduced-motion`.
- Strona działa na telefonie (układ elastyczny, wykresy skalują się).
- Kontrast tekstu co najmniej 4.5:1. Kolory odróżniamy też jasnością, nie tylko barwą.
- Prawdziwe elementy `<button>`, `<a>`, `<label>`.

## 9. Etapy pracy

Po każdym etapie: krótkie podsumowanie, jak sprawdzić wynik, i czekasz na akceptację autora.

**Etap 0 – przygotowanie**
- Sprawdź, czy są zainstalowane `git` i `python3`. Jeśli nie, poprowadź autora krok po kroku.
- Utwórz strukturę folderów, `README.md` i `.gitignore` (m.in. duże pliki w `data/raw/`).
- Wyjaśnij autorowi, jak założyć konto GitHub i repozytorium (może to zrobić później).

**Etap 1 – zwiad po danych**
- Pobierz po kilka plików prognoz NOAA z różnych okresów (2022, 2024, 2026) i próbkę Kp z GFZ.
- Pokaż autorowi, jak wyglądają, i opisz format.
- Kryterium: wiemy dokładnie, co parsujemy, i czy pobieranie działa.

**Etap 2 – parser i dane**
- `parse_forecast.py` + testy na prawdziwych plikach (w tym przypadki z dopiskami typu `(G1)`).
- `fetch_kp.py`: Kp z GFZ zamienione na liczby.
- Kryterium: jeden plik `data/processed/forecast_vs_observed.csv` z kolumnami: issue_time, target_time, lead_day, kp_forecast, kp_observed, kp_source (definitive/nowcast).

**Etap 3 – weryfikacja**
- `verify.py` liczy metryki z sekcji 5.
- Wypisz wyniki w terminalu po polsku, jako krótki raport.
- Kryterium: autor rozumie wyniki i zna pierwsze wnioski (np. „NOAA na dzień 3 częściej przesadza”).
- To jest moment na **pierwszy test zainteresowania**: krótka analiza „Ile alertów zorzowych się sprawdziło?”, którą autor może pokazać w grupach o zorzy.

**Etap 4 – strona, wersja 1**
- `build_site_data.py` generuje JSON-y.
- Strona z sekcjami 2, 3 i 7 (bez globu), czcionki i D3 lokalnie.
- Podgląd lokalny: `python3 -m http.server` w folderze `site/`.
- Kryterium: strona działa lokalnie, na telefonie i bez żadnych zapytań do zewnętrznych serwerów (sprawdź w zakładce Sieć przeglądarki).

**Etap 5 – publikacja i automatyzacja**
- GitHub Pages (publikacja folderu `site/`).
- `update.yml`: raz dziennie pobiera nowe dane, przelicza i commituje JSON-y.
  Uwaga: GitHub wyłącza zaplanowane workflowy po 60 dniach bez aktywności w repozytorium. Codzienny commit danych temu zapobiega, ale dodaj na stronie widoczną datę ostatniej aktualizacji.
- Gdy pobieranie się nie uda, workflow nie nadpisuje starych danych, a strona pokazuje komunikat o nieaktualnych danych.
- Strony `methodology.html` i `privacy.html`.

**Etap 6 – efekt „wow”**
- Sekcje 1, 4, 5 i 6.
- Animacje, dopracowanie wyglądu, opcjonalnie glob 3D.

## 10. Nota o prywatności (szkic treści)

„Ta strona nie używa cookies, nie zbiera danych o odwiedzających i nie korzysta z narzędzi analitycznych ani śledzących.
Wszystkie pliki (czcionki, skrypty, dane) są serwowane z tego samego serwera.
Strona jest hostowana w serwisie GitHub Pages; dostawca hostingu może technicznie rejestrować adresy IP w logach serwera,
zgodnie z własną polityką prywatności.”

## 11. Czego NIE robić

- Nie dodawać formularzy, komentarzy, newslettera ani kont.
- Nie pokazywać map nadajników, stacji bazowych ani „poziomów promieniowania” (ryzyko dezinformacji wokół PEM/5G).
- Nie przedstawiać przybliżeń jako pomiarów.
- Nie przewidywać samemu pogody kosmicznej: pokazujemy tylko porównanie prognoz NOAA z pomiarami.
- Nie kopiować grafik, tekstów ani wyglądu innych serwisów.
