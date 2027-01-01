# İETT static bus data operations

WordPress builds the immutable base package after each verified transit publication. The long-running Next.js server overlays current active Istanbul routes and stops on the current schema 3 catalogue. It leaves planned departures and the previous recovery package untouched.

## Independent İstanbul route refresh

In production, Next.js instrumentation starts one background job per server process when `IETT_STATIC_BASE_URL` is configured. At startup and every 30 minutes it checks the last successful refresh. At six hours it downloads the İETT GetHat and DurakDetay_GYY_wYonAdi bulk lists. Page requests never start these downloads. Set `IETT_NETWORK_SYNC=off` and restart to use the base package alone.

The update checks active codes, direction sequences, coordinates and overall coverage before replacing the in-memory index. A partial or failed refresh retains the last accepted version and retries on the next check. The server writes a compressed recovery copy by atomic rename in `.next/cache/hu-iett/`. A clean release without that cache serves the base catalogue until validation completes. Check `/api/iett/network-status` for the UTC check time, coverage and availability of the identifier tables.

Line pages, stop pages, the route map and station search share the new stop order and passing-line index. Split rings and 19V hospital patterns retain their dedicated map plans. Road data is matched separately. A changed segment without a verified road uses the ordered stop coordinates as approximate geometry.

The daytime depart-now planner joins ordinary D0 directions to the verified transit package using the route and stop ID tables from İBB. Their checksums must match the active manifest. Only continuous runs with ordered common anchors are replaced. New intervals share the existing estimated travel time. Missing or ambiguous joins keep the original graph. This job never extends calendar dates, creates scheduled departures or changes night and arrive-by results.

## Data boundary

The package serves these public features without an İETT request on each visit:

- bus-line list, search, and line metadata;
- planned departures derived from verified GTFS connection shards;
- ordered route stops and direction-aware route geometry;
- stop detail, passing lines, and nearest-stop lookup;
- bus entries in site search, sitemap, and IndexNow.

`/api/iett/konum` remains a separate member-only live-vehicle endpoint. `/api/iett/duyurular` remains the live alerts endpoint. Planned departures are labelled **Planlanan**; they are not live arrivals.

## Weekly municipal bus imports

**Tools → Haftalık Otobüs Verisi** lists the next Sunday 00:00 event in `Europe/Istanbul`, the most recent weekly dispatch for each city, and each importer's current state. Vercel wakes the existing WordPress cron endpoint every minute from midnight through 08:59 on Sunday. This window starts at 21:00 UTC on Saturday and also advances the queued import steps. The daily and twice-daily city jobs and manual controls remain available.

Use **Tüm illeri şimdi güncelle** to run the same import queue on demand. This leaves the Sunday event scheduled. Outside the Sunday window, a separate host wake-up for `wp-cron.php` can advance subsequent jobs as needed.

The Istanbul job refreshes the official transit source and completes the existing verified bus publication. Starting only the static bus generation would reuse the previous source. Failed imports retain the last verified data. The automatic Istanbul job uses the same staging-space requirement as the full transit importer.

When adding a city, register its importer through the `hu_bus_weekly_sources` WordPress filter. Add an entry keyed by the city slug with `name`, a callable `start` that fetches the city catalogue as well as its details, and an optional callable `status`. Long imports should queue resumable steps like the Ankara and Eskişehir importers. The city then joins the existing weekly schedule.

## Package layout and integrity

```text
current.json
previous.json
versions/<version>/manifest.json
versions/<version>/directory.json.gz
versions/<version>/lines/<sha256(line-code)>.json.gz
versions/<version>/stops/<sha256(stop-code)>.json.gz
```

Schema 3 manifests use transit-only provenance. Their schema 2 line shards contain `schedules`, ordered `stops`, and at most one `D` and one `G` path. Exact geometry comes from the selected verified transit shape. When no exact shape exists, the producer stores an explicitly `approximate` path made from selected GTFS stops.

Every pointer identifies a manifest SHA-256. The manifest inventories every gzip shard with its exact byte count and SHA-256. It also records:

- the verified transit-package pointer used for planned transport data;
- total line, stop, schedule, line-stop, and path counts.

Schema 3 retains the transit pointer in the public manifest. The CMS reads the İBB physical stop catalogue once per sync and includes official stops absent from the selected GTFS routes. These stops carry empty planned line lists. Schema 2 directories may list their codes in `stopsWithoutPlannedLines`, which keeps them searchable while excluding them from nearest-stop suggestions for bus departures.

The frontend validates the pointer, manifest, provenance, gzip member, and payload contract. A broken current package causes the complete request to retry against `previous.json`; current and previous shards are never mixed. If neither package is valid, public static routes return `503 {"error":"DATA_UNAVAILABLE"}` and do not contact İETT.

## Configuration

Production frontend:

```dotenv
IETT_STATIC_BASE_URL=https://cms.hizliulasim.com/wp-content/uploads/hizliulasim-iett-static/
```

