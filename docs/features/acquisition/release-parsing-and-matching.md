# Release parsing, matching and scoring

## What it is

Every indexer result goes through the same three steps before it becomes a stored release: the title is **parsed** into a target (volume, chapter or batch range), **matched** against one series (title, content type, granularity, language, size, seeders, adult filter) and **scored** so auto-grab and the UI can rank candidates. Admins tune the score weights, the minimum seeder floor and the adult filter under Settings - Release matching, and can preview the effect of new weights with a matcher replay.

## User flow (web)

- **Settings - Release matching** (`/settings/matching`, admin only; `/settings/matcher` and `/settings/auto-grab` redirect there): the Automatic grabbing card (dry run, see [auto-grab.md](auto-grab.md)), the scoring weights and adult-filter card (`MatcherForm`) and the replay card (`ReplayCard`: run a replay, toggle "replay automatically on save").
- **Replays** (`/settings/matcher/replays`, `/settings/matcher/replays/[runId]`): a replay re-scores stored releases under a snapshot of the weights and lists releases whose auto-grab decision flipped or whose score moved by 5 or more. Flipped "would now grab" rows can be adopted, which grabs them.
- Interactive search shows each result's parse (`For` column) and match result; non-matching results show their rejection reason.
- **Settings - Quality profiles** (`/settings/quality-profiles`, admin): one card per profile with name, preferred release groups (ordered), languages (English, Japanese raw), min/max size in MiB and "prefer complete batches" (at least one language must stay on; saving a size or language change queues a release search for the series on the profile, and auto-grab re-checks stored releases against the current size and language limits); **New profile**, **Make default** and delete. A series picks a profile when it is added (new series get the default). The API is `GET|POST /api/quality-profiles`, `PATCH|DELETE /api/quality-profiles/[id]` and `POST /api/quality-profiles/[id]/default`; deleting the default profile, or one series still use, answers 409 with `seriesCount`. Admin AI agents can do the same through the `manage_quality_profile` MCP tool (create, update, delete).

## How it works

### Parsing - `server/parser/release.ts:parseReleaseTitle`

- **Group**: a leading `[Bracket]` only.
- **Clean title**: all `[...]` and `(...)` segments removed.
- **Language**: `jp` when the title contains CJK characters or the word `raw`/`japanese`, else `en`.
- **Content-type hint** (checked on the original title, first hit wins): comic (`manga`, `manhwa`, `manhua`, `comic`, `webtoon`, `cbz`, `cbr`), then audio (`audiobook`, `m4b`, `m4a`, `mp3`, `flac`, `aac`, `opus`, `audible`, `unabridged`, `abridged`), then prose (`light novel`, `web novel`, `novel`, `ln`, `epub`, `mobi`, `azw`/`azw3`, `ebook`). `pdf` is deliberately not a hint.
- **Target cascade**, first match wins:
  1. volume range `v01-v10` / `Vol 1-14` / `Volumes 1-3` -> `batch`, `isBatch`
  2. single volume `v03` / `Vol. 3` / `Volume 3` -> `volume`
  3. Japanese counter `第3巻` -> `volume`
  4. chapter range `c10-20` / `Ch. 10-20` -> `chapter` (batch when the range spans at least 1)
  5. single chapter `c080` / `Ch. 80` / `Chapter 80` -> `chapter`
  6. comic issue range `#1-6` -> `chapter`
  7. comic single issue `#125` -> `chapter` (`Annual #`, `Special #`, `FCBD #` are excluded)
  8. bare batch word (`batch`, `complete`, `collection`, `trilogy`, `omnibus`, `anthology`, `box set`) -> `batch` with no range
  9. nothing matched -> `chapter` with no number (`debug.matched === null`)
- A batch word next to a concrete unit also sets `isBatch`.

`server/parser/release.ts:refineForSeries` reconciles the series-agnostic parse with the series. First, content-type aware numbers (a number that is part of the series title never counts):

- **Comic series**: an issue `#N` (or `#N-M`) wins over a volume ("Batman Vol. 3 #125" is issue 125), and an unparsed title ending in a bare number before the year/parens is that issue ("Batman 125 (2022) (Digital)" is issue 125).
- **Chapter-granularity manga**: an unparsed title ending in ` - NNN` is that chapter ("[Group] Title - 080 [1080p]" is chapter 80).

