---
title: Phoenix Off Market
sdk: static
app_file: index.html
short_description: Phoenix warehouse sales and comparable pricing analysis
---

# Phoenix Off Market

A local commercial property research tool for the City of Phoenix. The map opens with 40 historical Phoenix sales in a 3D price-per-square-foot view. Filter by year or select the four-sale walkthrough for the 20 S 48th Ave study. The additional 36 distinct parcels come from county commercial/industrial sales, principal occupancy code 406, 5,000–200,000 square feet, screened for single-parcel, full-interest transactions. Each address and APN matched the county parcel geometry. The expanded sample favors recent qualifying sales and is descriptive. Select a pin for its transaction and county sources. Show demo opens the fictional opportunity-ranking dataset. Browse the ranked list, filter by property type or listing status, and select a property to see the owner of record, transfer history, evidence links, and points behind the score.

## Run it on Windows

Double-click `index.html` to open the map directly. To use a local web server instead, open PowerShell in this folder and run:

```powershell
python scripts/serve.py
```

Open [the local map](http://127.0.0.1:8000/). Press Ctrl+C in PowerShell to stop the server. The map uses OpenStreetMap tiles over the internet. Pins, filters, and the property list work without those tiles.

## How the records connect

1. Download **Secured Master**, **Commercial Master**, **Sales Affidavits**, and **Parcel Points** from the Assessor. Join by Assessor Parcel Number (APN). Use the parcel's site address, owner of record, reviewed commercial use, and WGS84 coordinates. Preserve APNs as text. The county archives have their own layouts and must be normalized to the CSV format below. [Maricopa County Assessor data downloads](https://www.mcassessor.maricopa.gov/page/data_sales/)
2. Save the [Phoenix city limits query as GeoJSON](https://maps.phoenix.gov/pub/rest/services/public/Fin_Landscape/MapServer/4/query?where=1%3D1&outFields=NAME&returnGeometry=true&outSR=4326&f=geojson). The importer tests parcel points against the city polygon, including holes. Review edge parcels separately if their point and parcel footprint give different results.
3. Include the latest ownership transfers through the snapshot date, including transfers that were not arm's-length sales. Compare the current recorded owner and latest buyer. Use the county data layout and deed or affidavit to verify which sales were arm's-length. Review name variants, same-day transfers, parcel splits and combinations, and portfolio transactions before treating a match as reliable. [Maricopa County Recorder document search](https://recorder.maricopa.gov/recording/document-search.html)
4. Review deeds of trust, amendments, reconveyances, and trustee-sale notices using APN, legal description, and parties. Capture a document number in the note when the source URL is a generic search. A loan may be extended or paid without that fact being evident from an earlier recorded document. Record unknown when you cannot substantiate the result. [Recorder document search](https://recorder.maricopa.gov/recording/document-search.html)
5. Check taxes by APN. Review active listings by address and APN using the listing sources available to you. Record which sources you searched in the note. A current search with no result means **No listing found**, subject to the coverage of those sources. [Maricopa County Treasurer](https://treasurer.maricopa.gov/)

Review Arizona's commercial-use rules before using county data for business or making a formal records request. [Assessor data FAQ](https://www.mcassessor.maricopa.gov/faq/data_sales/) · [A.R.S. § 39-121.03](https://www.azleg.gov/ars/39/00121-03.htm)

## Import your research

In `data/input/`, save the boundary as `phoenix.geojson` and the three UTF-8 CSVs with the following headers. Prepare only commercial parcels within the intended asset classes. The importer applies Phoenix geography and the web app applies the acquisition screen.

| File | Header |
| --- | --- |
| parcels.csv | `apn,address,owner,type,latitude,longitude,source_url` |
| sales.csv | `apn,sale_date,seller,buyer,sale_price,arms_length,source_url` |
| evidence.csv | `apn,kind,status,observed_on,event_date,source_url,note` |

- Use one parcel row per APN. Use consistent type labels such as Industrial, Retail, or Office. APNs accept separators and keep suffix letters.
- Use ISO dates such as `2021-09-30`, an unformatted numeric price or empty value, and `true` or `false` for `arms_length`. Include the complete available transfer history. The latest buyer must match the current owner with case, Unicode form, and whitespace normalized. A shared latest transfer date needs review before import.
- The evidence CSV is optional. Use one reviewed finding per parcel, kind, and observation day. The worksheet should summarize the most relevant verified open loan for a parcel and capture recorded releases and amendments when reviewing it. `event_date` is the documented maturity for a loan or scheduled sale date for a notice. It is optional, and those signals earn points only when the qualifying date is supplied.

| Evidence kind | Allowed status values |
| --- | --- |
| loan | `active`, `released`, `unknown` |
| tax | `delinquent`, `current`, `unknown` |
| notice | `active`, `resolved`, `unknown` |
| listing | `listed`, `not_found`, `unknown` |

```powershell
python scripts/import_records.py --as-of 2026-11-24
```

Set `--as-of` to the date of your snapshot. Select **Import research** in the map and open `data/research.json`. The browser reads it into memory for the current session. The local server exposes only the app files, and Git ignores the `data/` folder.

## How the score works

The acquisition screen is April 2020 through February 2022. The federal funds effective rate averaged 0.05%–0.10% across those months. The window describes the rate environment. Property-level financing terms need their own evidence. [Federal Reserve series via FRED](https://fred.stlouisfed.org/data/FEDFUNDS)

| Signal | Points | Age of latest check |
| --- | ---: | ---: |
| Recorded active loan matures within 365 days or its documented maturity passed within 180 days | 30 | Up to 180 days |
| Delinquent property taxes | 35 | Up to 90 days |
| Active trustee-sale notice with a sale scheduled on or after the snapshot | 35 | Up to 30 days |

Each category contributes at most once. A newer observation supersedes older observations of its kind. Missing or stale records add zero points because we lack current evidence. Listing checks expire after 30 days. The default view excludes known active listings and visibly labels properties needing a listing check.

Scores are an explainable research priority from 0 to 100. The weights and review windows are initial judgment calls. Estimating sale probability would require reliable historical outcomes and testing on a holdout period.

## Learning the code

Start with `scripts/import_records.py` to see how CSVs and geography connect, then `src/model.mjs` for the screening rules. `src/app.mjs` handles interactions and explains each score. `src/map.mjs` places parcel coordinates on map tiles. After editing any source module, run `python scripts/build_browser.py` to refresh the browser script. Run the scoring regression checks with `node --test`.

When deploying, serve `index.html` and `src/` as static assets. Keep real research files outside the deployed directory. The historical transactions and fictional demo are bundled with the application.
