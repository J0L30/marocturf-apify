# Test fixtures

These files are saved public payloads for offline tests. Tests never touch the network.

| File | Origin | Trimming |
| --- | --- | --- |
| `pmu-programme-2026-12-21.json` | `https://online.turfinfo.api.pmu.fr/rest/client/61/programme/21122026` | Kept 2 of 8 meetings (Deauville, Argentan), 1 race per meeting. Removed betting and weather blocks. `ordreArrivee` written on one line. |
| `pmu-participants-2026-12-21-R1C1.json` | `.../programme/21122026/R1/C1/participants` | Full 16 participants (14 starters, 2 non-starters), formatted on one line per runner. |
| `pmu-rapports-2026-12-21-R1C1.json` | `.../programme/21122026/R1/C1/rapports-definitifs` | Kept 9 pools, first 2 non-zero lines per pool. |
| `equidia-2026-12-22-R1C1.html` | `https://www.equidia.fr/courses/2026-12-22/R1/C1` | Kept the `#serverApp-state` JSON with 4 runners and the fields the parser reads. |
| `letrot-aujourdhui.html` | `https://www.letrot.com/courses/aujourd-hui` | Kept only the JSON-LD ItemList script (2 events). |
| `zoneturf-rss.xml` | `https://www.zone-turf.fr/rss/` | Kept the 5 first items. |
| `sorec-courses-hippiques.html` | `https://www.sorec.ma/courses-hippiques/` | Kept the title and 900 characters of editorial text. The live page has no programme table. |
