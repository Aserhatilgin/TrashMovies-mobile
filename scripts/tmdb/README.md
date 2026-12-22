# TMDB catalog importer

The importer fetches, filters, and normalizes TMDB movie candidates. Dry-run is
the safe inspection mode. Write mode explicitly synchronizes the accepted
catalog rows with Supabase.

## Configuration

Copy the example file and add your own TMDB API Read Access Token:

```bash
cp .env.import.example .env.import.local
```

`TMDB_READ_ACCESS_TOKEN` is required in both modes. Write mode additionally
requires:

```text
SUPABASE_URL
SUPABASE_SERVICE_ROLE_KEY
SUPABASE_EXPECTED_PROJECT_REF
```

These are importer-only values. Never prefix them with `EXPO_PUBLIC_`, commit
them, or print them. The normal discovery importer reads Supabase variables only
when `--write` is chosen; the explicit-ID importer also needs them for its
read-only dry-run presence checks. Before creating the administrative client,
the shared configuration verifies that
`SUPABASE_URL` has the exact `<SUPABASE_EXPECTED_PROJECT_REF>.supabase.co`
hostname. A mismatch fails locally without displaying environment values.
It also rejects an obviously public `SUPABASE_SERVICE_ROLE_KEY`, including
publishable keys and decodable JWTs whose role is `anon`. This is a local
configuration sanity check, not cryptographic verification.

## Generate a daily game question package

Pass the Istanbul calendar date and the scheduled film's TMDB ID from `mobile/`:

```bash
node --env-file=.env.import.local scripts/tmdb/generate-daily-game.ts 2026-12-02 135812
```

The command uses `TMDB_READ_ACCESS_TOKEN` to read details and credits, then writes JSON to stdout.
`status: "ready"` includes the package with the prototype's `game.questions` answer indices and
its `copy.questions` display strings. `status: "incomplete"` lists the affected templates and
fields and exits with code 1. Call `generateDailyGameQuestions` directly to use already-fetched
TMDB data without network access.

## Publish the game for a shared calendar date

Apply `20261202000001_add_daily_game_packages.sql` to the intended environment first.
From `mobile/`, use a process environment with `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
and `TMDB_READ_ACCESS_TOKEN` and run:

```bash
node scripts/tmdb/publish-daily-game.ts 2026-12-02 --local
```

`--local` requires a loopback Supabase API URL. `--remote` requires an HTTPS project
matching `SUPABASE_EXPECTED_PROJECT_REF`. The command looks up the film in `daily_movies`.
An incomplete package produces no insert. The first complete publication wins, and subsequent
runs return `already_published` without replacing questions, answer indices or option order.
Reads return the film title and TMDB ID captured during publication. Validation trims
ECMAScript whitespace and folds ASCII case when comparing options for uniqueness.

To verify the migration in a fresh isolated Supabase database, use the temporary setup in
[the Supabase test README](../../supabase/tests/README.md) and pass its container name to:

```bash
node supabase/tests/daily_game_publication_local.ts "$TM_TASTE_CONTAINER"
```

The checks cover validation parity, an invalid first write, the film snapshot, and two
separate database sessions racing to publish different packages for a previously empty date.

## Preview and publish an Istanbul date range

From `mobile/`, use Node.js 24 and a private output directory. The dates are inclusive
`Europe/Istanbul` calendar dates in `YYYY-MM-DD` form.

```bash
manifest_dir=$(mktemp -d)
node --env-file=.env.import.local scripts/tmdb/daily-game-batch-cli.ts \
  preview 2026-12-23 2027-01-01 "$manifest_dir/manifest.json"
```

Preview reads the remote `daily_movies` calendar and TMDB. It makes no Supabase writes.
It uses the same hosted project guard and importer credentials as the single-day publisher.
Each package goes through the mobile validator. Preview runs up to three TMDB requests
at once, with at most three attempts per request for temporary failures.

The command creates a new JSON manifest with a result for every requested date and exits
with code 1 if any package is missing or invalid. Inspect the date-level report for missing
calendar entries, incomplete TMDB data, failed requests or invalid packages. Use a new
output path when regenerating. Keep the manifest private because it contains answer keys.

After reviewing the expected package and question counts, publish that same manifest
using the authorized importer credentials.

```bash
node --env-file=.env.import.local scripts/tmdb/daily-game-batch-cli.ts \
  publish "$manifest_dir/manifest.json"
