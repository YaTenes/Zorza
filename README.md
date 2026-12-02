# Czy kosmos dotrzymał słowa?

**Zorza miała być. Czy była?**

Statyczna strona po polsku, która sprawdza, jak trafne są prognozy pogody kosmicznej.
Codziennie zapisujemy prognozy indeksu Kp (aktywność geomagnetyczna) wydawane przez
NOAA Space Weather Prediction Center i porównujemy je z wartościami faktycznie zmierzonymi
(oficjalny indeks Kp z GFZ Potsdam).

Projekt jest w budowie.

## Jak to działa (w skrócie)

1. Skrypty w Pythonie (`scripts/`) pobierają prognozy i pomiary.
2. Skrypty łączą je i liczą, jak bardzo prognozy się myliły.
3. Wyniki trafiają do małych plików JSON w `site/data/`.
4. Strona (`site/`) czyta tylko te pliki – nie łączy się z żadnym zewnętrznym serwerem.

## Struktura folderów

| Folder | Co zawiera |
|---|---|
| `scripts/` | skrypty pobierające i przeliczające dane (Python 3) |
| `data/raw/` | surowe pobrane pliki (nie trafiają do repozytorium) |
| `data/processed/` | wyniki pośrednie (CSV/JSON) |
| `site/` | gotowa strona publikowana na GitHub Pages |
| `tests/` | testy parsera i obliczeń |
| `.github/workflows/` | automatyczna codzienna aktualizacja danych |

## Podgląd lokalny

```
cd site
python -m http.server
```

Potem otwórz w przeglądarce adres http://localhost:8000

## Źródła danych

- Prognozy: NOAA Space Weather Prediction Center (domena publiczna).
- Indeks Kp: GFZ Helmholtz Centre for Geosciences, Matzka, J., Bronkalla, O., Tornow, K.,
  Elger, K. and Stolle, C., 2021. Geomagnetic Kp index. V. 1.0. GFZ Data Services,
  https://doi.org/10.5880/Kp.0001, licencja CC BY 4.0.

## Prywatność

Strona nie używa cookies, analityki ani zewnętrznych zasobów (czcionki i biblioteki są w repozytorium).
