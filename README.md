# wctodo

A personal, single-user todo tracker: a web app (dark mode only), a CLI, ntfy reminders for todos
that are nearly due or overdue, and repeating todos.

There is no built-in authentication. The server listens on `127.0.0.1` and expects a reverse proxy in
front of it to terminate TLS and enforce mTLS. **Anything that can reach the server port directly has
full access.**

## Layout

pnpm workspace, Node 24, TypeScript:

| Package           | What                                                                                           |
| ----------------- | ---------------------------------------------------------------------------------------------- |
| `packages/shared` | Todo types, zod schemas, due-date logic. Bundled into the others, never built on its own.      |
| `packages/server` | Fastify API, SQLite (`better-sqlite3`), notification scheduler. Also serves the built web app. |
| `packages/web`    | React + Vite single-page app.                                                                  |
| `packages/cli`    | `wctodo` command-line client.                                                                  |

The server and CLI are bundled with esbuild into single files. That's why the server's only runtime
`dependency` is `better-sqlite3` (a native module) and everything else is a `devDependency`.

## Development

```sh
pnpm install
cp .env.example .env      # optional; set NTFY_TOPIC to get notifications
pnpm dev                  # API on :8080 (watch mode) + Vite on :5173 (proxies /api)
```

Open http://127.0.0.1:5173. Use the CLI against the dev server without mTLS:

```sh
pnpm cli ls
pnpm cli add Buy milk --due tomorrow
```

Other scripts: `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm format`, `pnpm build`, `pnpm start`
(runs the built server, which serves `packages/web/dist`).

## Todos