```

Publish requires a complete manifest for the configured project. It revalidates the
packages before writing, checks the current calendar assignment before each insert,
and calls `publish_daily_game_package` in date order. Publish needs no TMDB token and
does not regenerate the questions. Previously published dates are reported as
`already_published` and skipped.

If any date fails, the reporting command exits with code 1 and successful inserts remain
committed. After a temporary failure, rerun with the same manifest. If a calendar assignment
changed, preview the updated schedule into a new manifest before publishing again. Supabase
MCP remains read-only. The existing authenticated game RPC exposes a stored package on its
Istanbul calendar day.

## Resolve Onboarding V1 movie IDs without importing

From `mobile/`, run the standalone resolver with a local TMDB token:

```bash
node --env-file=.env.import.local scripts/tmdb/resolve-onboarding-movies.ts
```

The resolver searches the 14 requested titles using their release years and
prints one JSON record per film with the requested title/year, match status,
TMDB ID, TMDB title, original title, and release date. Ambiguous or unmatched
results receive a null ID and a nonzero exit status so they require manual
review. It reads only `TMDB_READ_ACCESS_TOKEN`, does not create a Supabase
client, and cannot import movies or change `daily_movies`.

## Import the reviewed Onboarding V1 taste anchors

The explicit-ID importer fetches full TMDB details for the 14 reviewed movies,
checks their titles and release years, and uses the existing catalog writer for
movie, genre, and movie-genre upserts. It does not use the low-rating discovery
filter or change the normal 500-movie selection path. Run it from `mobile/`
with the importer-only credentials configured:

```bash
node --env-file=scripts/tmdb/importer.local.env scripts/tmdb/import-onboarding-movies.ts --dry-run
node --env-file=scripts/tmdb/importer.local.env scripts/tmdb/import-onboarding-movies.ts --write
```

The dry run reads catalog presence and all `daily_movies` rows but issues no
Supabase writes. It reports each proposed insert/update with its genres. Write
mode repeats the preflight, upserts only the reviewed catalog movies, verifies
all 15 onboarding movies including the already-cataloged *The Room*, and
compares `daily_movies` row count and full-row SHA-256 before and after. Repeating
write mode preserves movie UUIDs and does not duplicate genre relationships.
It does not write to `daily_movies` or any user or onboarding table.

## Five-movie dry run

From the `mobile/` directory, using Node.js 24:

```bash
node --env-file=.env.import.local scripts/tmdb/import-movies.ts --limit=5 --dry-run
```

`--limit` counts accepted movies rather than raw TMDB candidates. Exactly one
mode flag is required: `--dry-run` or `--write`. Dry-run performs zero Supabase
writes and does not create the administrative Supabase client.

## Five-movie write

After reviewing a dry run, explicitly enable writes with:

```bash
node --env-file=.env.import.local scripts/tmdb/import-movies.ts --limit=5 --write
```

Write mode uses the service-role key only in the standalone script writer; it
does not reuse the mobile application client. It upserts genres and movies by
their TMDB IDs, resolves internal UUIDs, upserts the composite movie/genre
relationships, and removes relationships no longer present in TMDB. Repeating
the same import does not create duplicate catalog or relationship rows.

The TMDB importer owns only TMDB catalog metadata. Its movie upsert explicitly
omits `imdb_id` and `imdb_rating`, so later TMDB synchronizations preserve data
owned by a future IMDb enrichment process. On newly inserted rows, those
nullable columns use their database defaults.

The normal discovery importer never reads from or writes to `daily_movies`. Reports use
"synchronized" terminology because an upsert response does not reliably
distinguish inserted rows from updated rows.
