# Worker

The worker runs background jobs with [Bull](https://github.com/OptimalBits/bull)
on Redis (`src/index.js`). The main job is the YouTube automation in
`src/automate.js`, which keeps each channel's current livestream up to date.

## YouTube automation

Once a minute, for every channel set to automate from YouTube:

1. **Pass 1:** load the channels.
2. **Pass 2:** find each channel's current or upcoming stream (a video ID) from
   its YouTube `/live` page. This is the only step that downloads a web page.
3. **Pass 3:** ask the YouTube Data API for details of those videos (one batched
   `videos.list` request, so it is cheap).
4. **Pass 4:** set or clear each channel's `activeStream`. Nothing live is a
   valid result and clears a stale stream. A channel whose status could not be
   determined (an error, an unreadable page) is left unchanged.
5. **Pass 5:** refresh up to 50 older YouTube recordings from the API.

## Polling and bandwidth

The strategy: use the cheap API call often and the expensive page download
rarely.

- **Whether a known stream is live right now** comes from the YouTube Data API
  (Pass 3). It runs every minute and costs about one quota unit per call.
- **Which stream a channel has** (including scheduled ones, which appear days
  ahead) comes from the channel's `/live` page (Pass 2). That page is large,
  about 320 KB compressed (1.3 MB uncompressed), so each channel's answer is
  remembered in memory for `LIVE_LOOKUP_CACHE_SECONDS` (default 300, so 5
  minutes). Errors are never cached, so a failed lookup is retried on the next
  run.

Measured in December 2026, with 7 channels:

| Pass 2 approach                    | Per page, compressed | Per day (1 request/min/channel) |
| ---------------------------------- | -------------------- | ------------------------------- |
| Old embed page (no longer works)   | ~65 KB               | ~0.65 GB                        |
| `/live` page, no cache             | ~320 KB              | ~3.2 GB                         |
| `/live` page, 5 minute cache (now) | ~320 KB              | ~0.65 GB                        |

The cost of the cache is freshness: a stream that nobody scheduled in advance can
be noticed up to `LIVE_LOOKUP_CACHE_SECONDS` late. A stream that is already
known (the usual case) is unaffected, because its live status is refreshed
every minute by the API. Raise the value to save more bandwidth, lower it for
faster detection, or set it to `0` to look up on every run.

Incoming traffic is generally not billed by Digital Ocean, but CPU use (the
page is parsed on every download) and the chance of YouTube throttling or
blocking the server both argue for keeping requests low, so keep that in mind
before shortening the interval or adding channels.

In development, set `LIVE_LOOKUP_CACHE_SECONDS` in `.env`. In production it is
passed through `server/docker-compose.yml` with a default of 300.

## Why the `/live` page

Pass 2 used to read the `<link rel="canonical">` tag from
`https://www.youtube.com/embed/live_stream?channel=<id>`. YouTube stopped
serving that tag there (the page returns HTTP 200 with no canonical link, even
for a channel that is live), and the old code treated "no tag" as "not live".
Nothing looked broken, and no stream was detected from about October 2025
until it was noticed in December 2026.

It now reads `https://www.youtube.com/channel/<id>/live`. Its canonical link is:

- a `watch?v=<id>` URL when the channel has a live or upcoming stream,
- the channel's own URL when it has neither.

This was checked in December 2026 against a live stream, an upcoming
scheduled stream and a channel with no stream.

Alternatives that were considered:

| Option                                | Why not                                                                                                                                                                                          |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Download only the start of the page   | The canonical link is about 65% of the way into the page, so little is saved.                                                                                                                    |
| YouTube search API (`eventType=live`) | Costs 100 quota units per call against a default 10,000 a day, which is far too few for a once-a-minute check.                                                                                   |
| Channel RSS feed plus `videos.list`   | Very light (2-3 KB per channel) and it did list upcoming streams, but it needs roughly 4,300 extra quota units a day and its delay in showing new streams is unverified. A candidate to revisit. |

### When YouTube changes the page again

The lookup is deliberately strict. A page with no canonical link, or one that is
neither a watch nor a channel URL (a consent page, a bot check, a layout change)
makes it throw instead of answering "not live". The channel is then marked
unknown and its current `activeStream` is left alone, and the worker log shows
`No canonical link found` or `Unexpected canonical link` once a lookup is retried.
Repeated lines like that mean the page changed. Check it by hand from the
server:

```sh
curl -sL -A "Mozilla/5.0" https://www.youtube.com/channel/<id>/live \
  | grep -o '<link rel="canonical"[^>]*>'
```

## Tests

`tests/fixtures` holds recorded pages and API responses, see
[tests/README.md](tests/README.md). To re-record a fixture, delete it and run
the tests with any non-empty `YOUTUBE_API_KEY` set; the download step needs one
even for web pages.

## Memory

The production droplet has 2 GB of RAM in total, shared with every other
service. Parsing one of YouTube's `/live` pages (about 1.3 MB of HTML) builds a
large DOM, which is the worker's biggest memory use. Measured with a real page
parsed 40 times in a loop:

| Setup | Peak RSS |
|---|---|
| Old: Node 14, cheerio rc.5 | about 440 MB |
| Node 24, cheerio 1.x, no cap | about 540 MB (the heap grows to fill the host) |
| Node 24, `--max-old-space-size=192` (what the image uses) | about 350 MB |

A longer simulation of the real workload (7 channels in sequence, the page
round-tripped through Redis like the cache does, 420 parses) under the 192 MB
cap peaked at about 148 MB of live heap and 342 MB RSS with no crash. It also
survived at 128 MB, so 192 MB leaves a margin.

So the Dockerfile sets `NODE_OPTIONS=--max-old-space-size=192`. If the worker
ever crashes with "JavaScript heap out of memory", raise that value rather than
removing it. A cheaper long-term option is to find the canonical link with a
regex instead of building a DOM for the whole page (it would cut the peak to a
few tens of MB), at the cost of being less tolerant of markup changes.

## Backfilling recordings

Recordings are only created when the worker sees a stream, so any period when
detection was down (for example Oct 2025 to Dec 2026) has no recordings.
`src/backfill.js` fills the gap from each channel's YouTube uploads playlist:
it keeps finished livestreams that started in the last N days, skips videos
that already have a recording (matched by video ID), and inserts the rest with
the same values the worker uses. Pass 5 keeps them up to date afterwards.

It is a dry run unless `--apply` is given. On the server:

```
cd /opt/pujas.live/server
docker-compose exec worker node build/backfill.js --days 28
docker-compose exec worker node build/backfill.js --days 28 --apply
```

Options: `--days N` (default 28), `--per-channel M` (newest M streams per
channel, default 10, which is what a channel page shows). It is safe to run
twice. It costs about 2 to 4 YouTube API quota units per channel. Output goes to
the terminal; only a summary line is written to the worker log. To undo a run,
delete the recordings it printed as created.

## Backlog

- **Back off on repeated failures.** Lookup errors are not cached, so if
  YouTube serves a consent page, a bot check or a 429, the worker retries every
  channel every minute (about 3.2 GB/day inbound and a log line per channel per
  minute) and can get the server's IP blocked sooner. Add per-channel
  exponential backoff (for example 1, 2, 4 ... up to 30 minutes), reset on
  success, and log once when backing off instead of every minute.
- **Canary for YouTube page changes.** A daily GitHub Actions job that fetches a
  known channel's `/live` page and fails if there is no canonical link, so a
  YouTube change is noticed without watching the site.
- **Better error email.** `errorcheck.js` only links log files; include the
  matching error lines.