Then, for a **volume-granularity** series an unparsed title (step 9) becomes a whole-series `batch`, with range `1..totalVolumes` when the total is known and the title is a plain title-only pack, and no range otherwise. A title that still carries a number the parser could not read ("Title 080", "Title 01-03", "Title Book 3") is a part of the series, not all of it, so it stays range-less (force-grab only); a number that belongs to the series title itself ("Mob Psycho 100") does not count. Chapter series keep the unparsed fallback.

### Title matching - `server/matcher/titles.ts:titleMatches`

Tokens are lowercased, accent-folded, split on non-alphanumerics, with stop words (`a`, `an`, `the`, `of`, `no`, `in`, `on`, `at`, `to`, `and`, `or`, `&`) dropped (`server/parser/tokens.ts:tokenize`). Edition qualifiers (`deluxe`, `omnibus`, `complete`, `kanzenban`, `retail`, `unabridged`...), file-format tokens (`cbz`, `epub`, `m4b`, `zip`...) numeric/unit tokens (`12`, `v01`, `c080`) and spelled-out unit words followed by a number (`Vol. 3`, `Volume 03`, `Ch. 80`, `Chapter 80`, `Issue 12`) are ignored on both sides; a unit word with no number after it ("Chapter Black") still counts as a title word (`tokensExcludingQualifiers`). Candidate titles are the English, romaji and native titles, each also with parenthetical segments stripped.

- **Manga and comic**: strict token-set equality against a candidate title, an extra search term, or a candidate title plus the author tokens. "Berserk" never matches "Berserk of Gluttony", but matches "Berserk v03", "Berserk Vol. 3" and "Berserk Chapter 80" alike.
- **Ebook, light novel, audiobook**: prefix anchoring. After dropping a leading run of author tokens, the series title must be the first tokens of the release title; a subtitle after it is fine, a longer different title that merely contains it is not. For ebooks with a known author, the author tokens must also appear in the release; audiobooks (whose names often lead with the narrator) and light novels (whose uploads rarely name the author) skip that check. Extra search terms match by containment.
  - **Single books** (at most one volume, or an unknown volume total for every type except light novels, whose totals are often missing) with a known author: the word right after the title must end it: a separator before it (`:`, `-`, a bracket or paren in the raw title), the author or narrator, `by`, a format/edition word, a short publisher name ending in press, books or publishing, or a bare subtitle of at least three words (scene names drop the colon). "Dune Messiah - Frank Herbert" therefore does not match "Dune", while "Dune - Frank Herbert", "Dune by Frank Herbert" and "Dune: Deluxe Edition" do.
  - **Book series siblings**: when the title belongs to a book series, a release that leads with a longer known title from that book series (another member in the library or a known entry, e.g. "Dune Messiah" for "Dune") is rejected; the known entry at the book's own position in the book series is the book itself and never counts (`server/matcher/sibling-titles.ts:siblingBookTitles`, passed by the poll, the per-series search and interactive search).

### Match gates - `server/matcher/index.ts:matchRelease`

In order, a release is rejected with a reason when:

1. it is permanently rejected (`rejected`) - set by a failed health check, a torrent's second stall, or inheritance from a rejected duplicate;
2. the title does not match (`title-mismatch`);
3. its content-type hint names a different family than the series (comic = manga/comic, prose = light novel/ebook, audio = audiobook) (`content-type-mismatch`); untagged releases pass;
4. the series is prose, the release is not tagged prose and it is larger than 120 MiB (likely an audiobook) (`content-type-mismatch`); the series is an audiobook, the release is not tagged audio and its reported size is under 20 MiB (likely a text file) (`content-type-mismatch`);
5. granularity conflicts: a volume series rejects a release with a concrete chapter number; a chapter series rejects a single-volume release (`granularity-mismatch`);
6. the parsed language is not in the profile's preferred languages (`language`);
7. its size is outside the profile's min/max MiB (`size`);
8. it has fewer seeders than the `minSeeders` floor (default 1; 0 disables) (`insufficient-seeders`);
9. its indexer category is on the adult-filter block list (default on, Nyaa `4_1`..`4_4`) (`adult-filter`).

Every rejection is logged at warn level with the reason.

