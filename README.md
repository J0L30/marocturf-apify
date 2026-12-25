# MarocTurf: Morocco SOREC & PMU Horse Racing Data (Programme, Runners, Results, Consensus)

Apify Actor `marocturf-racing-data`. It sells horse racing data for Morocco and France.
One dataset item = one race. Each item carries the race programme, runners, results (when published), public payouts, a public press consensus count and a credited list of sources.

- **Language:** Node.js 20 with the Apify SDK (`apify` v3, ESM) and `cheerio` for HTML parsing. Node was chosen because the PMU API is JSON, the Actor needs no browser, and the code stays small and easy to audit.
- **Store category:** `SPORTS` (set it in Apify Console when you publish; `actor.json` does not hold the Store category).
- **Public data only:** no login and no paid API. The optional MarcoTurf API uses a secret key set by the operator (see the _Morocco data source_ section).

## What it returns

The default dataset is one item per race:

| Field | Type | Description |
| --- | --- | --- |
| `date` | string | Race date, `YYYY-MM-DD` |
| `country` | string | `FR` or `MA` |
| `venue` | string | Racecourse name |
| `race_number` | number | Race number at the meeting |
| `race_name` | string | Race name |
| `discipline` | string | `plat`, `trot`, `obstacle`, or `""` when the source does not tell |
| `distance` | number \| null | Distance in metres |
| `going` | string | Ground condition. Empty when the source does not publish it (PMU does not). |
| `race_time` | string | Start time, ISO 8601 UTC |
| `runners` | array \| null | `{ number, name, age, sex, weight, jockey, trainer, form, breed, odds }`. `null` when the runner list is not public (Morocco after 2026-10-02). |
| `breed` | string | Runner breed when published (Morocco SOREC programme). Empty when not public. |
| `missing_runners` | boolean | `true` when `runners` is `null` or empty |
| `missing_odds` | boolean | `true` when odds are missing for at least one runner |
| `missing_jockey` | boolean | `true` when jockey is missing for at least one runner |
| `missing_trainer` | boolean | `true` when trainer is missing for at least one runner |
| `missing_consensus` | boolean | `true` when no public press source named a runner |
| `arrival` | array | `{ place, number, name }` in finishing order, when published |
| `payouts` | array | `{ bet_type, label, dividend, dividend_per_euro, stake_base, dividend_unit, dividend_per_1_dh, combination, source, source_url, raw_value, confidence }`. Moroccan CasaCourses payouts are in Dhs and normalised to per 1 DH (`dividend_per_1_dh`). `raw_value` is the value as printed by the source. `confidence` is a data score from 0 to 1, not a prediction. |
| `dividends` | array | Same lines as `payouts` when final dividends are published. |
| `consensus` | array | `{ horse, number, source_count, sources[], links[] }` for each runner named by at least one public press feed. `links` holds `{ source, url, title }` of the public RSS items that named the horse. |
| `press_articles` | array | `{ source, url, title }` of the public RSS items that named at least one runner. No article text is stored. |
| `sources` | array | `{ name, url }` for every public source used for this race |
| `source` | string | Main public source name for this race |
| `source_url` | string | Main public source URL for this race |
| `confidence` | number | Data confidence score from 0 to 1 (Morocco: 0.8 when dividends are present, 0.4 when not; France: 1). It is not a prediction. |
| `fetched_at` | string | ISO 8601 UTC time of the run |
| `language` | object | `{ fr, en, ar }`, each with `{ race_name, venue }`. Empty string = the source did not publish that language. |

Notes:

- `sex` is `male`, `female` or `gelding` when the source uses a sex label.
- `weight` is in kg (PMU publishes it in 100 g units: `610` -> `61`).
- `odds` is the last public PMU direct odds for the horse (`dernierRapportDirect.rapport`), then the reference odds. `null` when missing.
- A missing field stays empty or `null`. The Actor never invents a runner or a result.
- The run also saves a `RUN_SUMMARY` key-value record: counts per country, source status (ok / error), press feeds, and errors.

## Input

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `date` | string | today (UTC) | `YYYY-MM-DD` |
| `country` | string | `ALL` | `MA` = Morocco, `FR` = France, `ALL` = Morocco + France |
| `data_source` | string | `auto` | Morocco (MA) source: `auto` = MarcoTurf API first, then CasaCourses scrape on missing env or API error; `api` = MarcoTurf API only; `scrape` = CasaCourses/SOREC scrape only. France (FR) is not affected. |
| `include` | object | `{ "programme": true, "results": true, "consensus": true }` | Fetch programme (race info + runners), results (arrival + payouts), consensus (press count) |
| `maxRaces` | integer | none | Optional cap on the number of race items |

