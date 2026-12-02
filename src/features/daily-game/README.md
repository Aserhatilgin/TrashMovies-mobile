# Günün Oyunu

The Game tab reads the published game through `get_today_daily_game`, which
requires the requested date to match today's `Europe/Istanbul` date on the
database. The package references the same `daily_movies` film that Home reads.
The existing `/daily-games` route hosts entry, questions and results.

The five templates are director, character/actor, release decade, original
language and runtime range, with three choices each. Question copy comes from
the published package. Interface labels use the translation dictionary.

One attempt is saved in AsyncStorage under `@trashmovies/daily-game/v2/<encoded user ID>/<Istanbul date>/<encoded package ID>`.
The old `v1` mock records are separate from published game attempts.
The first Start click captures the absolute 60-second deadline before storage
I/O. Each account also has a local snapshot of its last played package. The
active round restores from those records, even when the package request is
pending or unavailable. It keeps its original package and deadline across
Istanbul midnight. The Game tab offers the new day after that round ends.

The repository serializes read/modify/write per key and publishes only saved
data. Expected-question checks and a 350 ms answer lock prevent duplicate taps
from consuming the next question. Acceptance rechecks the clock after storage
reads; no answer is accepted at or beyond the deadline. Completion is immutable,
including all-blank results. Unreadable data is reported as an error rather than
silently starting over. Redux clears visible state on session/account changes
and rejects late responses. A pending request for an earlier day cannot block
loading the new one. See [the publication instructions](../../../scripts/tmdb/README.md)
for the server-side TMDB workflow and isolated publication checks.

## Prototype validation — 18 November 2026

**128/128 Node tests passed**, including 19 new game tests. TypeScript and lint
passed, as did `git diff --check`.

```sh
node --experimental-strip-types --test src/features/daily-game/*.test.ts src/features/weekly-movies/*.test.ts src/features/daily-movies/*.test.ts src/features/movie-taste/*.test.ts src/features/onboarding/*.test.ts scripts/tests/*.test.mjs supabase/tests/daily_movies_manifest.test.ts
./node_modules/.bin/tsc --noEmit --incremental false
./node_modules/.bin/eslint . --no-cache
```

Actual native validation used **iPhone 17 Pro / iOS 26.2**, Expo Go, Maestro MCP
and guarded local Hermes state inspection. A disposable copy at
`/private/tmp/trashmovies-daily-game-ios/app` used Metro8089, loopback-only
Supabase configuration and synthetic Redux accounts. Hosted fetches were
blocked; auth bootstrap and activity recording were bypassed only in that
temporary fixture. Production game files matched the repository sources.
The original application, `.env`, other Metro servers and hosted data were not
changed by native testing. No simulator/host clock was changed.

| Native scenario | Observed |
| --- | --- |
| Before Start | The Room, 5 questions / 60 seconds and Start visible; no stored attempt/deadline. |
| Early finish | Five answers completed in 6.576 seconds; 3 correct, 2 incorrect, 0 blank. All five review cards were accessible by scrolling. |
| Fast double tap | A real double tap on the first choice recorded exactly one first answer and left question 2 ready. |
| Completed re-entry / cold start | Reopened from the game card, then terminated/reopened Expo Go; entire attempt, answers and timestamps remained equal. |
| No-answer timeout | Waited the actual 60 seconds; 0 correct, 0 incorrect, 5 blank; completion equals the original deadline. |
| Partial + background + cold start | Two answers, Home/background, foreground and terminate/reopen; resumed question 3 with unchanged answers/deadline. Actual timeout then produced 1 correct, 1 incorrect, 3 blank. |
| Account switch | Previous result disappeared and the new synthetic account showed Start with no previous answers. |
| Tab switch | Back to Game, Profile tab, Game tab, Resume; same question and original start/deadline. |

Exact deadline rejection, completion races, storage failure/retry, obsolete
sessions and Istanbul midnight were also verified in controlled-clock Node
tests. These automated cases are distinct from the native observations above.
Temporary native evidence remains outside Git in
`/private/tmp/trashmovies-daily-game-ios/`.