The variable is server-only. Do not expose it as `NEXT_PUBLIC_*`. Production requires HTTPS. Local development and tests may use `IETT_STATIC_STORAGE_PATH`; production deliberately rejects a local path.

CMS defaults to `wp_upload_dir()/hizliulasim-iett-static`. Optional overrides are:

- PHP constants `HIZLIULASIM_IETT_STATIC_STORAGE_PATH` and `HIZLIULASIM_IETT_STATIC_PUBLIC_BASE_URL`;
- environment variables `IETT_STATIC_STORAGE_PATH` and `IETT_STATIC_BASE_URL`.

The work directory and publication root must be on the same filesystem because installation uses atomic rename. Serve mutable pointers with `no-cache` or a very short TTL. Serve `versions/*` with long-lived immutable caching without modifying inventoried bytes.

## Refresh, resume, and cancellation

Run **Toplu Ulaşım Veri Eşitleme** once a week and after a known İETT timetable or route revision. A static refresh does not make live vehicles or alerts more current.

The bus stages are:

1. derive the bus catalogue from the active verified GTFS snapshot and validate the official physical stop catalogue;
2. write schema 2 payload shards under a schema 3 manifest;
3. validate the complete immutable package;
4. publish the pointer atomically.

After a successful main sync, these stages run automatically. To rebuild only the bus companion package from the already active transit version, use **Otobüs paketini oluştur**. It downloads the İBB stop catalogue and reuses the active GTFS snapshot. The stop catalogue determines a suffix on the immutable bus version so the same GTFS snapshot can be reused safely. If the catalogue fails validation, the last published bus package stays active. **Sürdür** resumes from the saved phase.

Cancellation is safe before publication: the worker receives a cancellation marker, the unpublished work tree is cleaned, and `current.json` remains unchanged. Cancellation is disabled during bus publication. Never delete an active work directory or hand-edit a checkpoint.

## First publication with the physical stop catalogue

Deploy the frontend reader that understands `stopsWithoutPlannedLines` before running the updated CMS bus sync. Verify that a catalogue-only stop such as 290701 opens with its name, code and location, has no planned line entries, and is skipped by the nearest stop search for bus departures.

## First schema-3 production run

Deploy the CMS producer first, then start one complete sync. Before deploying or enabling the new frontend reader, verify all of the following:

- the panel reaches `Tamamlandı`;
- the active bus manifest has `schemaVersion: 3`;
- `source` has exactly one key, `transit`, matching the verified active transit pointer;
- counts for `lines`, `stops`, `schedules`, and `paths` are nonzero and plausible;
- representative D/G line shards contain planned departures and geometry;
- `current.json` and its manifest are accessible over the exact production HTTPS origin;
- previous schema-1/2 packages remain readable until schema 3 publishes.

Only after those checks set `IETT_STATIC_BASE_URL` and deploy the frontend. This order prevents a frontend deployment from depending on a package that does not yet exist.

## Publication and rollback

For rollback, with no active sync, run an operator script inside the real WordPress context that obtains `hizliulasim_iett_static_with_lock()`, verifies `previous` with `hizliulasim_iett_static_verify_pointer()`, and atomically installs it as `current` with `hizliulasim_iett_static_install_pointer()`. Check every `WP_Error`. Do not edit pointer JSON manually or modify immutable version directories.

After publication or rollback, verify:

- current and previous pointers resolve to complete, independently valid packages;
- manifest and representative line/stop shard hashes match;
- mutable and immutable cache headers are correct;
- `/api/iett/hatlar`, `/sefer-saatleri`, `/durak-detay`, `/guzergah`, `/durak`, `/durak-hatlar`, and `/yakin-durak` report `iett-current` or `iett-previous`;
- an unavailable package returns sanitized 503 instead of contacting İETT;
- `/api/iett/konum` remains a separate authenticated live call.

## Verification commands

Frontend focused checks:

```powershell
node --test src/lib/iett-static/contracts.test.ts src/lib/iett-static/source.test.ts src/services/iett-static.test.ts src/app/api/iett/static-routes.test.ts src/lib/iett-static/presentation.test.ts src/components/bus/route-path.test.ts
npx tsc --noEmit
npm run build
```

CMS focused checks, from a shell with the repository mounted at `/app`:

```sh
php tests/transit-data-iett-static-source.test.php
php tests/transit-data-iett-static-materializer.test.php
php tests/transit-data-iett-static-gtfs-catalog.test.php
php tests/transit-data-iett-static-publisher.test.php
php tests/transit-data-checkpoint.test.php
php tests/transit-data-iett-static-checkpoint.test.php
php tests/transit-data-sync-admin.test.php
```

Fixture tests prove contracts and recovery behavior; they do not prove the live host's filesystem atomicity, cache headers, or first real schema-3 package. Record those checks separately during the production run.