### Scoring - `server/matcher/score.ts:scoreRelease`

`score = groupWeight + batchBonus + log10(seeders + 1) * seederMultiplier + trustedBonus + remakePenalty`, floored at 0:

- group weight: `max(0, groupTopWeight - index * groupStepDown)` for a group in the profile's preferred-groups list (case-insensitive), 0 otherwise;
- `batchBonus` when the profile prefers complete batches and the parse is a batch;
- `trustedBonus` / `remakePenalty` from Nyaa's trusted and remake flags.

Defaults (`server/db/settings/matcher.ts:DEFAULT_WEIGHTS`): group top 100, step down 10, batch 30, seeder multiplier 5, trusted 10, remake -15, min seeders 1.

### Replays - `server/matcher/replay.ts:replayMatcher`

`POST /api/settings/matcher/replays` creates a run with a weights + adult-filter snapshot and enqueues `release_match_replay` (drained every minute). The job re-parses and re-scores releases of series with releases in the window (90 days for automatic runs), re-runs `decideGrabs`, and writes one `release_match_replays` row per release that flipped or moved by at least 5 points. With "replay automatically on save" on, saving weights or the adult filter enqueues a run unless one is in progress (`server/auto-grab/maybe-auto-replay.ts`). Adopting a flipped row calls the grabber for that release.

## Data

- `releases`: one row per `(indexer_id, indexer_guid)` with `series_id`, `title`, `link`, `target_kind`, `target_low`, `target_high`, `group_name`, `language`, size, seeders/leechers, `published_at`, `score`, `trusted`, `remake`, plus `grab_failed_at`/`grab_attempts` (backoff) and `rejected_at`/`rejection_reason` (permanent). Re-discovery updates the row in place; a null score, trusted or remake keeps the stored value; rejection columns are never touched by an upsert.
- `quality_profiles`: `name`, `preferred_groups_json`, `preferred_languages_json` (default `["en"]`), `min_size_mb`, `max_size_mb`, `prefer_complete_batches`, `is_default`, plus a deprecated `prefer_originals` that nothing reads and the API does not expose. A single "Default" profile is seeded; when none is flagged default, the lowest id is.
- Settings: `matcher.scoring_weights`, `matcher.adult_filter`, `matcher.auto_replay_on_save`.
- `replay_runs`, `release_match_replays`.

## Content-type differences

|                   | Manga                            | Comic            | Light novel                         | Ebook                               | Audiobook                          |
| ----------------- | -------------------------------- | ---------------- | ----------------------------------- | ----------------------------------- | ---------------------------------- |
| Title rule        | exact token set                  | exact token set  | prefix + author                     | prefix + author                     | prefix, author optional            |
| Usual granularity | volume or chapter                | chapter (issues) | volume                              | volume                              | volume                             |
| Numbering parsed  | `v`, `Vol.`, `c`, `Ch.`, `第N巻` | `#N`, `#N-M`     | `Vol`/`v`                           | `Vol`/`v`, else whole-series batch  | `Vol`/`v`, else whole-series batch |
| Extra rejection   | prose/audio hint                 | prose/audio hint | comic/audio hint, >120 MiB untagged | comic/audio hint, >120 MiB untagged | comic/prose hint, <20 MiB untagged |

A single-book series (ebook, light novel or audiobook with `totalVolumes <= 1`) gets a further auto-grab guard against multi-book packs, see [auto-grab.md](auto-grab.md).

## Edge cases and invariants

- A rejected release stays rejected across re-discovery; the matcher returns `rejected` for it.
- The parser never guesses a number from bare digits; a title it cannot decode is a range-less chapter (chapter series) or a whole-series batch (volume series).
- Language is binary (`en`/`jp`); an untagged release counts as English.
- Size limits are applied in MiB on the indexer-reported size.
- Matching is per series: the same indexer GUID is stored once and belongs to the last series that matched it, unless it has a download that is not `failed` or `superseded`: then it keeps its series and target (title, link, size and seeders still refresh), so an in-flight or imported grab is never moved to another series by a poll or search.

## Related

- [auto-grab.md](auto-grab.md), [search-and-grab.md](search-and-grab.md), [indexers.md](indexers.md)
- `docs/api.md` - "Search", "Quality profiles"
