<p align="center">
  <img src="cmd/telemetry/public/static/img/logo.png" width="128" height="128" alt="Community Scripts">
</p>

# services

Backend services for [ProxmoxVE](https://github.com/community-scripts/ProxmoxVE) and
[DevScripts](https://github.com/community-scripts/DevScripts), in one Go module:

| Service | Path | What it does |
| --- | --- | --- |
| **Telemetry** | `cmd/telemetry` | Collects anonymous install telemetry from the bash scripts and serves the public dashboard |
| **Discord bot** | `cmd/discord` | Turns a Discord support thread into a GitHub issue on a moderator's command |

Each builds its own binary and its own image; they share nothing but the module.

## Brand assets

The approved CS Amber mark is shared by all three telemetry dashboard views and
their favicons. The editable [SVG master](cmd/telemetry/public/static/img/logo.svg)
and its 512px [PNG avatar](cmd/telemetry/public/static/img/logo.png) are embedded
in the telemetry binary. Brand images bypass the monochrome SVG icon inliner
to preserve the approved colors and mask. Versioned asset URLs invalidate old
browser caches after deployment.

```bash
go build ./cmd/telemetry
go build ./cmd/discord
go test ./...
```

---

## Telemetry — overview

This service acts as a telemetry ingestion layer between the bash installation scripts and a ClickHouse backend. When users run scripts from the ProxmoxVE/DevScripts repositories, optional anonymous usage data is sent here for aggregation and analysis.

**What gets collected:**

- Script name and installation status (success/failed)
- Container/VM type and resource allocation (CPU, RAM, disk)
- OS type and version
- Proxmox VE version
- Anonymous session ID (randomly generated UUID)

**What is NOT collected:**

- IP addresses (not logged, not stored)
- Hostnames or domain names
- User credentials or personal information
- Hardware identifiers (MAC addresses, serial numbers)
- Network configuration or internal IPs
- Any data that could identify a person or system

**What this enables:**

- Understanding which scripts are most popular
- Identifying scripts with high failure rates
- Tracking resource allocation trends
- Improving script quality based on real-world data

## Features

- **Telemetry Ingestion** - Receives and validates telemetry data from bash scripts
- **ClickHouse Storage** - Stores and aggregates records in ClickHouse
- **Rate Limiting** - Configurable per-IP rate limiting to prevent abuse
- **Caching** - In-memory or Redis-backed caching support
- **Email Alerts** - SMTP-based alerts when failure rates exceed thresholds
- **Dashboard** - Built-in HTML dashboard for telemetry visualization

## Architecture

```mermaid
flowchart LR
    A[Bash Scripts<br>ProxmoxVE/VED] --> B[Telemetry Service]
    B --> C[(ClickHouse)]
    B --> D[Dashboard]
```

## Dashboard

The dashboards are public at `https://telemetry.community-scripts.org/`:

- **`/`** (alias `/dashboard`): runs, success rate, failed, aborted and no-result
  counts, top causes, the highest failure rates, the installation log with a
  record dialog per run, top applications and a platform, type and OS breakdown.
- **`/error-analysis`**: failed runs grouped by cause, applications with errors,
  exit codes and failures over time. Every filter, open cause and app is in the
  URL; causes and apps copy as Markdown and the view exports as JSON.
- **`/script-analysis`**: per-script runs, failure rate, failing now and last failure; a script opens its runs over time, causes and recent runs.
- **`/apidocs`**: the JSON endpoints behind these pages with their filters. Not in the navigation; the error page links to it.

Every figure counts **runs**, not telemetry events. A run is all rows that share
an `execution_id` (the `random_id` for clients that send none). Its outcome is
its result: `success`, `failed`, `aborted` (cancelled or declined),
`unknown` (no result: it stopped reporting and the cleanup marked it after
`CLEANUP_STUCK_HOURS`) or `in_progress`. Its metadata is merged across its rows.
Failure rates are failed / (success + failed). Rates leave out tools (`pve`),
add-ons and `tool` runs unless the `type` filter names them.

## Project Structure

```
cmd/telemetry/
  service.go        # HTTP handlers, rate limiting
  clickhouse.go     # Storage, schema and cleanup queries
  runs.go           # The run model and the install log query
  runstats.go       # Breakdowns, causes and per-app errors
  runpages.go       # Dashboard, error and script page data
  runapi.go         # Filter parsing and cached JSON responses
  cache.go          # In-memory and Redis caching
  alerts.go         # SMTP alert system
  dashboard.go      # Shared dashboard data types
  public/           # Dashboard templates and assets (go:embed)
cmd/discord/
  main.go           # Session, command registration, interaction handling
  thread.go         # Thread reader and issue renderer
  store.go          # PocketBase client
  github.go         # GitHub App auth, issues, comments, locks
  webhook.go        # HTTP listener for GitHub webhooks
  lifecycle.go      # Testing thread lifecycle driven by issue events
  script.go         # Script resolution from the issue form
  sync.go           # Message mirroring in both directions, /sync command
  reconcile.go      # Startup pass: rows and mirroring for pre-existing threads
Dockerfile          # Telemetry image
Dockerfile.discord  # Discord bot image
entrypoint.sh       # Telemetry container entrypoint
go.mod              # Go module definition
```

`public/` and `testdata/` live beside the telemetry sources rather than at the
repository root because `//go:embed` cannot reach into a parent directory.

## Related Projects

- [ProxmoxVE](https://github.com/community-scripts/ProxmoxVE) - Proxmox VE Helper Scripts
- [DevScripts](https://github.com/community-scripts/DevScripts) - Scripts in development and testing

## API Endpoints

| Endpoint                    | Method | Description                                                  |
| --------------------------- | ------ | ------------------------------------------------------------ |
| `/`                         | GET    | HTML dashboard UI                                            |
| `/dashboard`                | GET    | Compatibility alias for the dashboard UI                     |
| `/error-analysis`           | GET    | Error analysis UI                                            |
| `/script-analysis`          | GET    | Script analysis UI                                           |
| `/apidocs`                  | GET    | API reference for the endpoints below                        |
| `/telemetry`                | POST   | Receive telemetry data from scripts                          |
| `/healthz`                  | GET    | Health check endpoint                                        |
| `/api/dashboard`            | GET    | Dashboard data as JSON                                       |
| `/api/records`              | GET    | Runs for the installation log, one record per run            |
| `/api/errors`               | GET    | Everything on the error analysis page                        |
| `/api/causes`               | GET    | Failed runs grouped by cause                                 |
| `/api/app-errors`           | GET    | Applications with failures                                   |
| `/api/scripts`              | GET    | Script analysis data                                         |
| `/api/script-detail`        | GET    | One script's runs over time, causes and recent runs (`app`)  |
| `/api/repo-slugs`           | GET    | owner/repo values for the repository filter                  |
| `/api/exit-codes`           | GET    | Exit-code reference data                                     |
| `/metrics`                  | GET    | Prometheus-style metrics output                              |
| `/api/admin/migrate-script` | POST   | Moves promoted scripts' history from DevScripts to ProxmoxVE |

The run endpoints share these filters: `days` (1 to 365), `repo` (`ProxmoxVE`,
`DevScripts`, `external`), `slug` (owner/repo), `platform` (`pve`, `incus`),
`type` (`lxc`, `vm`, `turnkey`, `pve`, `addon`, `tool`, `install` for LXC and VM,
`all`) and `app` (exact name). Unknown values answer 400 with the accepted ones.

- `/api/records` also takes `status` (`success`, `failed`, `aborted`, `unknown`,
  `in_progress`, or a stage: `installing`, `validation`, `configuring`), `cause`
  (a cause `key`), `message` (exact error message), `exit_code`, `category`,
  `origin` (`environment`, `input`, `script`),
  `execution_id`, `random_id`, `search` (part of the app name), `os`, `page`,
  `limit` (up to 100) and `sort` (`created`, `nsapp`, `status`, `os_type`,
  `type`, `method`, `exit_code`, `duration`; prefix `-` for descending). `type`
  defaults to `all`. Each record carries the merged run metadata plus
  `started_at`, `finished_at`, `duration`, `last_stage`, `last_stage_at`,
  `stages` (each with the seconds spent in it), `reason` (`no result`), `cause`,
  `cause_kind` and `exit_description`.
- `/api/causes` groups failed runs by `error_message`, else the failing command,
  else the exit code (`kind` says which). Each cause has `failures`, `apps`,
  `top_apps`, `setups` (distinct CPU, GPU, RAM speed, PVE and kernel
  combinations), `first_seen`, `last_seen`, `last_24h`, `prev_24h`, `trend` and up
  to three `examples` (execution IDs). `examples=full` adds `example_runs`;
  `limit` goes up to 200.
- `error_origin` says whose failure a run was: `environment` (the host or its
  network), `input` (a missing or refused setting) or `script` (the script or its
  upstream). The engine sends it; for older runs it follows from exit code and
  trace, and what is not certain counts as `script`. Summaries and apps carry
  `failed_environment`, `failed_input`, `failed_script` and `script_failure_rate`
  next to `failure_rate`. `environment_heavy` marks an app that fails on the
  environment three times as often as the others, which points back at the script.
- `/api/app-errors` lists apps with a failure: runs per outcome, `failure_rate`,
  `setups_failed`, `top_cause`, `last_failure`, `last_success` and `failing_now`
  (last failure newer than the last success). `limit` goes up to 500.

Without `Authorization: Bearer` and either `$TELEMETRY_ADMIN_TOKEN` or `$TELEMETRY_TRACE_PASSWORD`
the run endpoints leave out `error`, `failed_command`, `error_message` and `error_step` (records
carry `traces_withheld`), every cause is its exit code and `message` is ignored; any other
`Authorization` header answers 403. `/api/*` and `/metrics` take `READ_RATE_LIMIT_RPM`
requests a minute per client IP (default 300, 0 turns it off); the admin token is exempt.

`TELEMETRY_TRACE_PASSWORD` is the one to hand to contributors: it shows the failure text and
lets its holder open a GitHub issue from it (see below), it stays rate-limited and `/api/admin/*`
refuses it. The dashboard asks for
it where a trace is withheld and keeps it for the browser tab. Unset, only the admin token
shows traces. Use a long random value, for example `openssl rand -base64 32`; ASCII only, as it
travels in a header.

`POST /api/github/create-issue` takes `{"title": "...", "body": "...", "labels": ["bug"]}` and opens
an issue in `GITHUB_OWNER/GITHUB_REPO` with `GITHUB_TOKEN`. It accepts the admin token or the trace
password as `Authorization: Bearer`, or `ADMIN_PASSWORD` as `password` in the body. The `telemetry`
label is always set. An open issue with that label and the same title answers 409 with its
`issue_url` instead of a second issue, and at most 10 issues are created an hour. The pages offer
it on a failed run and on an app or cause once the trace password is entered; the text is shown
for editing first, because the issue makes it public.

`/api/admin/migrate-script` takes `{"slugs": ["vane"], "from": "DevScripts", "to": "ProxmoxVE"}` with
`Authorization: Bearer $TELEMETRY_ADMIN_TOKEN` and answers `{"moved": n, "slugs": [...], "days": n}`.
It returns 403 while `TELEMETRY_ADMIN_TOKEN` is unset, and a second call moves nothing.

Operational endpoints also exist for alerts and cleanup workflows, including `/api/alerts`,
`/api/cleanup/status` (runs still running, stalled past the cutoff and marked no result in
the last 24 h) and `POST /api/cleanup/run`.

## Privacy & Compliance

This service is designed with privacy in mind and is **GDPR/DSGVO compliant**:

- ✅ **No personal data** - Only anonymous technical metrics are collected
- ✅ **No IP logging** - Request logging is disabled by default, IPs are never stored
- ✅ **Transparent** - All collected fields are documented and the code is open source
- ✅ **No tracking** - Session IDs are randomly generated and cannot be linked to users
- ✅ **No third parties** - Data is only stored in our self-hosted PocketBase instance

For full details, see:

- **[Privacy & Telemetry Documentation](docs/PRIVACY.md)** — What we collect, how, and why
- **[Records of Processing Activities (ROPA)](docs/ROPA.md)** — GDPR Art. 30
- **[Technical & Organizational Measures (TOMS)](docs/TOMS.md)** — GDPR Art. 32

---

## Discord bot

Links Discord threads to GitHub issues in both directions:

- **Support threads → issues.** Right-click any message in a thread or forum post →
  **Apps → Create GitHub Issue**. The thread is copied across verbatim — authors,
  timestamps, message order — so nothing is summarised away or has to be retyped.
  The reply is ephemeral; the issue link is posted once into the thread.
- **Testing thread lifecycle.** When a DevScripts issue gets the `Ready For Testing`
  label, the bot opens a forum post with the test command and keeps it in step with
  the issue until the issue closes.
- **Live mirroring.** A thread with mirroring on posts its messages to the issue, and
  the issue's comments come back into the thread.

### Support threads

- **Moderator only.** The command is hidden from members without *Manage Messages*, but
  that is cosmetic — the binding check runs server-side against
  `discord_config.allowed_role_ids`.
- **One issue per thread**, enforced by a unique index on `discord_issues.thread_id`.
  Running it again on the same thread refreshes that issue's body instead of
  opening a second one, so a conversation that carried on after the export ends
  up in the issue. Title and labels are left alone, since both may have been
  corrected on GitHub.
- **Images are linked, not rehosted.** Discord attachment URLs are signed and expire
  after roughly 24 hours, so every attachment also carries a permanent link to its
  message, and the issue header links the thread.
- **Long threads are truncated** below GitHub's 65536-character body limit, with a
  pointer back to Discord.

A modal opens first with five optional fields -- script name, OS and version,
Proxmox version, a short summary, and notes. Whatever the helper fills in becomes
a small table above the thread; blanks are left out. Five is Discord's limit for
a modal, so the fields cover what a thread rarely states in a structured way, not
the whole bug template.

Images are copied into the `issue_attachments` collection and embedded from
there, because Discord's attachment links are signed and expire after about a
day. Other files stay as links, so logs and archives do not fill the database.

### Testing threads

The `issues` webhook of the dev repository (`discord_config.dev_repo`) drives the
lifecycle:

| Issue event | Thread |
| --- | --- |
| `Ready For Testing` added | Forum post "Wanted Tester for …" named after the issue in `testing_channel_id`, tagged *Testing*, with the install command, default credentials and notes from the script's json. The same text plus the thread link is commented on the issue. A second time, the existing post is reopened with a "testing resumed" notice. |
| `Ready For Testing` removed | "Testing paused" notice with the last human comment, tag *On Hold*. Skipped when `deferred` or a migration label is on the issue, those modes own the message. |
| `deferred` added | Notice, thread locked and archived, tag *Deferred*; the issue is commented and locked. |
| `Started Migration To ProxmoxVE` added | Migration notice with the PR, thread locked and archived, tag *Migrating*, mirroring off. |
| Issue closed | Thread deleted. |

The script path comes from the issue form (*Name of the Script*, *Script Type*,
*Script path*, *Where does it run?*) and is checked on `main` before anything is
posted; a missing file gets a warning comment instead of a thread. Label changes
made with a workflow's `GITHUB_TOKEN` reach the bot too, since App webhooks are
not subject to the no-recursion rule for Actions.

Threads the former GitHub Action created get their row at startup: the bot walks
the open issues of `dev_repo`, follows the `<!-- discord-thread-id -->` marker in
the comments, records the thread and turns mirroring on with a pinned notice.
Nothing has to be run by hand.

### Mirroring

- Testing threads are always mirrored while they are open for testing; the opening
  post says so and `/sync` refuses on them. A support thread is mirrored from the
  moment **Create GitHub Issue** links it, with a pinned notice; a moderator can
  stop that with `/sync off` and resume with `/sync on`.
- Discord messages are collected per thread for `SYNC_BATCH_SECONDS` and posted as
  one issue comment, one quoted block per message with author and time. Images go
  through `issue_attachments`; other files stay links. Editing or deleting a
  message rebuilds that comment; deleting the last one deletes the comment.
- Issue comments are posted into the thread as `**login** on GitHub`, split at
  2000 characters, HTML comments stripped, mentions never resolved. Edits and
  deletions follow.
- Nothing loops: the bot ignores its own Discord messages and comments made by its
  own GitHub App. Redelivered webhooks are dropped through the `discord_sync` rows.
- While a thread is mirrored, **Create GitHub Issue** refuses to refresh the issue
  body, since the comments already carry the conversation.

### Setup

1. *Discord application* — enable the **Message Content** intent, invite with the `bot`
   and `applications.commands` scopes, grant **Read Message History**, **Send
   Messages**, **Manage Messages** and **Manage Threads** in the support and
   testing channels. Commands register themselves per guild at startup.
2. *GitHub App* — **Issues: Read and write** on the dev and the main repository.
   Subscribe to the **Issues** and **Issue comment** events, point the webhook at
   `https://<bot>/webhooks/github` and set a secret. Note app id, installation id
   and private key.
3. *PocketBase* — import `cmd/discord/pocketbase-schema.json` under *Settings → Import
   collections* (existing collections are updated in place), then add one
   `discord_config` record:

   | Field | Type | Example |
   | --- | --- | --- |
   | `guild_id` | text | `000000000000000001` |
   | `allowed_role_ids` | json | `["000000000000000002"]` |
   | `target_repo` | text | `community-scripts/ProxmoxVE` |
   | `default_labels` | json | `["bug"]` |
   | `enabled` | bool | `true` |
   | `dev_repo` | text | `community-scripts/DevScripts` |
   | `testing_channel_id` | text | `000000000000000003` |

   Snowflakes are `text` on purpose — they are 64-bit and JavaScript clients would
   silently mangle them past 2^53 as numbers. The schema ships with API rules that
   let any authenticated account read `discord_config` and read and write
   `discord_issues` and `discord_sync`, so the bot and the website can use normal
   accounts instead of the superuser.

### Environment

| Variable | Required | Meaning |
| --- | --- | --- |
| `DISCORD_TOKEN` | yes | bot token |
| `GITHUB_APP_ID`, `GITHUB_APP_INSTALLATION_ID`, `GITHUB_APP_PRIVATE_KEY` | yes | GitHub App; the key may be PEM or base64, in any mangling an env field inflicts |
| `GITHUB_WEBHOOK_SECRET` | for lifecycle and mirroring | without it the webhook route is not served and only the context-menu export works |
| `POCKETBASE_URL`, `POCKETBASE_ADMIN_EMAIL`, `POCKETBASE_ADMIN_PASSWORD` | yes | PocketBase |
| `POCKETBASE_AUTH_COLLECTION` | no | authenticate as a record of this collection instead of the superuser |
| `HTTP_ADDR` | no | listen address, default `:8080` |
| `SYNC_BATCH_SECONDS` | no | how long Discord messages are collected before one comment is posted, default `60` |
| `MAX_THREAD_MESSAGES` | no | cap for the one-shot export, default `500` |

## License

MIT License - see [LICENSE](LICENSE) file.
