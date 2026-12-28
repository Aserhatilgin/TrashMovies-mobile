# Günün Oyunu

The Game tab uses the owner-scoped scoring RPCs. The existing `/daily-games`
route hosts entry, questions and results. An active or finished round is pinned
to its server attempt ID. Game, Results and Profile share the current user's
score and level summary.

The five templates are director, character/actor, release decade, original
language and runtime range, with three choices each. Question copy comes from
the published package. Interface labels use the translation dictionary.

The server owns the Istanbul play day and absolute 60-second deadline. The
client estimates remaining time from the last server response and a monotonic
clock. It advances only after the server responds. Retrying a lost answer
response uses the same attempt-scoped key. Focus, foreground return and cold
start reconcile with the server. An active round that crosses midnight keeps
its original deadline and play day.

Expected-question checks, a single in-flight mutation and a 350 ms UI lock
protect against duplicate taps. Redux discards responses from an obsolete
account session. Active payloads carry only the current question and options.
The completed payload includes points and the entire review immediately.
The new client displays the server's inactive, paused or missing-package
state until scoring is available. Older clients can still read
`get_today_daily_game` until the scheduled cutoff. Their AsyncStorage attempts
are outside the server scoring history.

[Staged rollout and isolated database tests](../../../supabase/tests/README.md#server-daily-game-scoring)
· [TMDB package publication](../../../scripts/tmdb/README.md)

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