`ALL` returns French races from PMU and Moroccan meetings from PMU (PMU country code `MAR`) and SOREC.
Other countries that PMU lists (Belgium, Spain, Chile, ...) are not part of this product and are dropped.

## Sources (free and public)

| Source | Used for | Notes |
| --- | --- | --- |
| PMU programme API `https://online.turfinfo.api.pmu.fr/rest/client/61/programme/DDMMYYYY` | Race programme, finish order, payouts | Also used for Morocco when PMU lists a `MAR` meeting |
| PMU `/participants` and `/rapports-definitifs` | Runners, odds, payouts | One request per race |
| Equidia `https://www.equidia.fr/courses/YYYY-MM-DD/Rn/Cn` | Runner fallback | Only parsed (from the page's JSON state) when PMU gives no runners for a race |
| Le Trot `https://www.letrot.com/courses/aujourd-hui` | French trot meetings | JSON-LD events; adds a Le Trot source link to matching French trot races |
| SOREC `https://www.sorec.ma/courses-hippiques/`, `/programme/`, `/resultats/`, `https://www.e-sorec.ma/` | Morocco | The Actor reads only clear structured data (schema.org Event JSON-LD or tables with a racecourse and race column). Editorial pages give nothing. |
| Press RSS: Zone-Turf, SOREC, Jour de Galop, Le Parisien (équitation), Turfoo, Turfomania | Consensus | Counts only. The Actor stores horse name, count, source names and the public RSS link, source and title. It stores no article text and no image. Feed URLs: `zone-turf.fr/rss/`, `sorec.ma/feed/`, `jourdegalop.com/feed/`, `leparisien.fr/sports/equitation/rss.xml`, `turfoo.fr/fluxrss/actualites/`, `turfomania.fr/actualites/rss.php`. |

### Morocco, as tested on 2026-12-22

- `sorec.ma/courses-hippiques/` is an editorial page: no programme, no runner list, no result table.
- `sorec.ma/programme/` and `sorec.ma/resultats/` return HTTP 404.
- `e-sorec.ma` does not answer (connection timeout).
- The PMU programme for 2026-12-22 lists 6 meetings: FRA, ESP, BEL, CHL. No `MAR` meeting.

So on 2026-12-22 the Actor returned 24 French races and 0 Moroccan races, and said so in `RUN_SUMMARY`.
When a SOREC page exposes structured data, or PMU lists a `MAR` meeting, the same code emits the item and credits that source.

### Morocco data source (MarcoTurf API)

The Actor can read Moroccan races from the MarcoTurf Rails API instead of scraping CasaCourses.

- **Env vars:** `MAROCTURF_API_URL` (for example `https://marocturf.fly.dev`) and `MAROCTURF_API_KEY`.
- **API call:** `GET {MAROCTURF_API_URL}/api/v1/morocco/races?date=YYYY-MM-DD&days=N` with header `X-API-Key: {MAROCTURF_API_KEY}`. The body is a bare JSON array `[ ... ]`.
- **Secret:** Buffy sets these two values as Apify secret environment variables on the Actor (Console -> Actor -> Settings -> Environment variables, **Secret** checked). The key is never in the repo, the input or the logs.
- **Paths:**
  - `auto` (default): call the API when both env vars are set. If the env is missing, or the API fails (network error, 400, 401, 429, 5xx, bad body), fall back to the CasaCourses scrape. The path used is written to `RUN_SUMMARY.morocco` and the run log.
  - `api`: call the API only. A missing env or an API error (for example 401) stops the run with a clear error. No scrape.
  - `scrape`: today's CasaCourses/SOREC scrape only. The API is not called.
- **Mapping:** API items map to the same dataset item shape. No named runners -> `runners: null` and `missing_runners: true`. Dividends become `payouts`/`dividends` with `source` (`CasaCourses (via MarcoTurf API)`), `source_url`, `raw_value` (from `amount_dh`) and `confidence`. Race `source` is the same via-API label and `source_url` is the item's `source_url`. The Actor never invents a runner or a name. France (FR) data is not changed.

### Morocco data today

Morocco (MA) is sourced from CasaCourses (casacourses.com) and SOREC programme pages:

- **Tracks:** Casablanca-Anfa, Rabat, Marrakech, Meknès, El Jadida, Settat, Khémisset (canonical names).
- **Race list:** CasaCourses CPC index pages (`/rapport/cpc?page=N`) and per-track terrain pages (`/terrain/{slug}`), then CPC detail pages (`/rapports-cpc/{id}`) for race, time, arrival and payouts.
- **Payouts:** Gagnant, Placé, Jumelé Gagnant, Jumelé Placé, Trio Ordre (per 1 DH). Khemisset feature races also carry Ordre / Désordre / Bonus 4 / Bonus 3 / Nota from the CasaCourses RSS, normalised to per 1 DH (`dividend_per_1_dh`) from 12 DH and 6 DH stake bases.
- **Runners:** only public on SOREC programme pages for **2026-09-27 to 2026-10-02** (via `/content/programme-sorec-des-courses-marocaines-reunion-du-DDMMYYYY`). For those dates, number, name, age, sex, jockey, trainer, weight and breed are published; odds are not.
- **After 2026-10-02:** the runner list is `null` and `missing_runners` is `true`. The item still carries the race, arrival (numbers only) and dividends. Do not expect runners or odds for Morocco on recent dates.
- **Source, raw value and confidence:** every Moroccan race and dividend keeps `source`, `source_url`, `raw_value` and `confidence`. A dividend parsed from a printed CasaCourses table has confidence `1`; the race has `0.8` when dividends are present and `0.4` when not. These scores describe data quality, not a result.
- **Null policy:** a value that is not public is `null` (or `''` for strings) plus a flag on the item: `missing_runners`, `missing_odds`, `missing_jockey`, `missing_trainer`, `missing_consensus`. The Actor never invents a runner or a result.
- **Consensus:** Moroccan items keep `consensus` empty (`missing_consensus` true) because the public press feeds used are French.

### Consensus

For each runner, the Actor checks whether its name (accent and case insensitive, whole words, at least 4 characters) appears in the title or description of an item in each press RSS feed.
`source_count` = number of distinct feeds that name the horse. `sources` = their names.
`links` = the public RSS items that named the horse (`source`, `url`, `title` only).
The same links are collected once per race in `press_articles`. No article text or image is stored.
The consensus is a count of public press mentions. It is not a tip, a rating or a prediction.
Feeds used: Zone-Turf, SOREC, Jour de Galop, Le Parisien (équitation), Turfoo and Turfomania. On 2026-12-25 Turfoo returned 20 items; Turfomania returned HTTP 403 from the test machine. Some feeds block automated requests. The run lists them as failed in `RUN_SUMMARY` and continues.

## Pricing

Pricing is set in the Apify Console, not in this code.

- Pricing model: **Pay per event**.
- Events: **1 event per race item** in the dataset.
- Price: **$2 per 1,000 results** ($0.002 per race item), in line with other horse racing Actors on the Apify Store.
- Setup: Apify Console -> your Actor -> **Publication** -> **Monetization** -> Pay per event -> add the event `apify-default-dataset-item` (or your chosen event name) at `$0.002` per event. The Actor already pushes exactly one dataset item per race, so the event count equals the race count.

## Run, test and deploy

```bash
npm install
npm test              # offline tests with saved fixtures, no network
npm run smoke         # live smoke check for today (not run in CI); optional date argument
node scripts/live-smoke.mjs 2026-12-22
apify push            # deploy with the Apify CLI (needs your Apify login)
```

Local run without the Apify platform:

```bash
mkdir -p storage/key_value_stores/default
echo '{"date":"2026-12-22","country":"ALL","maxRaces":3}' > storage/key_value_stores/default/INPUT.json
npm start             # writes items to storage/datasets/default
```

Files: `actor.json`, `input_schema.json`, `dataset_schema.json`, `Dockerfile` (base image `apify/actor-node:20`), `src/`, `fixtures/`, `tests/`, `scripts/live-smoke.mjs`.

## Example items

France (FR) item includes `runners[].final_odds` (win, place when single value) and `dividends`:

```json
{"date":"2026-12-21","country":"FR","venue":"DEAUVILLE","race_number":1,"race_name":"PRIX DU MONT SAINT-MICHEL","discipline":"plat","distance":2500,"runners":[{"number":3,"name":"QUIET KING","odds":4.2,"final_odds":{"win":4.2,"place":1.9},"prices":{"win":null,"place":null}}],"source":"PMU (online.turfinfo.api.pmu.fr)","confidence":1,"dividends":[{"bet_type":"SIMPLE_GAGNANT","dividend":4.2,"stake_base":2,"raw_value":420,"source":"PMU (online.turfinfo.api.pmu.fr)","confidence":1}],"missing_final_odds":false,"missing_dividends":false,"missing_prices":true}
```

Morocco (MA) item has `runners: null`, `missing_runners: true`, arrival numbers only, and dividends with source, raw value and confidence:

```json
{"date":"2026-12-24","country":"MA","venue":"Meknès","race_number":8,"race_name":"","discipline":"","runners":null,"source":"CasaCourses (casacourses.com)","confidence":0.8,"missing_runners":true,"missing_odds":true,"missing_jockey":true,"missing_trainer":true,"missing_final_odds":true,"missing_dividends":false,"arrival":[{"place":1,"number":7,"name":""}],"dividends":[{"bet_type":"GAGNANT","dividend":4,"dividend_per_1_dh":4,"combination":"7","source":"CasaCourses (casacourses.com)","raw_value":"4,00 dhs","confidence":1}]}
```

## Legal note

- All data comes from free, public pages and endpoints. The Actor performs no login and bypasses no paywall.
- Sources are credited in every item (`sources[]`) and in the README. Names and short facts only; no article text, no images.
- Nothing here encourages betting. No prediction is sold, and the consensus count is not a guarantee of any result.
- This project is not affiliated with, endorsed by, or connected to SOREC, PMU, Equidia, Le Trot or any press source. Names and trademarks belong to their owners.
- Public pages can change. If a source changes its format or blocks requests, the affected fields stay empty and the run records the error.
- Check the terms of use of each source before commercial use. You are responsible for how you use the data.

---

## Français

**MarocTurf** est un Actor Apify qui vend des données hippiques publiques pour le Maroc et la France : un élément de dataset par course (programme, partants, arrivée, rapports, consensus presse, sources).

- **Entrée :** `date` (AAAA-MM-JJ, défaut aujourd'hui), `country` (`MA`, `FR`, `ALL`), `include` (`programme`, `results`, `consensus`, tous vrais par défaut), `maxRaces` (optionnel).
- **Sortie :** `date`, `country`, `venue`, `race_number`, `race_name`, `discipline`, `distance`, `going`, `race_time`, `runners`, `arrival`, `payouts`, `dividends`, `consensus`, `press_articles`, `sources`, `source`, `source_url`, `confidence`, `fetched_at`, `language` (fr / ar / en). Chaque dividende porte `source`, `raw_value` et `confidence`.
- **Sources :** API publique PMU, Equidia, Le Trot, pages publiques SOREC, flux RSS de presse. Aucun login, aucune API payante.
- **Maroc :** les pages publiques SOREC ne publient pas de programme structuré (testé le 22/12/2026 : pages programme/resultats en 404, e-sorec.ma injoignable) et PMU ne liste pas de réunion `MAR` ce jour-là. L'Actor n'invente aucun partant ni résultat : un champ manquant reste vide. Dès qu'une source expose des données structurées, l'élément est produit et la source est créditée.
- **Prix :** paiement par événement, 1 événement par course, **2 $ pour 1 000 résultats**. Le prix se règle dans la console Apify, pas dans le code.
- **Mentions légales :** données publiques uniquement, aucune incitation au jeu, aucune prédiction garantie, aucun lien avec la SOREC, le PMU, Equidia ou Le Trot. Vérifiez les conditions d'utilisation de chaque source.

## العربية

**MarocTurf** هو Actor على منصة Apify يبيع بيانات سباقات الخيول العامة للمغرب وفرنسا: عنصر واحد في مجموعة البيانات لكل سباق (البرنامج، المشاركون، النتائج، المدفوعات، إجماع الصحافة، والمصادر).

- **المدخلات:** `date` (بصيغة YYYY-MM-DD، الافتراضي اليوم)، `country` (`MA` أو `FR` أو `ALL`)، `include` (`programme` و`results` و`consensus`، كلها مفعّلة افتراضياً)، و`maxRaces` (اختياري).
- **المخرجات:** `date`, `country`, `venue`, `race_number`, `race_name`, `discipline`, `distance`, `going`, `race_time`, `runners`, `arrival`, `payouts`, `dividends`, `consensus`, `press_articles`, `sources`, `source`, `source_url`, `confidence`, `fetched_at`, `language` (فرنسية / عربية / إنجليزية). كل توزيع أرباح يحمل `source` و`raw_value` و`confidence`.
- **المصادر:** واجهة PMU العامة، Equidia، Le Trot، الصفحات العامة لـ SOREC، وخلاصات RSS الصحفية. بدون تسجيل دخول وبدون واجهات مدفوعة.
- **المغرب:** صفحات SOREC العامة لا تنشر برنامجاً منظماً (اختبار 22/12/2026: صفحات programme و resultats غير موجودة 404، وموقع e-sorec.ma لا يستجيب)، وPMU لا يدرج أي لقاء مغربي `MAR` في ذلك اليوم. لا يخترع الـ Actor أي مشارك أو نتيجة: الحقل الناقص يبقى فارغاً. وعند توفر بيانات منظمة من أي مصدر يُنشأ العنصر ويُذكر المصدر.
- **السعر:** الدفع لكل حدث، حدث واحد لكل سباق، **2 دولار لكل 1000 نتيجة**. يُضبط السعر في لوحة Apify وليس في الشيفرة.
- **ملاحظة قانونية:** بيانات عامة فقط، لا تشجيع على المراهنة، لا تُباع أي توقعات كضمان، ولا توجد أي علاقة رسمية مع SOREC أو PMU أو Equidia أو Le Trot. تحقق من شروط استخدام كل مصدر.
