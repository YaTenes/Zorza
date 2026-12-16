# Czy kosmos dotrzymał słowa?

**Zorza miała być. Czy była?**

Statyczna strona po polsku, która sprawdza, jak trafne są prognozy pogody kosmicznej.
Codziennie zapisujemy prognozy indeksu Kp (aktywność geomagnetyczna) wydawane przez
NOAA Space Weather Prediction Center i porównujemy je z wartościami faktycznie zmierzonymi
(oficjalny indeks Kp z GFZ Potsdam).

**Strona: https://yatenes.github.io/Zorza/**

## Jak to działa (w skrócie)

1. Skrypty w Pythonie (`scripts/`) pobierają prognozy i pomiary.
2. Skrypty łączą je i liczą, jak bardzo prognozy się myliły.
3. Wyniki trafiają do małych plików JSON w `site/data/`.
4. Strona (`site/`) czyta tylko te pliki – nie łączy się z żadnym zewnętrznym serwerem.

## Struktura folderów

| Folder | Co zawiera |
|---|---|
| `scripts/` | skrypty pobierające i przeliczające dane (Python 3) |
| `data/raw/` | surowe pobrane pliki (do repozytorium trafiają tylko prognozy NOAA z `noaa_3day/`) |
| `data/processed/` | wyniki pośrednie (CSV/JSON) |
| `site/` | gotowa strona publikowana na GitHub Pages |
| `tests/` | testy parsera i obliczeń |
| `.github/workflows/` | automatyczna codzienna aktualizacja danych |

## Uruchomienie na własnym komputerze

Z głównego folderu projektu:

```
python scripts/fetch_forecasts.py --current --days 90   # prognozy NOAA (1 plik na minutę)
python scripts/fetch_kp.py                              # pomiary Kp z GFZ
python scripts/verify.py                                # porównanie + raport w terminalu
python scripts/build_site_data.py                       # dane dla strony
python -m unittest discover -s tests                    # testy parsera i obliczeń
```

Podgląd strony:

```
cd site
python -m http.server
```

Potem otwórz w przeglądarce adres http://localhost:8000

## Automatyczna aktualizacja

`.github/workflows/update.yml` codziennie o 03:17 i 13:47 UTC (GitHub często uruchamia go później) pobiera nowe dane, przelicza je,
zapisuje zmiany w repozytorium i publikuje folder `site/` na GitHub Pages.
Jeśli pobranie się nie uda, stare dane zostają bez zmian, a strona pokazuje ostrzeżenie.

## Źródła danych

- Prognozy: NOAA Space Weather Prediction Center (domena publiczna).
- Indeks Kp: GFZ Helmholtz Centre for Geosciences, Matzka, J., Bronkalla, O., Tornow, K.,
  Elger, K. and Stolle, C., 2021. Geomagnetic Kp index. V. 1.0. GFZ Data Services,
  https://doi.org/10.5880/Kp.0001, licencja CC BY 4.0.
  Wartości Kp zaokrąglamy do dwóch miejsc po przecinku.

## Licencje

- **Kod** (skrypty, strona): licencja MIT – zob. plik [LICENSE](LICENSE).
- **Dane** w `data/` i `site/data/` nie są objęte licencją MIT:
  prognozy NOAA są w domenie publicznej, a wartości Kp z GFZ są na licencji CC BY 4.0.
  Kto je stąd weźmie, musi podać źródło GFZ tak jak powyżej.
  Najnowsze i oficjalne dane zawsze są u źródła (NOAA SWPC, GFZ).
- **Zdjęcia Ziemi** (`site/img/`): NASA Earth Observatory, Blue Marble i Black Marble (domena publiczna). Kontury lądów: Natural Earth (domena publiczna).
- **D3.js** (`site/vendor/`): licencja ISC. **Czcionki** Inter i Space Grotesk (`site/fonts/`): SIL Open Font License 1.1.

## Prywatność

Strona nie używa cookies, analityki ani zewnętrznych zasobów (czcionki i biblioteki są w repozytorium).
