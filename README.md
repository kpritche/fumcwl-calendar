# First Church calendar

The calendar on fumcwl.org. Events, filters and highlights all come from Planning Center Calendar, so the only place anyone edits anything is Planning Center.

It has two parts:

- **The feed.** Twice an hour a GitHub Action reads Planning Center and publishes two small files to GitHub Pages: `feed.json` (what the page shows) and `calendar.ics` (what the Subscribe button points at).
- **The page.** One block of HTML pasted into a Squarespace Code Block. It fetches `feed.json` and draws the calendar. It loads nothing else and has no settings.

Nothing runs on church hardware. If GitHub stops updating the feed, the page keeps showing the last copy and, after three days, says it may be out of date.

## What you control in Planning Center

| To do this on the website | Do this in Planning Center Calendar |
|---|---|
| Show an event | Publish it to Church Center (the same switch as today) |
| Highlight an event, and keep it when "Show only special events" is on | Mark the event **Featured** |
| Decide what counts as special | Nothing to do: "Show only special events" hides any event PCO repeats (weekly, monthly, daily for a week or more) unless it is Featured |
| Put an event in "Coming up" | Mark a one-time event **Featured** |
| Add a filter section | Create a tag group; its tags become the chips once events use them |
| Rename a filter chip | Rename the calendar or tag |
| Make a calendar start switched on | Put `Shown by default on fumcwl.org` in the calendar's description. The default calendar is always on; every other calendar is in the filters, switched off |
| Give an event a card that opens | Write a description for it. Links, paragraphs and list items carry over; other formatting does not |
| Change "This Sunday" | Edit Sunday's events on the default calendar |

Only calendars and tags that have upcoming public events appear as filters. An event's description is published on the page and in the subscription file, so keep private notes and personal phone numbers out of it.

## Setting it up

1. **A Planning Center user that can only view Calendar.** Log in as that user, open <https://api.planningcenteronline.com/oauth/applications>, and create a Personal Access Token.
2. **Give the token to this repository.** Settings → Secrets and variables → Actions → New repository secret. Add `PCO_APP_ID` (the token's Application ID) and `PCO_SECRET` (its Secret).
3. **Turn on Pages.** Settings → Pages → Source: GitHub Actions.
4. **Run it once.** Actions → Publish calendar feed → Run workflow. `feed.json` should appear at `https://<owner>.github.io/<repo>/feed.json`.
5. **Paste the page.** Copy all of [`dist/calendar-block.html`](dist/calendar-block.html) into a Squarespace Code Block (HTML, "Display source" off). Squarespace does not run scripts while you are logged in and editing; open the page in a private window to see it.

If the repository moves, change `FEED_URL` in `widget/build.mjs`, run `bun run build`, and paste the new block.

## Working on it

```sh
bun install            # typescript, for checking only
bun run verify         # tests, type check, and rebuild dist/calendar-block.html
bun dev/serve.mjs      # then open http://localhost:4173/dev/preview.html
node dev/fixture-feed.mjs   # writes dev/fixture.json, a made-up church for the preview (?feed=/dev/fixture.json)
```

To preview with real events, build a feed into `dev/`:

```sh
PCO_APP_ID=... PCO_SECRET=... node feed/build-feed.mjs out && cp out/feed.json dev/feed.json
```

The preview takes `?w=390` to see the phone layout and `?now=2026-12-07T18:00:00Z` to move the clock.

| Path | What it holds |
|---|---|
| `feed/model.mjs` | The rules: which events are public, recurring, featured, shown by default |
| `feed/pco.mjs` | The Planning Center client. It can only read |
| `shared/dates.mjs` | Church-local dates, used by both sides |
| `widget/src/logic.mjs` | What the page shows for a given feed, filter choices and date |
| `widget/src/render.mjs`, `styles.css` | Drawing it |
| `test/` | The rules as tests, against a made-up church |

The feed runs on the Node that GitHub's runners already have, with no packages to install. A change to the page means rebuilding and pasting the block again; pushing to this repository never changes what the church site runs.

## When something is wrong

- **The page says it may be out of date.** Open the Actions tab. A red run names the cause; the usual one is an expired or deleted token.
- **A run fails with 401 or 403.** Make a new token as the view-only user and replace the two secrets.
- **The schedule stopped.** GitHub disables schedules on public repositories that go quiet for 60 days. The workflow makes one small commit a month to prevent that; if it happens anyway, press "Enable workflow" on the Actions tab.
- **An event is missing.** Check that it is published to Church Center and not canceled. The feed updates within about half an hour, and browsers may hold a copy for ten minutes more.
