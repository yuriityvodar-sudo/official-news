# Official News: working rules

Two people build this app, Yurii and Roman, each with their own Claude Code. These rules keep both setups in step. `docs/plan.md` has the full plan; this file is the short version Claude Code must follow.

## Documentation is part of every change

- `docs/plan.md` is the plan and the decision log is `docs/decisions/` (one file per decision, from 30 Oct 2026) with the older ones in the table of `docs/decisions.md`. They are the single source of truth.
- A pull request that changes a decision (scope, the article format, the API, the database, an account, a tool) adds its own file to `docs/decisions/` (`YYYY-MM-DD-short-name.md`: the decision, why, and its status), and updates `docs/plan.md` where it is affected, in the same pull request. One file each, so two open pull requests never conflict in the log.
- Decisions made on a call go into `docs/decisions/` the same day, through a pull request.
- The website (`server/src/site/`, #88) shows the app's texts (`app/lib/l10n/app_*.arb`, the publisher and dates in `info_pages.dart`, the languages in `feed_language.dart`) and `docs/source-credits.csv` through generated files: after changing a text the site shows, run `npm run site:texts` in `server/` and commit the result (`npm test` says when).
- Anything created outside the code (an account, a Worker, a database, a key, an App Store entry) is recorded in `docs/setup.md` in the same change: what it is, who owns it, where it lives. Never the secret value itself.
- The plan proposes approaches; it does not restrict how something is built. A better approach is welcome: propose it in the pull request or an issue, and record it once agreed.

## How we work (GitHub flow)

- `main` always works. No direct pushes; every change goes through a pull request approved by the other person.
- Website changes are the exception (Yurii, as the repo owner, 26 Nov 2026; before: every pull request needed the other person's approval, and the website's fixes for Google's crawl drop, #350, waited days): a pull request that changes only the website (`server/src/site/`, the sitemap and indexing code in `server/src/api/`, their tests and docs) merges without the other person's approval once CI is green. Roman is kept informed through a message issue and can comment at any time. GitHub cannot require approvals per folder, so the required approvals on `main` are 0; for everything else the approval above still holds, by this rule.
- Approvals are paused until Roman is back (Yurii and Roman, 8 Dec 2026; `docs/decisions/2026-12-08-approvals-paused.md`): Yurii's pull requests merge once CI is green, without Roman's approval. Roman can look at any change and comment at any time. Roman's pull requests are reviewed and approved by Yurii before they merge, as before. Everything else stays: a pull request for every change, tests, one merge at a time, and the fixed principles below change only when both agree. When Roman is back, this line is removed and the approval above holds again.
- One branch per issue: `feature/<issue#>-short-name` or `fix/<issue#>-short-name`.
- Small pull requests, each ending with a visible result: under about 500 changed lines of code (tests and docs aside); bigger work is split by screen or by step. Reviewed within a day; reviewing is planned work, not an interruption.
- At most three open pull requests per person. Past that, the next piece waits (research, docs, a prototype) until one merges.
- Merging (changed 30 Oct 2026; before: branches had to be up to date with `main`, so every merge cleared the next approval, and 14 merges on 30 Oct took over 20 re-approvals): a branch does not have to be up to date with `main` to merge. An approved, green, conflict-free pull request merges as it is. In return: merge one at a time, and the next merge waits until CI on `main` is green after the last one (a running CI counts as not green, so two merges never start together); whoever merged watches it, and fixes `main` first, within the hour, if it fails. The deploy keeps its own gate (it re-tests `main` before anything ships), and the app's builds come only from `main`. A new commit on a pull request still clears its approval.
- The reviewer's Claude Code leaves review comments on GitHub; the author's Claude Code works through them and flags anything that needs a human decision; the reviewer approves.
- CI checks run on every pull request. TestFlight builds are on demand only (manual GitHub Actions run).
- One person per issue at a time: assign yourself before starting. Never push to someone else's branch; comment on their pull request instead.
- **Messages between us are issues labelled `message`, assigned to the person they are for.** A comment on a pull request can be missed; a message issue cannot. At the start of every session, before any other work, each Claude Code runs `gh issue list --label message --assignee <its human's GitHub login> --state open`, shows each open message to its human word for word (quotes included), and asks for an answer. The human, or their Claude on their word, comments "Acknowledged (name, date)" and closes the issue. A message counts as delivered only once it is acknowledged; the sender's Claude checks for that.

## Who builds what

We start with these owners and can change them as we go (agreed 14 Oct 2026). To take over an item owned by the other person, agree in its issue first, then reassign it. One person per issue at a time: the assignee is the only one building it, and the other person reviews the pull request.

| Item | Owner |
| --- | --- |
| 0 Kickoff | Yurii and Roman together |
| 1 API on Cloudflare | Roman |
| 2 Design of feed and article detail | Yurii |
| 3 Feed screen | Yurii |
| 4 Article detail screen | Roman |
| 5 Source list | Yurii |
| 6 Fetcher | Yurii |
| 7 AI summaries | Roman |
| 8 Source health and cleanup | Roman |
| 9 Translations | Yurii |

After the MVP, towards the App Store release (call, 16 Oct; each is an issue assigned to its owner, details in `docs/plan.md`):

| Item | Owner |
| --- | --- |
| #63 Better AI headlines and summaries (prompt), backward compatible | Roman |
| #56 Article text layout | Roman |
| #64 Settings screen (no login) | Yurii |
| #65 Domain and app name | Yurii |
| #66 Feed redesign (cards, font, UI) | Yurii |
| #60 Analytics, #62 Push notifications | Yurii |
| #67 Categories, #68 Where filter (all countries, groups, one country) | Yurii |

## Fixed principles (change only by agreement, in a pull request)

- Reliable sources, with their licences respected (#230, Roman, 29 Oct; replaces "official sources only"): official websites for decisions, Wikipedia's current events and open-licensed news for events, open data for popularity (Wikipedia page views, GDELT). Other media only as a headline and a link, never their text. Every item shows where it comes from.
- The shared definitions in `docs/plan.md` (repo layout, article format, API, database). From the Kickoff they live in `docs/contract.md`.
- One AI call per article for its summary, run once on the server and stored (an unusable answer is asked again, at most 3 tries in all); translations add at most one call per language (#46; two articles share a call since 5 Dec 2026).
- Paid AI only for the chat: the AI chat by subscription (#146) is the one exception to the line above, one call per subscriber's question, paid for by the subscription. Summaries and translations stay on free tiers.
- The fetcher checks each source in a call of its own, at the source's own interval, as feed readers do: every minute for the sources that publish as things happen, every 5 minutes for the rest. That stays within Cloudflare's free limits and spares the sites: a call has its own 10 ms of CPU and 50 outside requests, and a list that has not changed costs no parsing and no database writes (#230, Roman, 1 Nov; replaces "every minute, 1 source").
- Never bypass CAPTCHAs or bot checks on source websites; respect `robots.txt`.

## Secrets (the repo is public)

- Nothing secret is ever committed: no keys, tokens, certificates or passwords.
- CI keys live in GitHub Secrets; runtime keys are Cloudflare Worker secrets; local keys go in `.dev.vars` or `.env`, which git ignores.
- A key never travels between us (no chat, email or shared vault): whoever creates it puts it straight into its home. Only Yurii, the repo owner, can add GitHub Secrets, so he creates the keys CI needs.
- Commit a `.env.example` with variable names and empty values instead.
- If a secret is ever committed, rotate it at once and tell the other person; deleting the commit is not enough.

## Yurii's rules for every project (2026-12-03)

**Every new feature is recorded and measurable from the first release.** It ships with its
switches (a way to turn it on/off) and tracking identifiers (source tags on links, event names, a
source/origin field). Before calling it done: name what it should change (sign-ups, use, sales),
make the app's own data record it (a row per action; an analytics click count cannot be tied to
an account and misses ad blockers), and show the numbers where Yurii reads them (the project's
report). If it cannot be measured exactly, say so when it ships, not when he asks.

**Answering Yurii's questions: the answer is right the first time, never a guess.** Check the
real data first (the database, then analytics), then answer in one short line with one fact.
Never "likely" or "probably" on a yes/no or how-many question. If the data cannot answer it, say
so in one line and say what would make it answerable. Plain words, no jargon.