| Field             | Notes                                                                                      |
| ----------------- | ------------------------------------------------------------------------------------------ |
| id                | Integer, used by the CLI.                                                                  |
| title             | Required, up to 200 characters.                                                            |
| detail            | Optional plain text.                                                                       |
| dueAt             | Optional date and time, stored in UTC.                                                     |
| priority          | `critical`, `high`, `medium` (default), `low`.                                             |
| position          | Manual "do next" order of open todos (1 = next). New todos go to the end.                  |
| notifyBeforeHours | Optional override: start notifying this long before due.                                   |
| notifyEveryHours  | Optional override: repeat interval while due soon or overdue. `0` turns notifications off. |
| repeat            | Optional repeat rule, see [Repeating todos](#repeating-todos). Requires a due date.        |
| completedAt       | Set when completed. Completed todos drop out of the order; reopening puts them last.       |

The web app and `wctodo ls` show overdue todos first, in their "do next" order, followed by the rest.
Repeating todos that aren't due soon (see [Notifications](#notifications)) are listed separately,
soonest first: on the web app's Repeating tab, and in a second table below the main one in
`wctodo ls`. They move back into the main list once they're due soon. This only changes what
you see. Positions stay the same, and the API still returns todos by position.

## Repeating todos

A todo can repeat on a fixed schedule ("take out the trash every Sunday") or a set time after you
complete it ("change the filter 30 days after"). Completing a repeating todo keeps the same todo
open, moves it to its next due date and to the end of the open order, and resets its notification
cycle. Nothing is added to Completed. If the next occurrence isn't due soon, you'll find it under
Repeating. The CLI's `skip` command also advances the next due date.

A rule is stored as:

```json
{ "unit": "week", "interval": 1, "weekdays": [0], "from": "schedule", "tz": "Australia/Sydney" }
```

- `unit` is `day`, `week`, `month` or `year`, repeated every `interval` units (default 1).
- `weekdays` (weekly schedules only, 0 = Sunday) picks the days. Without it, a weekly todo repeats on
  its due date's weekday. Multi-week intervals count weeks starting on Monday.
- `from` is `schedule` (default): dates are counted from the due date, and occurrences you've missed are
  skipped rather than piled up. Completing early moves to the occurrence after the current one. With
  `completion`, the next due date is `interval` units after the day you complete it, at the same time
  of day.
- `tz` is the IANA time zone the schedule runs in, so 09:00 stays 09:00 across DST changes. The CLI and
  web app use their local zone.

Monthly and yearly schedules count from the date the series started, so a todo due on the 31st falls on
the 30th or 28th in shorter months and comes back to the 31st after. Setting a todo's due date or rule
by hand starts the series again from that due date. A repeating todo created without a due date starts
at the next 09:00 on a matching day.

## Notifications

When `NTFY_TOPIC` is set, the server checks open todos with a due date every `NOTIFY_CHECK_SECONDS` and
publishes to ntfy:

- **Due soon:** once a todo is within `notifyBeforeHours` of its due date (default
  `NOTIFY_BEFORE_HOURS`, 24h).
- **Overdue:** on the first check after the due date passes, at a higher ntfy priority.
- **Repeats:** every `notifyEveryHours` (default `NOTIFY_EVERY_HOURS`, 4h) for as long as the todo
  stays due soon or overdue.

ntfy priority follows the todo priority (critical 5, high 4, medium 3, low 2) and goes up by one when
overdue. Changing a todo's due date starts a fresh cycle. If ntfy can't be reached, the notification
is retried on the next check. If `PUBLIC_URL` is set, tapping a notification opens that todo in the web
app.

**Quiet hours:** No ntfy notifications are sent from 10 p.m. until 7 a.m. Pacific time
(`America/Los_Angeles`, including daylight saving time), regardless of the server's `TZ`. On the
first check at or after 7 a.m., the server sends reminders that are still due based on each todo's
current state. It does not replay missed overnight reminders.

To check your ntfy setup, run `wctodo notify-test` outside quiet hours.

## Server configuration

Set these as environment variables. A `.env` file is read by `pnpm dev`, `pnpm start` and docker
compose. See [`.env.example`](.env.example).

| Variable               | Default             | Notes                                                                                  |
| ---------------------- | ------------------- | -------------------------------------------------------------------------------------- |
| `HOST`                 | `127.0.0.1`         | Docker uses `0.0.0.0` inside the container.                                            |
| `PORT`                 | `8080`              |                                                                                        |
| `DB_PATH`              | `./data/wctodo.db`  | Relative to `packages/server` under `pnpm dev`/`start`. Docker uses `/data/wctodo.db`. |
| `WEB_DIST`             | `packages/web/dist` | Built web app to serve.                                                                |
| `TZ`                   | system              | Used to format due dates in notifications.                                             |
| `NTFY_URL`             | `https://ntfy.sh`   |                                                                                        |
| `NTFY_TOPIC`           | —                   | Notifications are off unless set.                                                      |
| `NTFY_TOKEN`           | —                   | Sent as `Authorization: Bearer …`.                                                     |
| `NOTIFY_BEFORE_HOURS`  | `24`                |                                                                                        |
| `NOTIFY_EVERY_HOURS`   | `4`                 | `0` disables notifications by default.                                                 |
| `NOTIFY_CHECK_SECONDS` | `60`                |                                                                                        |
| `PUBLIC_URL`           | —                   | e.g. `https://todo.example.com`, for notification links.                               |
| `LOG_LEVEL`            | `info`              |                                                                                        |

## CLI

Install the bundled CLI to `~/.local/bin/wctodo` (or `$WCTODO_BIN_DIR`):

```sh
pnpm cli:install
```

Configure it in `~/.config/wctodo/config.json` (or `$WCTODO_CONFIG`):

```json
{
  "url": "https://todo.example.com",
  "cert": "~/.config/wctodo/client.crt",
  "key": "~/.config/wctodo/client.key",
  "ca": "~/.config/wctodo/ca.crt"
}
```

Each setting can also come from a flag (`--url`, `--cert`, `--key`, `--ca`) or an environment variable
(`WCTODO_URL`, `WCTODO_CERT`, …). Flags take precedence over environment variables, which take
precedence over the file. With a cert and key configured, every request uses mTLS. Without them the
CLI makes plain requests, which is what you want for local development. `ca` is optional and only
needed if the server certificate isn't signed by a public CA. The default URL is
`http://127.0.0.1:8080`.

```sh
wctodo ls                                   # open todos, overdue first, then repeating ones not due soon
                                            # (-c completed, -a all, --json)
wctodo add Pay rent --due "fri 17:00" -p high -d "Transfer to landlord"
wctodo add Call the bank --at 1             # insert at the top
wctodo add Take out the trash -r sun        # repeats every Sunday, first due next Sunday 09:00
wctodo add Change filter -r "every 30 days after done" --due +30d
wctodo show 3
wctodo edit 3 --due none --every 1 -p critical
wctodo edit 3 --before default              # back to the server default
wctodo edit 3 --repeat none                 # stop repeating
wctodo done 3 4                             # repeating todos move on to their next due date
wctodo skip 3                               # also move a repeating todo to its next due date
wctodo reopen 3
wctodo move 5 top                           # or a position number, or "bottom"
wctodo rm 3                                 # asks first; -y to skip
wctodo notify-test
wctodo config                               # show effective settings
```

Due dates accept `2026-11-20`, `"2026-11-20 14:30"`, `today`, `tomorrow`, weekday names (`fri`,
`"monday 9:30"`), relative offsets (`+30m`, `+4h`, `+3d`, `+1w`), full ISO timestamps, or `none`.
A date with no time means 09:00 local time.

Repeat rules (`-r`/`--repeat`) accept `daily`, `weekly`, `fortnightly`, `monthly`, `yearly`, weekdays
(`sun`, `"mon,thu"`, `weekdays`, `weekends`), `"every 3 days"`, `"every other week"`,
`"every 2 weeks on sat"`, an `after done` suffix to count from completion, or `none`. `ls` marks
repeating todos with ↻.

## Docker

```sh
docker compose up -d --build
```

The compose file publishes the port on the host's loopback only (`127.0.0.1:8080`, or set
`WCTODO_PORT`) and keeps the database on the `wctodo-data` volume. It reads `.env` if present, but
always uses `HOST`, `PORT` and `DB_PATH` values that suit the container. The image runs as the
non-root `node` user and has a healthcheck on `/api/health`.

## API

All endpoints are JSON under `/api`.

| Method & path                  | Body / query                                                                                       |
| ------------------------------ | -------------------------------------------------------------------------------------------------- |
| `GET /api/health`              |                                                                                                    |
| `GET /api/settings`            | Server notification defaults and whether ntfy is configured.                                       |
| `GET /api/todos`               | `?status=open` (default, ordered by position) \| `completed` \| `all`                              |
| `POST /api/todos`              | `{ title, detail?, dueAt?, priority?, notifyBeforeHours?, notifyEveryHours?, repeat?, position? }` |
| `GET /api/todos/:id`           |                                                                                                    |
| `PATCH /api/todos/:id`         | Any of the create fields except `position`; `null` clears optional fields.                         |
| `DELETE /api/todos/:id`        |                                                                                                    |
| `POST /api/todos/:id/complete` |                                                                                                    |
| `POST /api/todos/:id/reopen`   |                                                                                                    |
| `POST /api/todos/:id/skip`     | Repeating todos only: move on to the next due date.                                                |
| `POST /api/todos/:id/move`     | `{ position }`, 1-based and clamped to the list.                                                   |
| `POST /api/notifications/test` | Sends a test notification outside quiet hours.                                                     |

`dueAt` must be an ISO 8601 timestamp with a timezone offset or `Z`. Completing a repeating todo
returns it with its next due date, still open and without creating a completed copy. Validation
errors return `400` with a readable `message`.
