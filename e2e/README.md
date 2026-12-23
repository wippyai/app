# app-template e2e tests

Playwright tests that drive the app through the facade login flow. The
Coverage section lists what each spec checks.

## Prerequisites

Order matters. `make.bat clean-build` produces the static bundles wippy
serves; it does NOT depend on the Wippy FE Host dev server. Wippy then
needs the dev server reachable at `:5173` so it can resolve the facade
URL.

1. **Install the e2e suite's deps** (root `package.json` covers Playwright +
   dotenv + @types/node):
   ```sh
   pnpm install
   ```
   `.env` must define `USERSPACE_USER_DEFAULT_ADMIN_EMAIL` /
   `USERSPACE_USER_DEFAULT_ADMIN_PASSWORD` — copy `.env.example` if you
   have not already. `playwright.config.ts` loads it with `import 'dotenv/config'`.

2. **Build FE bundles** into wippy's serving path (from the repo root):
   ```sh
   ./make.bat clean-build
   ```

3. **Start Wippy FE Host dev server** on `:5173` so the facade URL
   resolves. Clone + run from a sibling checkout:
   ```sh
   git clone git@git.spiralscout.com:estimation-engine/gen-2-chat.git wippy-fe-host
   cd wippy-fe-host
   pnpm install
   pnpm dev:site --host
   ```

4. **Start wippy** on `:8086` (from this repo's root):
   ```sh
   wippy run -c -o app:gateway:addr=:8086 -o wippy.facade:fe_facade_url:default=http://localhost:5173
   ```

   Equivalent via the generic local launcher (`scripts/run-dev.mjs`), which
   also keeps the `.env`-derived URLs (`WIPPY_URL` / `APP_BASE_URL` /
   `PUBLIC_API_URL`) in sync with the port. It does not edit your `.env`: it
   writes a per-run copy of `.env` with those keys and `APP_PORT` replaced under
   `.local/run-dev/`, points the runtime at it, and deletes it when the runtime
   exits. A dry run (`RUN_DEV_DRY_RUN=1`) writes nothing. The launcher refuses
   to start when `.env` has no `ENCRYPTION_KEY`, because a key the runtime
   generated into the per-run copy would be lost; run `make run` once first so
   the runtime writes the key to `.env`. The launcher passes the
   same four values to the runtime's process environment; for the Playwright run
   in another shell, set `WIPPY_URL` to the app origin yourself (the launcher
   prints it and writes it to the `RUN_DEV_MANIFEST` file when you set one):
   ```sh
   APP_PORT=8086 FACADE_URL=http://localhost:5173 make run-dev
   # Windows:
   set APP_PORT=8086&& set FACADE_URL=http://localhost:5173&& make.bat run-dev
   ```
   Other supported env vars: `WIPPY` (path to the runtime binary),
   `WIPPY_CONFIG` (extra `--config` files, delimited by `;` on Windows / `:`
   elsewhere) and `WIPPY_OVERRIDES` (extra `entry:path=value` overrides,
   delimited by `;`). Leave `APP_PORT` unset (or `auto`) to pick a free port.

   `session-forms.spec.ts` needs the Session Forms dev fixtures, which are off
   by default. See [Session Forms demo](../README.md#session-forms-demo) for how
   to turn them on.

## Run

From the repo root:

```sh
pnpm test:e2e
```

Or for the bridge spec only:

```sh
pnpm test:e2e:bridge
```

### Attention acceptance cells

The Attention suite (`attention-tracer.spec.ts` and `attention-agent.spec.ts`)
runs separately from the default suite, because each run must name the runtime
cell it proves. A cell is one Wippy runtime configuration, made of the layout,
the page rendering engine and the Attention settings. Playwright cannot change
them after Wippy starts, so every cell needs its own runtime launch.

The deterministic agents live in `e2e/fixtures/app`. Normal startup loads only
`src` and does not register these agents, models or upload handlers. Prepare an
isolated test app with `make.bat prepare-e2e`. This target copies `src`, the
fixtures and all existing `static` assets into `.local/e2e-runtime-tmp`. It keeps
that app's database and uploads when it runs again. Use `make.bat run-e2e` to
build, prepare and start the test app. Its extra arguments must use absolute
paths for `--config`, because the runtime starts from the isolated app directory.

If the assets are already built, run `prepare-e2e` once and start the declared
`wippy run -c` command from `.local/e2e-runtime-tmp`. The lock in that directory
uses the repository's existing modules. Keep each compatibility consumer in its
own directory with its own lock, source and data.

Set these variables in the Playwright process. Each one must match the running
Wippy runtime:

| Variable | Values | Matches in the runtime |
|---|---|---|
| `WIPPY_URL` | `http://127.0.0.1:8086` | The gateway address. Spell it the way `PUBLIC_API_URL` does (`127.0.0.1` here). The WebSocket origin check accepts an Origin with the same host and port as the socket, and the `allow_origins` list in `src/app/_index.yaml`; it answers 403 when the page uses `localhost` and the socket uses `127.0.0.1`, and the other way round. |
| `WIPPY_LAYOUT` | `compat` or `managed` | `wippy.facade:fe_mode` |
| `WIPPY_ENGINE` | `iframe` or `fragment` | `wippy.facade:render_engine` |
| `WIPPY_ATTENTION_MODE` | `enabled` (default) or `disabled` | `enabled` in `wippy.facade:attention` |
| `WIPPY_ATTENTION_VISUAL` | `true` or `false` (default) | `visualCapture.enabled` in `wippy.facade:attention` |
| `WIPPY_ATTENTION_VISUAL_MODE` | `denied` or `none` | Defaults to `denied` when visual capture is on. |
| `WIPPY_UI_ACTION_TTL_SECONDS` | `120` (default) | `SESSION_UI_ACTION_TTL_SECONDS`. The Session caps it at 120 seconds. |

The admin credentials (`USERSPACE_USER_DEFAULT_ADMIN_EMAIL` and
`USERSPACE_USER_DEFAULT_ADMIN_PASSWORD`) must be in the environment of both
processes.

For unpublished Host builds, start the Web Host dev server on `:5173` with `APP_URL=http://localhost:5173`.
Without `APP_URL`, child pages load their assets from `/undefined/`. Then start
the runtime from `.local/e2e-runtime-tmp` with these arguments, where
an optional `<candidate.workspace.yaml>` replaces `wippy/session`, `wippy/agent`,
`wippy/llm`, `wippy/relay`, `wippy/views` and `wippy/facade` with the checkouts
under test. Use replacements only for unpublished builds. For released builds,
use `--config <absolute Demo .wippy.yaml>` and the modules from `wippy.lock`.
The `<attention>` value is the cell's Attention override. Add
`--config <candidate.workspace.yaml>` after the Demo config only for unpublished
module builds:

```text
run -c --config <absolute Demo .wippy.yaml>
  -o app:gateway:addr=:8086
  -o app:db:file=<fresh database file>
  -o wippy.facade:fe_facade_url:default=http://localhost:5173
  -o wippy.facade:fe_mode:default=compat
  -o wippy.facade:render_engine:default=iframe
  -o wippy.session:title_function_id:default=app.attention_e2e:title
  -o <attention>
```

The runtime process also needs `PUBLIC_API_URL=http://127.0.0.1:8086` and
`APP_PORT=8086` and `SESSION_UI_ACTION_TTL_SECONDS=120`. The cells below were last run with Wippy
runtime `0.3.24a`.

The `-o` parser reads each value as CSV, so the Attention override must be
CSV-quoted with its inner quotes doubled. Windows PowerShell 5.1 also removes
embedded quotes when it starts a native program, so in PowerShell 5.1 every
quote needs a backslash as well. For the disabled cell, the PowerShell 5.1
argument is:

```powershell
'\"wippy.facade:attention:default={\"\"enabled\"\":false}\"'
```

These are the cells and their exact settings:

| Cell | Runtime overrides | Playwright environment |
|---|---|---|
| compat, iframe, enabled with visual capture | `fe_mode=compat`, `render_engine=iframe`, Attention value A | `WIPPY_LAYOUT=compat`, `WIPPY_ENGINE=iframe`, `WIPPY_ATTENTION_MODE=enabled`, `WIPPY_ATTENTION_VISUAL=true` |
| compat, fragment, enabled | `fe_mode=compat`, `render_engine=fragment`, Attention value B | `WIPPY_LAYOUT=compat`, `WIPPY_ENGINE=fragment`, `WIPPY_ATTENTION_MODE=enabled`, `WIPPY_ATTENTION_VISUAL=false` |
| compat, iframe, disabled | `fe_mode=compat`, `render_engine=iframe`, Attention value C | `WIPPY_LAYOUT=compat`, `WIPPY_ENGINE=iframe`, `WIPPY_ATTENTION_MODE=disabled` |

The Attention values, before quoting, are:

- A: `{"enabled":true,"messageContext":{"enabled":true,"defaultInclude":false},"agentActions":{"enabled":true,"requireConfirmation":true},"visualCapture":{"enabled":true},"sampling":{"radiusCssPx":20,"stepCssPx":5},"privacy":{"text":"safe"}}`
- B: the same as A, with `"visualCapture":{"enabled":false}`
- C: `{"enabled":false}`

Run the suite for a cell from this repository:

```powershell
$env:WIPPY_URL = 'http://127.0.0.1:8086'
$env:WIPPY_LAYOUT = 'compat'
$env:WIPPY_ENGINE = 'iframe'
$env:WIPPY_ATTENTION_MODE = 'enabled'
$env:WIPPY_ATTENTION_VISUAL = 'true'
npm run test:e2e:attention -- --project=chromium --output=.local/test-results/attention
```

`WIPPY_ATTENTION_TEST_GREP` limits a run to the tests whose titles match a
regular expression. The config also defines Firefox, WebKit and a touch Chromium
project. Run the cells one at a time, because they share one port and one
database.

The agent suite signs in normally, starts the deterministic fixture agent
through an injected proxy, sends real WebSocket commands, and reads persisted
messages back through `/api/v1/sessions/messages`. It never supplies a synthetic
target path. It uses two fixture agents. `app.attention_e2e:agent` has the
Attention trait, and `app.attention_e2e:agent_without_attention` has no trait,
so it proves that read authority comes from the trait.

The deterministic provider in `e2e/fixtures/app/attention_e2e/generate.lua` picks its
answer from the newest user text. A message of the form `ATTENTION_READ <mode>
<argument>` makes it call one Attention read tool per step and answer with
`ATTENTION_E2E_READ <json>`. The modes are `cursor`, `focus`, `selection`,
`semantic-text`, `semantic-text-reversed`, `semantic-name`, `css` and
`forced-cursor`. The reversed mode keeps a searched string out of the chat
history, and `forced-cursor` emits a call the agent was never offered. The text
`ATTENTION_E2E_FORCE_PROVIDER_ERROR` makes the provider fail the turn.

The provider has a committed `wippy test` suite, `app.attention_e2e:generate_test`.
Run it from the prepared test app against its lock while unrelated application
services stay inactive. The filter after `--` selects only this suite, because
the users suite needs the database that this command keeps stopped:

```powershell
$env:WIPPY_TEST_REQUIRE_CASES = '1'
wippy test -c -o app:gateway:lifecycle.auto_start=false -o app:db:lifecycle.auto_start=false -o userspace.uploads:recover_pending.service:lifecycle.auto_start=false -o userspace.user.security:token_storage:lifecycle.auto_start=false -- app.attention_e2e
```

This form needs Wippy runtime `0.3.63a` or later. Runtime `0.3.69a` refuses to
stop the bootloader ("startup: complete requires auto_start"), so the command
leaves it running. Older runtimes take the runner
name before the filter: `wippy test ... test -- app.attention_e2e`. The command
exits nonzero when any provider case fails or no case runs. It does not update
the lock or install a replacement test framework.

The expiry test needs a short lifetime cell. Set
`SESSION_UI_ACTION_TTL_SECONDS=5` in the runtime process and
`WIPPY_UI_ACTION_TTL_SECONDS=5` in the Playwright process, so the test knows the
server lifetime. The Session reads the value as a string, so do not pass a
numeric `-o wippy.session:ui_action_ttl_seconds:default=5` override. The test is
skipped when the declared lifetime is longer than ten seconds.

#### Visual capture

The visual capture action is separate from message submission. The agent asks
for a capture, the Host opens the capture overlay at the target scope, and the
user must approve it. The full viewport is a separate choice that the user has
to select. An approved image becomes an ordinary removable file in the composer
queue. When the user later sends a message that still includes the file, the
Host adds one `wippy.attention.visual` attachment that references the upload,
and the model receives the image through that attachment. The upload itself is
only listed to the model by name and is never inlined. Removing the file from
the queue releases its preview data without deleting the server upload. When
the capture provider denies the request, the semantic Attention data stays and
no file is prepared.

### Tool approval cells

The tool approval suite (`tool-approval.spec.ts`, `tool-approval-old-host.spec.ts`
and `tool-approval-old-session.spec.ts`) checks EE2-2713, the Demo part of the
tool approval epic. Each run must name its runtime cell, because the Host and
Session versions cannot change after Wippy starts.
All three files skip themselves unless two variables are set in the Playwright
process:

| Variable | Value | Meaning |
|---|---|---|
| `TOOL_APPROVAL_DEV_FIXTURES` | `true` | The app runs with the tool approval dev fixtures. The suite fails fast when the demo page does not list the fixture agents. |
| `TOOL_APPROVAL_CELL` | `current`, `old-host` or `old-session` | The cell of this run. Each file runs in one cell only. Default: `current`. |

The deterministic agents, tools and model are in
`src/app/tool_approval_demo`. `.wippy.yaml` removes that namespace unless the
`tool-approval-fixtures` profile is selected, so a release has none of it.
`make.bat run-dev` (`scripts/run-dev.mjs`) selects the profile when
`TOOL_APPROVAL_DEV_FIXTURES=true` is in `.env` or in the environment. It can
run next to `SESSION_FORMS_DEV_FIXTURES=true`, because `wippy run` takes
`--profile` more than once. The specs sign in through the facade, open the
Session Forms Demo page (`/session-forms-demo`), start a chat with a fixture
agent from its list, and type the phrases from [Tool approval demo](../README.md#tool-approval-demo).
They never open the Host dev server on `:5173` directly.

Basic tool approval is released in `wippy/session` 0.7.3 and Web Host 1.0.72.
Private tools and call details are released in Session 0.8.0, `wippy/agent`
0.5.17 and Web Host 1.0.74. Provider thinking and the viewer check are released
in Session 0.9.0, `wippy/agent` 0.5.18, `wippy/llm` 0.5.31 and Web Host 1.0.75.
The default lock pins Session 0.9.14, agent 0.5.25, llm 0.5.36 and facade
0.6.63, which loads Web Host 1.0.78. A workspace replacement is needed only to
test a Session or agent that is not published yet.

The current cell uses published Session 0.9.14, agent 0.5.25 and facade 0.6.63
from `wippy.lock`. The facade loads Web Host 1.0.78. Launch with
`-o wippy.session:session_show_tool_details:default=full`. The cell check requires `tool_approval: 1`,
`call_details: 1` and `session_show_tool_details: full`. Run cells one at a
time, because they share one port and one database.

| Cell | Runtime | Host | Playwright environment | Scenarios |
|---|---|---|---|---|
| `current` | Session 0.9.14 from `wippy.lock`, or an unpublished Session by a `--config` workspace file that replaces `wippy/session` (keep `--config .wippy.yaml` before it); package parameter `session_show_tool_details=full` | Host 1.0.76 from the facade default, or its local build on `:5173`: `-o wippy.facade:fe_facade_url:default=http://localhost:5173` | `TOOL_APPROVAL_DEV_FIXTURES=true`, `TOOL_APPROVAL_CELL=current` | 1 to 15, 19 and private-tool tests |
| `old-host` | The same Session; package parameter `session_show_tool_details=full` | Web Host 1.0.71, the last Host without approval: `-o wippy.facade:fe_facade_url:default=https://web-host.wippy.ai/webcomponents-1.0.71` | the same, with `TOOL_APPROVAL_CELL=old-host` and `WIPPY_HOST_VERSION=1.0.71` | 16 |
| `old-session` | The published `wippy/session` 0.7.0, the last Session without approval, with no workspace replacement: set its `version` in `wippy.lock` to `0.7.0` and run `wippy install --refresh wippy/session` before the launch | The facade default from `wippy.lock` | the same, with `TOOL_APPROVAL_CELL=old-session` | 17 |

Launch a cell from this repository, then run its specs from another shell. The
`current` cell, for example:

```powershell
$env:TOOL_APPROVAL_DEV_FIXTURES = 'true'
$env:WIPPY_OVERRIDES = 'wippy.session:session_show_tool_details:default=full'
Remove-Item Env:FACADE_URL, Env:WIPPY_CONFIG -ErrorAction SilentlyContinue
make.bat run-dev
```

`run-dev` passes each `;`-separated entry of `WIPPY_OVERRIDES` to Wippy as an
`-o` argument. The example uses the published modules and the facade's default
Host. To test an unpublished Session or agent, set `WIPPY_CONFIG` to a workspace
file that replaces that module before the launch. To test an unpublished Host,
set `FACADE_URL=http://localhost:5173` and start its dev server.

```powershell
$env:WIPPY_URL = '<the app origin that run-dev printed>'
$env:TOOL_APPROVAL_DEV_FIXTURES = 'true'
$env:TOOL_APPROVAL_CELL = 'current'
pnpm test:e2e:tool-approval -- --project=chromium
```

For `old-host`, keep the same `WIPPY_OVERRIDES` and launch with `FACADE_URL=https://web-host.wippy.ai/webcomponents-1.0.71`
and run with `TOOL_APPROVAL_CELL=old-host` and `WIPPY_HOST_VERSION=1.0.71`. For
`old-session`, clear `WIPPY_CONFIG` to disable any unpublished module replacements,
and remove `WIPPY_OVERRIDES`: Session 0.7.0 has no `session_show_tool_details`
entry, and the runtime stops the boot on an override for a missing entry.
Pin `wippy/session` to 0.7.0 as the table says, launch, and run
with `TOOL_APPROVAL_CELL=old-session`. Restore the lock afterwards
(`git checkout -- wippy.lock`), then run `wippy install --refresh wippy/session`
so that the unpacked Session matches the lock again. `pnpm test:e2e:tool-approval --list` shows the
tests of the three files without running them.

| Scenario of EE2-2713 | Test (title starts with) | Cell |
|---|---|---|
| 1 Approve | `1. approve` | `current` |
| 2 Approve all, scope batch | `2. Approve all with scope batch` | `current` |
| 3 Approve all, scope tool, Auto-approved, grants chip, Revoke | `3. Approve all with scope tool` | `current` |
| 4 Approve all, scope session, second agent | `4. Approve all with scope session` | `current` |
| 5 Stop denial | `5. Stop denial` | `current` |
| 6 Deny with reason | `6. Deny with a reason` | `current` |
| 7 Expiry, 30 s timeout | `7. Expiry with a 30 s timeout` | `current` |
| 8 Stop while waiting | `8. Stop while waiting` | `current` |
| 9 Reload while waiting | `9. Reload while waiting` | `current` |
| 10 Two tabs | `10. Two tabs` | `current` |
| 11 Steering while waiting | `11. Steering while waiting` | `current` |
| 12 `require: all`, private marked tool hidden and blocked, public and delegation calls approved | `12. require all` | `current` |
| 13 Host chat and an app-owned `<wippy-chat>` | `13. Host chat and an app-owned <wippy-chat>` | `current` |
| 14 Phone width, 375px | `14. phone width` | `current` |
| 15 Forged decision from an artifact script | `15. Forged decision from an artifact script` | `current` |
| 16 Old Host | `16. old Host` (file `tool-approval-old-host.spec.ts`) | `old-host` |
| 17 Old Session | `17. old Session` (file `tool-approval-old-session.spec.ts`) | `old-session` |
| 18 One manual run with a real model | Not a spec. Boot with the `tool-approval-fixtures` profile (the `current` cell) and open a chat with the agent "Tool Approval Real Model" (`app.tool_approval_demo:real_model_agent`, model `deepseek-v4.1-flash`, trait `wippy.session.traits:tool_approval`, tools `lookup_record` and `delete_record`). The demo page lists a fixed set of agents, so start the chat as the page does: in the page's frame (`iframe[name="wippy:page:app.views:session-forms-demo"]`) call `host.startChat(<start_token of this agent from GET /api/v1/agents/list>, { sidebar: false })`. Ask it to look up a record (no card), then to delete it (card; approve), then to delete another one and deny with a reason (the model follows the reason). Take screenshots of each step in light and dark, and read the console and network logs. The run needs the OpenRouter key of the `.env` and costs a few cents | none |
| 19 Console and network logs, no errors | Every test (see below), and `19. console and network logs` | all |

The fixture tool `write_audit` stays private and marked `approval: required`.
With approval active it is a configuration error. Bind removes it from the
model's tools, and it has no card, grant, history row or live event.
The unmarked private helper `note_internal` returns `{ ran: true, tool,
record }` to the model. Its name and result stay out of client payloads.
`all_agent` keeps `require: all`. The new `all_strict_agent` uses the same
fixture tools and delegates, with `require: all_strict`.

| Phrase | Agent | Expected behavior |
|---|---|---|
| `ask everything` | `app.tool_approval_demo:all_agent` | Skips the removed `write_audit` call. The public lookup and delegation ask and run after approval. The assistant confirms the invalid tool did not run. |
| `internal and public` | `app.tool_approval_demo:agent` (`marked`) | The private helper and public lookup run. Only the public row is visible. |
| `internal and public` | `app.tool_approval_demo:all_agent` (`all`) | The private helper runs invisibly. The public lookup asks. |
| `internal and public` | `app.tool_approval_demo:all_strict_agent` | Bind removes the helper. The public lookup still asks and runs. The reply "Internal helper was not offered" proves the model never saw the helper; "was blocked" would mean bind missed it and only the dispatch guard stopped it. |
| `retry internal` | `app.tool_approval_demo:all_strict_agent` | Forces a stale helper call alongside a public lookup. After the public call is approved, the script checks the structured private refusal and retries with changed arguments. The second attempt ends the turn with only `I could not complete this request.` |

The generator skips each missing tool and keeps the remaining calls in the
step. It replies `I can't run that here.` only when no calls remain.
The strict agent is registered but is outside the demo page's fixed list.
`openToolApprovalChat` starts it through that page's real agents-list API and
`host.startChat`, using its start token. No frontend rebuild is needed.

The new tests in `tool-approval.spec.ts` are `private helper under require all`,
`private helper under require marked`, `private helper under require all_strict`,
and `private helper under require all_strict: a repeated stale attempt`.
They check execution through generic assistant replies and public stored rows.
Every private-invisibility check inspects the DOM, captured WebSocket frames,
and both REST responses (`sessions/get` and `sessions/messages`), including
after reload. Scenario 12 uses the same capture checks. Scenario 4 again
requires `Approve all: this session` and checks that private names stay out
of the grant projection. Session grants cover only public tools that can ask.

Scenario 19 is built into every test. The `capture` fixture in
`e2e/helpers/capture.ts` records the console and the network of the test's pages,
and fails the test at its end on any console error, uncaught page error, failed
request or HTTP response with status 400 or higher. Navigation
cancellations use `net::ERR_ABORTED` in Chromium, `NS_BINDING_ABORTED` in Firefox,
and `Load request cancelled` in WebKit. Each cancelled request also covers at
most one WebKit access-control page error for that same URL. Each test attaches
`console.log` and `network.log` to the report.
Extra pages (a second tab) are added with `capture.watch(page)`. The capture
starts after sign-in, because the facade's own requests before sign-in are not
part of a scenario. Test 19 also runs a deliberate console error and a deliberate
404 and expects the capture to see both, so an empty list is not mistaken for a
working capture.

The capture excludes the following expected console or network errors from the
failure list. Each exclusion uses a narrow pattern that names the URL, frame or
tab. Other errors still fail the test. A console error ends with
`(at <url or frame>)`, and a failed request ends with `in frame <frame url>`.

- Scenario 15 (`capture.takeExpected`): the browser logs the refusal of the forger's own
  unauthenticated socket (`WebSocket connection to ... /api/v1/ws/join failed`). The
  test requires that refusal first, then removes the lines that were captured.
- Scenario 12 (`capture.allow`, known Phase 1 limit): the state page of the delegation's
  workflow (wippy/dataflow) runs isolated in a session with tool approval, because
  registered pages stay isolated in protected sessions in Phase 1. It runs in a frame
  at `about:srcdoc`, and its API calls fail with origin `null`. The errors arrive
  seconds after the test body ends, so the allowance stays in force until the check at
  teardown. It covers the CORS and load errors for the dataflow `nodes` and
  `components/list` URLs and the failed requests of the `about:srcdoc` frame. A failed
  request of the Host frame (for example the Host's own `components/list`) is not
  covered and fails the test. EE2-2915 removes the allowance.

`capture.allow(...patterns)` is in force until the check at teardown, so a line that
arrives late is covered; `capture.takeExpected(...patterns)` removes only lines that
were already captured, so a test uses it only after it asserted the line itself.

The old-host test counts the Web Host versions on the wire for every request of every
frame, the top-level document included, because the facade shell loads `import-map.json`
and `module.js` from the facade URL there. Only the stylesheets that the login page pins
to the Host release the app was built for are skipped, by their exact URL (the test reads
them from `src/app/api/login.jet` and `static/login.html`). It checks the version set
after the load and again at the end of the test.

`approveWhenArmed` (`e2e/helpers/tool-approval.ts`) clicks Approve once. It scrolls the button
into view, waits for `data-armed="true"`, waits two animation frames, checks that the
card is still armed, clicks, and expects the card to be gone. It fails when the card is
ever in the phase `failed` or `not_confirmed`. It does not retry: the Host restarts its
500 ms wait when the buttons move, and Playwright's own scroll right before a click counts
as a move, which is why the button is scrolled into view first.
`decideWhenArmed` applies the same wait and failure checks to `send-reason`.
The call-details `denied-reason` helper uses it after filling the reason.

Host 1.0.74 renders a decided call as
`.chat-tool-row.chat-approval-decided`. The collapsed row exposes
`data-decision`, a status icon with an `aria-label` such as `Approved, done`
or `Denied`, the tool name, and `.chat-tool-row__note` when needed. Denial
reasons use curly quotes. Expiry reads `Not run: request expired`.
The specs open `.chat-tool-row__toggle` before checking decision times,
`Approved by you`, approval scope or `Decided in another window` in the
panel. The decision line `.chat-approval-decided__decision` is absent while
the row is collapsed.

Scenario 15 gives the artifact script the real approval id, digest and revision of the pending request, which the test reads from the stored row, so only the Host's guards can refuse the forged command. The test asserts that the Host socket sent no frame that carries the forged request, that every attempt wrote its line, and that the call is still pending.

Each fixture tool that runs returns `{ ran: true, tool, record }`, and the
Session stores that result in the call row. A spec reads
`GET /api/v1/sessions/messages` and counts those rows, so
"ran once" and "nothing ran" come from the app. Every test adds a tag to its
phrases (`approve one #t1abc`), which the model puts in the record names, so one
test never reads the rows of another. The specs wait for events on screen and
in the stored rows. The only long wait is test 7, which waits for the Session's
own 30 second expiry with a 90 second bound.

### Agent content isolation

Two specs use the tool approval fixtures and the protected
`app.tool_approval_demo:agent`. Both need the registered reaction-bar bundle
prepared. The package phrases call `make_package`, then reply
`Package check finished.` even if the Session refused the artifact.

| Phrase | Artifact |
| --- | --- |
| `make package` | the registered `example-reaction-bar` tag |
| `make unknown package` | a tag that no registry entry declares |
| `make onclick package` | the reaction bar with an `onclick` prop |
| `make extra prop package` | the reaction bar with a `src` prop that it does not declare |
| `make page reference` | a `view_ref` to the registered Jet page `app.tool_approval_demo:view_ref_page` |

`isolation-registry.spec.ts` checks default isolation. It needs Web Host
1.0.78. Session 0.9.12 to 0.9.14 refuse every component tag except
`wippy-form` in a protected session, so D, E and G are skipped until a later
Session accepts component tags again:

- D: the registered tag mounts and its reaction buttons work.
- E: the unregistered tag shows the isolation notice.
- F: the Session refuses the `onclick` prop with `isolation_required:`.
- G: the undeclared `src` prop shows the isolation notice.
- H: the `view_ref` page runs with the user's token, in a frame that is not
  opaque.

`isolation-off.spec.ts` checks `isolateAgentContent: 'off'`. It needs Web
Host 1.0.78 and Session 0.9.9 or later, with both off settings. `wippy run`
parses each `-o` value as CSV, so the facade's JSON value cannot go on the
command line. Put both overrides in a config file and load it with
`--config <file> --profile off`:

```yaml
version: '1.0'
profiles:
  off:
    override:
      'wippy.facade:tool_approval:default': '{"isolateAgentContent":"off"}'
      'wippy.session:isolate_agent_content:default': 'off'
```

The facade requirement passes the JSON as the Host's `toolApproval` config.
The Session requirement controls package refusal at write time. Keep the
checkout's port and environment settings consistent with its run card.
Then run only this spec against that instance:

```powershell
$env:TOOL_APPROVAL_DEV_FIXTURES = 'true'
$env:TOOL_APPROVAL_CELL = 'current'
$env:E2E_ISOLATION_OFF = '1'
pnpm exec playwright test e2e/isolation-off.spec.ts
```

Off mode runs B and C, and `isolation-registry.spec.ts` skips. Off permits
package mounting and lets the forged-decision artifact read the user's
token, which is the accepted risk of this setting. For the default check,
boot without the off profile, remove `E2E_ISOLATION_OFF` from the test
environment and run `isolation-registry.spec.ts`. The existing test 15
remains a default-isolation check and is unchanged.

### Real runtime restart recovery

Restart recovery is a two-run test so Playwright never starts, stops, or kills a
Wippy process. Use the standard enabled, non-visual runtime cell. Choose a new
absolute handoff path under the Attention evidence directory for every run; the
seed step uses create-only file semantics and refuses to overwrite prior evidence.

Set the same values for both Playwright runs:

```powershell
$env:WIPPY_URL = 'http://127.0.0.1:8086'
$env:WIPPY_LAYOUT = 'compat'
$env:WIPPY_ENGINE = 'iframe'
$env:WIPPY_ATTENTION_MODE = 'enabled'
$env:WIPPY_ATTENTION_VISUAL = 'false'
$env:WIPPY_ATTENTION_RESTART_BROWSER = 'chromium'
$env:WIPPY_ATTENTION_RESTART_STATE_FILE = 'C:\Projects\gen-2-chat\.local\evidence\attention-context\restart-compat-iframe-chromium.json'
```

With Wippy running from the app worktree, seed the persisted message and
attachment. Use the same module versions in both phases. A replacement config
is needed only for unpublished builds:

```powershell
$env:WIPPY_ATTENTION_RESTART_PHASE = 'seed'
pnpm test:e2e:attention:restart
```

Stop only the exact managed Wippy process created for this cell, confirm port
`8086` is released, and restart it with the identical executable, working
directory, environment, `--config`, layout, engine, facade URL, and database.
The second runtime log must again show the same module versions. Do not delete
or replace the handoff file.

Then verify recovery through a new browser context:

```powershell
$env:WIPPY_ATTENTION_RESTART_PHASE = 'verify'
pnpm test:e2e:attention:restart
```

The verify step reopens the same session, compares the recovered attachment
byte-for-byte, checks the persisted agent answer, and sends a context-free
follow-up that must return `ATTENTION_E2E_CONTEXT_MISSING`. Repeat with a new
handoff file for each additional layout, engine, or browser cell.

To see the browser:

```sh
pnpm test:e2e:headed
```

## Coverage

- `bridge.spec.ts` checks the proxy bridge on the iframe-demo `/bridge` page. The
  first test exercises four interactions: parent to child `request('add')` and
  `post('parent-fire')`, and child to parent `post('child-fire')` and
  `request('echo')`. It checks each one in the parent event log and in
  `window.__bridgeLog`. The other two tests check that `<w-iframe>` and
  `<w-artifact>` are registered as custom elements.
- `session-forms.spec.ts` runs against the scripted fixture agents and needs the
  Session Forms dev fixtures. Six tests cover choice forms and job phrases. In
  the first, the agent asks for a form, the test answers it, and the form stays
  answered after a reload. In the second, the test answers a form after the
  conversation has moved on, and the agent replies with the late-answer notice.
  The third presses Enter on the required several-answer form (`ask me several`)
  with nothing ticked and expects the tick-one message. The last three run the
  job phrases: `fail after text` and `limit after text` (Limit Fixture agent) as
  the Other text of a form, where the text and tool call stay, the error follows
  and the card reads interrupted, and `artifact and ask`, where the note shows
  once before and after the answer. The 25 second `slow tool` phrase has no
  test. Eight more tests cover the standard fields on the `ask me delivery` and
  `ask me preferences` forms, which the fixture asks through `ask_user_fields`.
  They check browser validation, the server's `pattern_mismatch` refusal,
  typed and picked dates, unticked checkboxes, and the exact saved values after
  a reload. Four more tests use the `ask me limits` form: a floating `step`
  (0.5 accepted, 0.3 refused), the text cap of 2000 and the textarea cap of 8000
  (one more character refused, the cap accepted and stored in full), an optional
  email and date left blank and stored as unanswered, and a send held for 3
  seconds (the Submit button reads "Sending…" with a spinner, keeps focus and is
  not `disabled`, and the status region says "Sending your answer…"). They read
  the stored values through the messages API. One test uses the steering
  fixture agent, which has only `ask_user`, and checks that the server refuses a form with standard fields on
  `ask_user` with `unsupported_type` and that the agent gets the refusal. Most
  tests fail on a console error. Every test in the file is skipped unless
  `SESSION_FORMS_DEV_FIXTURES=true` is set in the environment or `.env` of the
  test run.
- `iframe-engine.spec.ts` checks the default iframe render engine. A page renders
  as a srcdoc iframe, the fragment gateway is never requested, and `$W` and
  state work. It is skipped when `WIPPY_ENGINE=fragment`.
- `fragment-poc.spec.ts` and `fragment-parity.spec.ts` check the fragment render
  engine (`-o wippy.facade:render_engine:default=fragment`). The first covers
  API, WebSocket, theming, routing, isolation, host CSS and nested
  `<w-artifact>` embeds. The second covers state, global error capture and
  title propagation. Both are skipped when `WIPPY_ENGINE=iframe`.
- `managed-layout.spec.ts` checks the managed layout shell through the facade
  login flow. The default config ignores it. Start the app with
  `-o wippy.facade:fe_mode:default=managed` and run `pnpm test:e2e:managed`.
- `theming.spec.ts` checks that `/api/public/facade/variables.css` and
  `/api/public/facade/config` resolve the `fs://` references in the facade
  `css_variables` and `custom_css` settings.
- `theme-persistence.spec.ts` checks the facade theme cookie. It covers the
  `theme-persist.js` script, the config values, the theme class that the server
  renders on `<html>`, and the theme switchers on both login pages.
- `version-leak.spec.ts` checks that only the Web Host version in
  `WIPPY_HOST_VERSION` loads from the CDN.
- `tool-approval.spec.ts`, `tool-approval-old-host.spec.ts` and
  `tool-approval-old-session.spec.ts` check the tool approval card against the
  scripted fixture agents: approve, the three Approve all scopes with the
  grants chip and Revoke, Stop denial, a denial with a reason, expiry, Stop,
  reload, two tabs, steering, `require: all` with a private tool and a
  delegation call, a `<wippy-chat>` in an app page, phone width, a forged
  decision from an artifact script, an old Host and an old Session. Every test
  fails on a console or network error. They run only in their cell. See
  [Tool approval cells](#tool-approval-cells).

- `attention-tracer.spec.ts`: five tests, run once for each layout and engine cell.
  1. Keeps nested navigation in sync through tab clicks, browser history and
     reload.
  2. Loads both deep fixtures through their real package routes.
  3. Keeps distinct identities for the zero-gap siblings through the outer
     page, custom element, shadow root, nested artifact, nested iframe or Web
     Fragment, and final safe-text element.
  4. Uses real Playwright mouse and keyboard input and checks that trusted
     pointer, focus and key events reach both edge targets.
  5. Uses a touch-capable Chromium project to deliver a trusted touch pointer to
     the same deeply nested target.

- `attention-agent.spec.ts`: production-shaped message, read and UI action
  tests.
  1. Pointing context: the opted-in `wippy.attention` attachment is persisted,
     the agent reports the full nested path with exactly three page segments,
     focus and pointer survive a keyboard Send, and excluded or redacted text
     never appears in the snapshot.
  2. UI actions: boundary confirmation with projected overlay geometry, area
     selection by pointer and by keyboard, highlight, Escape cancellation,
     geometry refresh of the same target, `stale` after the offered target is
     remounted or the Host navigates, broker expiry in the short lifetime cell,
     and disconnect with reconnect in the same session.
  3. Routing and authority: a request addressed to another Host tab gets no
     reply from that tab while the owning tab completes it, and an agent without
     the Attention trait gets no read authority while normal chat keeps working.
  4. Reads without automatic context: a cursor read with pointing context off,
     a paged `attention_find_css` read with a continuation, semantic searches
     that never return excluded text or the composer upload list, and the agent
     turning automatic pointing context on and off with a persisted revision.
  5. Attachments: atomic rejection of malformed and invalid attachments,
     idempotent retry, staged quota boundaries, forged visual references, and
     unknown kinds or versions that are kept in history but never reach the
     model prompt.
  6. Visual capture: a removable prepared file that reaches the model only as a
     `wippy.attention.visual` attachment at the later Send, and provider
     denial in the visual cell.
  7. Recovery: a provider error ends only that turn and the next message is
     answered, and the disabled cell sends no automatic context and installs no
     overlay.

### Call details cells

`pnpm test:e2e:call-details` selects every file whose name starts with
`call-details`: the version-cell files, the approval reload and restart files,
and the visual matrix in `call-details-visual.spec.ts`. Each file skips with a
reason outside its `CALL_DETAILS_CELL`. It does not select
`details-measure.spec.ts`. That file measures the tool rows and the thinking box,
so it needs the thinking runtime of the `live` thinking cell (see "Thinking
cells (P2-D7)" below) together with `CALL_DETAILS_CELL=current`:

```powershell
$env:CALL_DETAILS_CELL = 'current'
$env:E2E_THINKING_CELL = 'live'
$env:TOOL_APPROVAL_DEV_FIXTURES = 'true'
pnpm exec playwright test e2e/details-measure.spec.ts --project=chromium --workers=1
```

The default config runs Chromium only. `details-measure.spec.ts` also runs in
Firefox and WebKit through `playwright.browsers.config.ts`, which adds both
projects to the default config. Install the browsers once with
`pnpm exec playwright install firefox webkit`, then run:

```powershell
pnpm test:e2e:browsers e2e/details-measure.spec.ts --project=firefox --workers=1
pnpm test:e2e:browsers e2e/details-measure.spec.ts --project=webkit --workers=1
```

In WebKit the forced-colors test U72-65 skips, because WebKit does not force
colors under emulation.

The default `CALL_DETAILS_CELL` is `current`. Set
`TOOL_APPROVAL_DEV_FIXTURES=true` in both the runtime and Playwright processes.
Tests sign in through the Demo facade and reuse the approval and capture
helpers. They never navigate directly to the Host dev server.

Follow the prerequisites above to install dependencies, build the frontend
bundles and start the Host on port 5173. Run the cells one at a time on port
8097 with the same databases. Stop the active cell before starting another.
Restart the runtime after Lua or YAML changes.

| Cell | Session workspace layer | Facade URL | Package parameter |
|---|---|---|---|
| `current` | `--config <absolute Demo .wippy.yaml>`, plus `--config <absolute workspace.yaml>` for an unpublished Session | `http://localhost:5173` | `session_show_tool_details=full` |
| `switch-off` | Same layers as `current` | `http://localhost:5173` | `session_show_tool_details=none` |
| `old-host` | Same layers as `current` | `https://web-host.wippy.ai/webcomponents-1.0.72` | `session_show_tool_details=full` |
| `old-session` | `--config <absolute Demo .wippy.yaml>` only, with Session 0.7.4 pinned in `wippy.lock` | `http://localhost:5173` | None: Session 0.7.4 has no `session_show_tool_details` entry |

Without a workspace file, the cells use Session 0.9.14 from `wippy.lock`. To
test an unpublished Session, supply a workspace file (`<workspace.yaml>`) that
replaces `wippy/session` with the `src` directory of the Session checkout under
test. The old-session cell needs Session 0.7.4: set the `wippy/session`
`version` in `wippy.lock` to `0.7.4`, run `wippy install --refresh wippy/session`
and then `make.bat prepare-e2e` before the launch. Restore the lock afterwards
(`git checkout -- wippy.lock`), run `wippy install --refresh wippy/session` and
then `make.bat prepare-e2e` again. `prepare-e2e` copies the lock but installs
nothing, so without the install the unpacked Session stays at 0.7.4. The runtime
reads the copy of the lock in `.local/e2e-runtime-tmp`, which `prepare-e2e`
writes. `e2e/check-vendor.cjs` compares that copy with the lock in the Demo root.
The old-host version is fixed at
1.0.72. Its check excludes only the exact login stylesheet URLs read from
`src/app/api/login.jet` and `static/login.html`, and rejects local Host bundles.

Before launching `old-session`, run this check from the Demo root:

```text
node e2e/check-vendor.cjs session
```

The check compares the unpacked vendor digest with the locked version and fails
with an instruction to run `wippy install` when they differ. It also compares the
copy of the lock in `.local/e2e-runtime-tmp` with the root lock and fails with an
instruction to run `make.bat prepare-e2e` when they differ. The old-session
test repeats the check before browser setup.

Set the runtime environment before launching a call-details cell:

```powershell
$env:TOOL_APPROVAL_DEV_FIXTURES = 'true'
```

Start the Wippy binary from the prerequisites in `.local/e2e-runtime-tmp`,
which `make.bat prepare-e2e` writes. That folder has no `.wippy.yaml`, so pass
the Demo `.wippy.yaml` with its absolute path. The common arguments are:

```text
run -c --config <absolute Demo .wippy.yaml>
--profile tool-approval-fixtures
-o wippy.facade:fe_mode:default=compat
-o wippy.facade:render_engine:default=iframe
-o app:gateway:addr=:8097
-o wippy.facade:fe_facade_url:default=<facade URL from the table>
```

Add the package parameter of the cell from the table, if it has one.

To test an unpublished Session, add `--config <absolute workspace.yaml>` after the first
config for all cells except `old-session`. Keep `TOOL_APPROVAL_DEV_FIXTURES=true` in the
instance environment and use the package parameter from the table. The local `.env` endpoint
settings must agree with the port override: `APP_PORT=8097`,
`WIPPY_URL=http://127.0.0.1:8097`, and the project's `APP_BASE_URL` and
`PUBLIC_API_URL` on port 8097. The app dependency supplies no details default.
Use `-o wippy.session:session_show_tool_details:default=full` for current and old-host launches, and
`-o wippy.session:session_show_tool_details:default=none` for switch-off. The old-session launch has
no `session_show_tool_details` override. Session 0.7.4 has no such entry, and
runtime 0.3.69a stops the boot with
`override errors: [no entry found for wippy.session:session_show_tool_details]`.

Session 0.7.4 has none of these settings. Published Session 0.8.x has only
`session_show_tool_details`. The `-o` argument sets its default, and the OS
environment variable `SESSION_SHOW_TOOL_DETAILS` still overrides it on 0.8.x.
An unused environment variable has no effect, but every `-o` override must name
an entry that exists. Recorded Session 0.7.4 availability and upgrade-seed runs
booted with the environment variable `SESSION_SHOW_TOOL_DETAILS=full`, which
Session 0.7.4 does not read.
Those runs establish boot compatibility only; they do not verify environment
override behavior on the current Session.
The current-cell capability check requires the effective visibility from the table.

After selecting and restarting a cell, run from the repository root:

```powershell
$env:WIPPY_URL = 'http://127.0.0.1:8097'
$env:TOOL_APPROVAL_DEV_FIXTURES = 'true'
$env:CALL_DETAILS_CELL = 'current' # or switch-off, old-host, old-session
pnpm test:e2e:call-details --list
pnpm exec playwright test e2e/call-details.spec.ts --project=chromium --workers=1
pnpm exec playwright test e2e/call-details-visual.spec.ts --project=chromium --workers=1
```

To run a call-details file in Firefox or WebKit, use `playwright.browsers.config.ts`
(see the measure commands above), for example
`pnpm test:e2e:browsers e2e/call-details.spec.ts --project=firefox --workers=1`.

With pnpm, pass `--list` directly. An extra `--` before it makes Playwright
treat the option as a positional argument and can start live tests. Listing
shows all files, including tests that will skip in the selected cell.

Install the dependencies declared in `package.json` with `pnpm install`, as
shown in the prerequisites. Use `pnpm exec tsc --noEmit -p tsconfig.json` for
type checking and `pnpm test:e2e:call-details --list` to list tests. Neither
command runs the live tests; run them after restarting the selected cell.

| Phrase and action | State |
|---|---|
| `lookup one` | Done; use Call Details Summary Fixture for summary-only arguments and result |
| `fail one` | Failed |
| `slow one`; optionally Stop | Running timer, pending result, final duration or stopped |
| `restart slow` | Running for ten minutes so the coordinator can interrupt it for restart recovery |
| `approval limit` | Eleven marked calls exceed the default ten-request cap; every approval is `limited` |
| `big result` | Cut preview, View all, full value and dialog |
| `masked email` | Input `email` marked `writeOnly`, masked as `[hidden: sensitive]` |
| `masked approval`; Approve | Masked pending and decided approval previews, also on Host 1.0.72 |
| `sensitive result` | Masked `/token`, with public `label` and `count` |
| `empty details`, `null details` | Empty string and captured JSON null |
| `private details` | Unmarked private call, no public row, name, arguments or event |
| `invalid details` | Malformed argument JSON, `invalid_arguments`, no dispatch; requires a restart to load the corrected fixture |
| `hidden details` | Tool result hidden; summary agent also proves the agent layer |
| `hidden error` | Result full and error none, with no error disclosure |
| `text details` | HTML and invisible Unicode rendered as escaped text |
| `fifty calls` | One round of 50 distinct record arguments, then the final reply |
| `approve one`; wait, Approve, Deny, or reason | Pending, approved, denied, denied with reason |
| `approve one` on Tool Approval Expiry Fixture; wait | Expired after 30 seconds |
| `grant tool`; Approve all | First manual approval, then Auto-approved |
| `approve one`; Stop or `steer: use a different record` | Cancelled or superseded approval |

The 50-call round uses two model steps, including the final reply. Session's
default turn limit is 1000. Its repeated-call limit of 50 counts repeated
identical rounds, so distinct arguments in one round need no override. The size
test delays delivery of real tool frames by 30 ms to make arrival measurable;
it does not fabricate those frames.

#### Call-details restart cycle

`call-details-approval-reload.spec.ts` covers cancelled and superseded approvals
with the switch off, and limited and unavailable approvals in both `current`
and `switch-off`. The unavailable case suppresses only outgoing approval UI
declarations on the real facade socket. The Session stores the outcome. The
limited case uses `approval limit` on the standard fixture agent.

Run one browser and one cell per restart cycle. Build and launch the selected
cell with the tool-approval fixture profile after the Lua fixture changes.
Keep its environment, overrides, executable, source and database unchanged
through the cycle. Use a new absolute handoff filename for each cycle. Its
parent directory must exist. The seed uses exclusive creation to protect an
earlier handoff.

From the Demo checkout, use the cell's normal `WIPPY_URL` and credentials:

```powershell
$DCELL = 'current' # repeat the cycle with switch-off and its matching instance
$env:CALL_DETAILS_CELL = $DCELL
$env:TOOL_APPROVAL_DEV_FIXTURES = 'true'
$env:CALL_DETAILS_RESTART_STATE_FILE = Join-Path (Get-Location) ".local/tmp/in-progress-2026-12-07-details-$DCELL-chromium.json"
$env:CALL_DETAILS_RESTART_PHASE = 'seed'
pnpm exec playwright test e2e/call-details-restart-seed.spec.ts --project=chromium --workers=1
```

The seed first creates the empty handoff file, so a wrong path or an existing
file fails before any call starts. Use a new file name for each cycle. It then
stores both session IDs and call message IDs, the cell, the Demo URL
(Playwright `baseURL`), the browser project and the timestamp. It leaves one approval pending and one slow
call running. After the seed process exits, the coordinator must stop the
instance before `restart slow` finishes its ten-minute wait. Stop it after a
failed or repeated seed too: each seed leaves a `restart-` call that holds one
of the four tool workers for ten minutes, and four of them block every
`slow one` test. Restart the same instance on the same database. Do not select
Stop in the chat or send another message. Then run:

```powershell
$env:CALL_DETAILS_RESTART_PHASE = 'verify'
pnpm exec playwright test e2e/call-details-restart-verify.spec.ts --project=chromium --workers=1
Remove-Item Env:CALL_DETAILS_RESTART_PHASE, Env:CALL_DETAILS_RESTART_STATE_FILE
```

The verify file checks `interrupted` before and after reload in both cells.
In `current`, it also reloads the slow call's session and checks the stored
`unknown` outcome, neutral edge, help-circle icon, Outcome unknown note and
caret. No recovery outcome is injected. The unknown test skips in `switch-off`
because that cell has no caret. Automatic retries are disabled for the pair.
The default suite discovers both files but skips them unless the phase is set.

`Checking…` is a pending call after an idle-turn signal, before REST settles it.
`Outcome unknown` requires a recovery outcome, not a disconnection. The
single-page recovery tests use labelled injected frames through
`page.routeWebSocket` on the real facade socket. The restart pair above checks
the stored outcome without injection. Missing-result availability uses an injected descriptor because
the current Session marks every successful return captured. Loading and failed
loading use a delayed history response and an injected envelope naming another
session. Visibility-revision invalidation uses an injected update while
a real View all response is held. Test names, screenshot filenames and the
visual index identify injected cases.

Every test captures console errors, page errors, failed requests and HTTP
errors through `e2e/helpers/capture.ts`. Call-details also rejects navigation-cancelled
requests and waits for network idle before navigation and reload. The current,
switch-off and old-host cells also
inspect every received socket frame and every session `get`/`messages` body
for internal fields, tool_call chunks, checkpoint summaries, private values and
unmasked fixture sentinels. The helpers save raw payload logs. The old Session
keeps its legacy payloads and is checked for compatibility only.

The live specs save payload logs, screenshots, the visual index and contact
sheets through `testInfo.outputPath()` and attach them to the test result.
Each test has its own directory under Playwright's configured `test-results`
folder, including its browser project and retry when applicable. Save evidence
before another run replaces that folder.
The corrected invalid-arguments fixture uses malformed JSON. The caller does not
validate values against `input_schema`, so the earlier numeric `record` value
ran successfully. Until the runtime restarts with the corrected fixture, set
`CALL_DETAILS_INVALID_FIXTURE_PENDING_RESTART=true` to skip only that functional
case. Remove the flag after the restart. The visual invalid-arguments state is
explicitly injected and does not prove the corrected fixture ran.

The visual matrix captures light and dark themes at 1280 and 390 px viewport
widths. It covers masked arguments/results, empty/null results, hidden results
and errors, escaped text, summary with the hidden-part line, dialog, 50 calls,
and labelled injected invalid arguments, recovery, visibility and load states.
Ordinary tools and approvals are excluded because they were captured separately.
Each visual test saves PNGs named `visual/<state>-<width>-<theme>.png`,
`visual-index.json` and `sheets/<group>.png` in its own output directory.
The index records each shot's source, row height, caret/Copy and focus-ring
clipping, overlaps, console/request problems and text contrast. Contact sheets
are grouped by tools, panels, dialogs, load states, size and recovery.
Measurements are saved before visual assertions fail. Thinking is phase 2 and
is outside this matrix.

## Attention availability and upgrade cells

Playwright configs load `.env` through `dotenv/config`. Process environment
values take precedence. Install the dependencies once from the Demo root. Use
`--ignore-workspace` when this checkout sits inside another pnpm workspace:

```text
pnpm install --ignore-workspace --frozen-lockfile
```

The coordinator prepares assets with `make.bat prepare-e2e`, boots each cell,
and supplies its URL and log path. Tests never start or stop Wippy or the Host.
The fixtures are installed only in `.local/e2e-runtime-tmp/src/app`.
Keep the `tool-approval-fixtures` profile for E08 and S8.3.

Set the visibility with `-o wippy.session:session_show_tool_details:default=full`
when launching the availability runtime. Leave this override out for
`session074` and `upgrade-seed`: Session 0.7.4 has no such entry, and the
runtime stops the boot on an override for a missing entry.

Common runtime arguments, from `.local/e2e-runtime-tmp`, are:

```text
run -c --config <absolute Demo .wippy.yaml> --config <absolute cell workspace config>
  --profile tool-approval-fixtures
  -o app:gateway:addr=:8086
  -o wippy.facade:fe_mode:default=compat
  -o wippy.facade:render_engine:default=iframe
  -o wippy.facade:fe_facade_url:default=http://localhost:5173
  -o wippy.session:title_function_id:default=app.attention_e2e:title
```

Add the package parameter of the cell from the table below, if it has one.

The workspace config sets the cell's Attention value (see below). It can also
replace the Session or agent with an unpublished build. Without a replacement,
the current modules are Session 0.9.14 and agent 0.5.25 from `wippy.lock`. The
Session 0.7.4 cells and `agent-old` need the older version pinned in
`wippy.lock`, `wippy install --refresh <module>` and `make.bat prepare-e2e`
before the launch. Afterwards, restore the lock, run `wippy install --refresh <module>`
again, and then run `prepare-e2e`.
The coordinator retains the database and encryption key across each seed/verify pair.
No test edits a database directly.
The first config is this checkout's `.wippy.yaml`, which declares the fixture
profile. The prepared runtime does not copy that file.

| `ATTENTION_AVAILABILITY_CELL` | Cell JSON before CSV quoting | Module and Host selection | Package parameter | Main phase expectation |
|---|---|---|---|---|
| `current` | A below | Current Session, agent and Host | `session_show_tool_details=full` | Full suite |
| `default` | `{}` | Current modules | `session_show_tool_details=full` | No Attention tools; one off notice and configuration fix WARN |
| `off` | `{"enabled":false}` | Current modules | `session_show_tool_details=full` | Same off expectation; also the restart phases |
| `host73` | A | Current Session and agent; facade URL `https://web-host.wippy.ai/webcomponents-1.0.73` | `session_show_tool_details=full` | No declaration means Attention hidden; public approvals still render |
| `host72` | A | Current Session and agent; facade URL `https://web-host.wippy.ai/webcomponents-1.0.72` | `session_show_tool_details=full` | Same legacy-Host expectation |
| `session074` | A | Session 0.7.4; current Host and agent | None (Session 0.7.4 has no such entry) | No availability capability or availability note; mutation tests skip |
| `agent-old` | A | Current Session and Host; agent 0.5.16 pinned in `wippy.lock` | `session_show_tool_details=full` | Marked inventory remains usable; strict offers no Attention consent actions |
| `upgrade-seed` | A | Session 0.7.4; current Host and agent | None (Session 0.7.4 has no such entry) | Run only `upgrade-seed` phase |
| `upgrade-verify` | A | Current modules, same seeded database | `session_show_tool_details=full` | Run only `upgrade-verify` phase |

Before launching `session074` or `upgrade-seed`, run
`node e2e/check-vendor.cjs session` from the Demo root. Before `agent-old`, run
`node e2e/check-vendor.cjs agent`. The main phase repeats the applicable check
before browser setup. A vendor mismatch fails with an instruction to run `wippy install`,
and a stale lock copy in `.local/e2e-runtime-tmp` with an instruction to run `make.bat prepare-e2e`.

Hosts 1.0.72 and 1.0.73 have no availability notice renderer. Their tests
require the stored notice and model note, and expect no notice DOM. Public
approval cards and decided rows are checked separately in S8.3.

A is the exact JSON value:

```json
{ "enabled": true, "messageContext": { "enabled": true, "defaultInclude": false }, "agentActions": { "enabled": true, "requireConfirmation": true }, "visualCapture": { "enabled": true } }
```

Set the value in the cell's workspace config as an `override`, not as an `-o`
argument. The `-o` parser uses CSV, and the JSON quotes need escaping there.
The override wins over the Demo dependency's own `attention` value:

```yaml
version: '1.0'
override:
  'wippy.facade:attention:default': '{"enabled":true,"messageContext":{"enabled":true,"defaultInclude":false},"agentActions":{"enabled":true,"requireConfirmation":true},"visualCapture":{"enabled":true}}'
```

For unpublished Session or agent builds only, add the required replacements to
the same file:

```yaml
workspace:
  replacements:
    wippy/session: <absolute Session checkout>/src
    wippy/agent: <absolute framework checkout>/src/agent/src
```

The `default` cell uses `'{}'` and the `off` cell uses `'{"enabled":false}'`.
Check the value after boot: `GET /api/public/facade/config` returns it.

Set these values in both the runtime and Playwright processes where applicable:

```powershell
$env:APP_PORT = '8086'
$env:WIPPY_URL = 'http://127.0.0.1:8086'
$env:APP_BASE_URL = $env:WIPPY_URL
$env:PUBLIC_API_URL = $env:WIPPY_URL
$env:SESSION_UI_ACTION_TTL_SECONDS = '120'
$env:SESSION_TOOL_APPROVAL_ENFORCEMENT = 'enforce'
$env:TOOL_APPROVAL_DEV_FIXTURES = 'true'
$env:WIPPY_LAYOUT = 'compat'
$env:WIPPY_ENGINE = 'iframe'
$env:WIPPY_ATTENTION_MODE = 'enabled' # disabled for default and off
$env:WIPPY_ATTENTION_VISUAL = 'true'
$env:ATTENTION_AVAILABILITY_CELL = 'current' # use the running cell's name
$env:WIPPY_LOG_FILE = '<absolute running-cell log path>'
```

The coordinator redirects runtime output to `WIPPY_LOG_FILE`; the environment
variable alone does not configure logging. In a restart pair, point the verify
run at the restarted process's own log: it counts only the lines written after
the restart.
Tests read WARN classifications, counts and their unique fixture flush marker,
and never attach log contents. The runtime log must include INFO messages for
the owner-checked `/attention-e2e/sessions/{id}/log-barrier` fixture endpoint.
Negative WARN checks wait for the session to be idle and for the marker to reach
the log before counting. S7.3 proves notice deduplication and no emitted WARN;
it cannot detect duplicate log attempts suppressed by the limiter.
One notice per group-vector change is mandatory. Physical WARN emission also
obeys the shared FR-017 limiter, so repeated keys across sessions can be
suppressed. Unchanged turns must add zero WARNs.

Run the main command separately for `current`, `default`, `off`, `host73`,
`host72`, `session074` and `agent-old`, using the corresponding environment:

```powershell
$env:ATTENTION_AVAILABILITY_PHASE = 'main'
pnpm test:e2e:availability
# Discovery only, without contacting Wippy:
pnpm test:e2e:availability --list
# Captures for current, light/dark, 1280/390 px, under test-results/:
$env:ATTENTION_AVAILABILITY_PHASE = 'visual'
pnpm test:e2e:availability
```

The config defines Chromium, Firefox and WebKit. Mutation tests name why they
skip outside `current`. Baseline and compatibility tests state their cell
expectations. No screenshot is accepted as evidence until the DOM assertions
have passed. Runtime configuration tests use a same-origin test parent that
embeds the Host with `iframe.html?waitForCustomConfig`. The parent answers
`get-config` and pushes later partial `set-config` messages with `$schema`.
Tests verify the
outbound `attention_availability` groups and reasons. The parent embeds the Host
at `${WIPPY_URL}/__e2e/host/iframe.html?waitForCustomConfig`. A Playwright route
serves the built HTML fetched from `${facade_url}/iframe.html`. The bootstrap's
relative `iframe-app.js` request is fulfilled with JavaScript that imports the
facade entry module, so its relative imports resolve on the facade server.
The Host's socket, API calls and component bundles use the
gateway origin. A route serves an empty SVG for `/vite.svg`. Other tests keep
the facade's top-level Host. S7.6, E07 and E17 use the managed entry in the same
parent with a collapsible chat panel. Collapse and expand keep the composer
mounted, unlike the compat close control, which removes it. Tests check the
mounted composer count and capture action results, session events and history.
All ordinary availability tests use the capture fixture's teardown assertion,
including observer tabs, and opt into WebSocket error capture. Named
forced-close, forced-reload and forced-tab-close steps allow only WebSocket
failures on the affected page and origin's Session join URL.

FR-030 holds a real inspection request while the attachment switch and the
one-send opt-out change. The read stays pending, completes normally, and the
next model step still offers reads. S7.10 and SC-009 hold reads before a routed
socket close, reload or tab close. Each loss checks the unavailable result,
the next model inventory and note, a late answer, and the next user turn.
Read requests use their own short deadline, not the confirmation timeout.
The observer connects before the read starts so setup cannot consume that deadline.
Run only one suite at a time against a cell because WARN counts share its log.

For restart, upgrade and rollback, run one browser per seed/verify cycle. Set an
absolute, unused state prefix under this checkout's `.local/tmp/`. The suite
adds `.chromium.json`, `.firefox.json` or `.webkit.json` and refuses overwrite.

```powershell
$env:ATTENTION_AVAILABILITY_BROWSER = 'chromium'
$env:ATTENTION_AVAILABILITY_STATE_FILE = '<absolute .local/tmp/tmp-a5-off prefix>'
$env:ATTENTION_AVAILABILITY_CELL = 'off'
$env:ATTENTION_AVAILABILITY_PHASE = 'restart-seed'
pnpm test:e2e:availability
# Coordinator restarts Session on the same database, retaining the off config.
$env:ATTENTION_AVAILABILITY_PHASE = 'restart-verify'
pnpm test:e2e:availability

$env:ATTENTION_AVAILABILITY_STATE_FILE = '<absolute .local/tmp/tmp-a5-upgrade prefix>'
$env:ATTENTION_AVAILABILITY_CELL = 'upgrade-seed'
$env:ATTENTION_AVAILABILITY_PHASE = 'upgrade-seed'
pnpm test:e2e:availability
# Coordinator stops 0.7.4 immediately, then boots the current Session on that DB.
$env:ATTENTION_AVAILABILITY_CELL = 'upgrade-verify'
$env:ATTENTION_AVAILABILITY_PHASE = 'upgrade-verify'
pnpm test:e2e:availability

$env:ATTENTION_AVAILABILITY_STATE_FILE = Join-Path (Get-Location) '.local/tmp/tmp-a5-rollback'
$env:ATTENTION_AVAILABILITY_CELL = 'current'
$env:ATTENTION_AVAILABILITY_PHASE = 'rollback-seed'
pnpm test:e2e:availability
# Coordinator boots Session 0.7.4 on the same database, retaining the current agent.
$env:ATTENTION_AVAILABILITY_CELL = 'session074'
$env:ATTENTION_AVAILABILITY_PHASE = 'rollback-verify'
pnpm test:e2e:availability
```

Before rollback seed, the coordinator must prepare the updated test fixtures
with `make.bat prepare-e2e`. The running cell does not receive fixture edits
automatically. FR-034 seeds `app.attention_e2e:availability_all_strict` in current,
switches the same session to `app.attention_e2e:availability_marked`, and completes
another turn with the stored strict policy still in effect. Verification on
0.7.4 checks a new strict-agent session and the stored strict session with its
marked agent still selected. Both messages must return
`tool_approval_config_invalid`, add no assistant row and make no deterministic
model call. An explicit probe token
records provider entry under `e2e/fixtures/app/attention_e2e/generate.lua`.
The owner-checked `GET /api/v1/attention-e2e/sessions/{id}/driver-calls?token=...`
returns only the invocation count. A successful marked-agent control must
record one call before either zero-call assertion. Keep the same URL, browser,
state prefix and database across the rollback pair. Use a new prefix for a rerun.

Stop the upgrade seed runtime within the Session's ten-second shutdown grace
after its last client leaves. The approval surface has a separate 120-second
disconnect grace. The dispatched fixture waits ten
minutes and records entry through the context repository before waiting.
Verification requires an unknown outcome and an unchanged invocation count.
The owner-only fixture readback endpoint exposes states and counts, never tool
arguments or results. The Q-b endpoint authorizes the session owner and sends a
trusted `message` to the open Session process, without browser authority.
The public `tool_asks_user` fixture uses its own dialog and owner-checked
consent endpoints. The browser helper mounts that fixture UI in the facade;
the tool waits for the recorded confirmation before returning. It uses no
Attention runtime capability and also works when Attention is off.

Run the deterministic Lua tests from the prepared app using a test-only node
with the same cell workspace config, not the live cell's database files:

```text
WIPPY_TEST_REQUIRE_CASES=1 wippy.exe test --config <absolute Demo .wippy.yaml> --config <absolute cell workspace config> --profile tool-approval-fixtures -o app:db:file=<dedicated fixture database> -o app:gateway:lifecycle.auto_start=false app.attention_e2e:generate_test
```

`wippy test` boots a test runtime. The coordinator owns that command too.
On PowerShell, set `$env:WIPPY_TEST_REQUIRE_CASES = '1'` before invoking it.

The suite maps S5.1 to S5.3, S6.1 to S6.3, S7.1 to S7.10, S8.1 to S8.3,
and E07 to E18 to test titles. E15 covers tool results, delegation results and
cross-tab steering continuations.
The central test map is maintained by the coordinator. Test discovery and
static checks do not constitute a passing runtime cell.

The B10 tests in `attention-availability.spec.ts` add stopped-card notes and a
mixed private/public model response for `current`, `host72` and `host73`. E07
uses the mounted chat's Close control, waits three seconds, checks the same
pending request in REST, and approves it once. FR-007 SC-001 uses the private
observer fixture in `current`. It holds the private call at the existing
owner-checked consent gate while a second tab and child session subscriber
observe the session. The tests scan complete WebSocket and child payloads and
check history and every frame during the call, after completion and after a
reload. Prepare the updated fixtures before these runs. Chromium, Firefox and
WebKit all run these cases. No extra sign-in is used for observing tabs.

## Thinking cells (P2-D7)

`playwright.thinking.config.ts` runs Chromium, Firefox and WebKit through the
facade. It starts no runtime or web server. The coordinator prepares the Demo
fixtures with the existing `make.bat prepare-e2e` workflow, builds the Host
assets, and owns the Wippy instance and browser runs. The normal Demo keeps
thinking off. No default configuration or `.env` value is changed by the suite.

Use the `tool-approval-fixtures` profile and `TOOL_APPROVAL_DEV_FIXTURES=true`.
The profile registers `thinking_full_agent`, `thinking_summary_agent` and
`thinking_none_agent` under `app.tool_approval_demo`. Their titles are
`Thinking Full Fixture`, `Thinking Summary Fixture` and `Thinking None Fixture`.
Each uses the deterministic provider, the call-details trait with its stated
thinking level, and the existing fixture tools and approval trait.

The cell controls the runtime settings. Set the same cell name in the
Playwright process. The suite checks capabilities and the effective session
level before sending a fixture phrase.

Session 0.9.0 and later use package parameters for these settings and
`details_viewer_check`. It does not read environment variables for them. Pass `-o wippy.session:<name>:default=<value>` at launch,
or set `parameters:` on the consumer app's `wippy/session` dependency (`ns.dependency`).

| `E2E_THINKING_CELL` | `session_show_thinking` | `session_thinking_stream` | `session_show_tool_details` | Expected text |
| --- | --- | --- | --- | --- |
| `live` | `full` | `live` | `full` | Full-agent deltas, then masked REST text. |
| `after-step` | `full` | `after_step` | `full` | Markers while running, then masked REST text. |
| `summary` | `summary` | `live` | `full` | Label and timer, with no thinking text. |
| `off` | `none` | `live` | `full` | No provider-thinking box or thinking stream. |

Keep `APP_PORT`, `WIPPY_URL`, `APP_BASE_URL`, `PUBLIC_API_URL`, the gateway
override and the facade URL consistent with the checkout's run card. Set
`SESSION_TOOL_APPROVAL_ENFORCEMENT=enforce`. The main cells use Session 0.9.14,
agent 0.5.25 and llm 0.5.36 from `wippy.lock`, with no workspace replacement,
and the Web Host 1.0.78 assets that facade 0.6.63 loads by default. Use the existing deterministic title fixture with
`-o wippy.session:title_function_id:default=app.attention_e2e:title`.
The token-rotation test reuses the existing same-origin parent harness and
`app.views:attention-tracer` from the prepared e2e runtime. The harness requires
the built Host `iframe.html` and entry modules, served from the facade URL.

Set `USERSPACE_USER_DEFAULT_ADMIN_EMAIL` and
`USERSPACE_USER_DEFAULT_ADMIN_PASSWORD` for facade sign-in. In `live` and
`after-step`, also seed a different local user with access to the public
fixture agents, then set `E2E_THINKING_SECOND_EMAIL` and
`E2E_THINKING_SECOND_PASSWORD`. Missing second-user credentials fail the
isolation test. The test reuses the facade login helper in a separate context,
checks different user IDs, and checks that the first session's REST reads are
denied. Expected denials use Playwright's request client. Browser traffic
still permits no failed request or HTTP error.

Every phrase accepts the existing `#<tag>` suffix. Tests generate a unique tag
and use it to identify answers, thinking and tool arguments.

| Phrase | Provider behavior |
| --- | --- |
| `think text`, `think summary`, `think progress` | Two deltas with the named kind, then a tagged answer. |
| `think withheld` | An empty thinking chunk and withheld metadata, then an answer. |
| `no thinking` | An answer with no thinking evidence. |
| `think steps` | Thinking, lookup, thinking, lookup, then an answer. |
| `think approve one` | Thinking and a tagged reply, then one invoice call that needs approval. |
| `think grant tool` | Two steps with thinking and an invoice call each. Approve all grants the tool, so the second call is auto-approved. |
| `think big` | Exactly 102400 UTF-8 bytes in 100 chunks, 50 lookup calls, then an answer. |
| `think inject` | Literal HTML, script and artifact tags, U+202E, U+200D and Markdown, then an answer. |
| `think slow` | Two chunks with a 20-second pause after each, so Stop can interrupt capture. |
| `think secret` | The existing writeOnly email tool, then thinking containing that exact email split across two chunks. |
| `think only` | Thinking with no answer or calls. Session must not store an assistant row. |
| `think error` | Thinking followed by a provider exception after two seconds. |

The provider makes no network calls. It sends `thinking`, answer `chunk` and
`tool_call` chunks to `contract_args.stream.reply_to` and `.topic`. Session
must drop raw tool-call chunks and create its own thinking markers. The
provider returns the complete concatenated text and kind in metadata. REST
text appears only in `details.thinking.text`. The live cell deliberately
demonstrates that split sensitive values can reach live deltas; the
`after-step` cell must expose only `[hidden: sensitive]` in the completed text.

Run the main and visual phases separately for every current cell:

```powershell
$env:E2E_THINKING_PEER = 'current'
$env:E2E_THINKING_CELL = 'live' # match the already running cell
$env:E2E_THINKING_PHASE = 'main'
pnpm test:e2e:thinking
$env:E2E_THINKING_PHASE = 'visual'
pnpm test:e2e:thinking
```

`thinking.spec.ts` checks wire filtering, REST projection, Host chat and the
actual `<wippy-chat>` on `/home/components?tab=chat`. Every executed test
checks that the chat element is defined and rendered. Console errors, page
errors, HTTP errors and failed requests fail teardown. Recovery tests hold
real REST responses or terminal socket notifications. Only the revision test
injects a content-free update. No test replaces provider text or a history row.
The permission test puts a probe string on the element's public `text`
property to prove that ancestor preferences cannot raise a summary row.
The suite covers edits to a composer draft and checks the next outgoing
message. The current Host has no message-edit control for a stored message.
Stopped, error and thinking-only steps have no stored assistant row, so their
reload assertions require no restored partial box.
Rows with no thinking evidence add no box, so `think steps` has exactly two
boxes. The Host shows no box for a `not_captured` row with kind `none` and no
measured duration. A `not_captured` row with a measured duration (a stopped
or failed step) keeps its box.

`thinking-visual.spec.ts` saves light and dark captures at 1280 px and 390 px
under `test-results/thinking`. It checks DOM state before each capture and
masks timer, duration-label and message-time text. Captures include hidden,
summary, full, withheld, not-captured, running, stopped and error states.
Screenshots are review artifacts, not approved baseline comparisons.

`thinking-approval-reload.spec.ts` covers T10-26 in `live`, `after-step` and
`off` with the current peer and main phase. It reloads pending, approved,
denied, denied with reason, expired, auto-approved, cancelled and superseded
approvals. Each approval follows provider thinking in the same reply. The
full-thinking fixture has steering and a 30-second approval timeout. The tests
check the approval state, label and icon before and after reload. Full cells
also check the step's thinking text and its position before the approval.
The off cell checks that thinking boxes and text are absent from the DOM and
REST history. Summary and compatibility cells skip this spec.

Prepare the updated fixtures with `make.bat prepare-e2e`, then restart the
matching run-card instance. From the Demo root, run
against that instance with the existing admin credentials:

```powershell
$env:WIPPY_URL = 'http://127.0.0.1:8097'
$env:TOOL_APPROVAL_DEV_FIXTURES = 'true'
$env:E2E_THINKING_PEER = 'current'
$env:E2E_THINKING_PHASE = 'main'
$env:E2E_THINKING_CELL = 'live' # full/live; instance th-live
npx --no-install playwright test -c playwright.thinking.config.ts e2e/thinking-approval-reload.spec.ts
# Repeat with after-step (full/after_step; th-after-step) and off (none/live; th-off).
```

Run compatibility cells separately with `E2E_THINKING_PHASE=main` and
`E2E_THINKING_CELL=live`:

| `E2E_THINKING_PEER` | Spec and coordinator setup |
| --- | --- |
| `old-session` | `thinking-old-session.spec.ts`. In `wippy.lock`, pin Session 0.8.0 (version and hash `24fdd5e9da9bd814e35e373aa600cdb086e908e3e06f92f427153e1b3c3279dc`), run `wippy install --refresh wippy/session` and `make.bat prepare-e2e`, and use no Session workspace replacement. Restore the lock afterwards. Of the Session details settings, pass only `-o wippy.session:session_show_tool_details:default=full`, and keep the other arguments of the live cell: Session 0.8.0 has no thinking or viewer-check entry, and the runtime stops the boot on an override for a missing entry. Use the Web Host 1.0.76 assets and llm 0.5.33. The spec checks the installed vendor digest and missing thinking capability. Answers and calls must work without thinking boxes. |
| `old-host` | `thinking-old-host.spec.ts`. Use Session 0.9.14 and llm 0.5.36 from `wippy.lock`, with facade URL `https://web-host.wippy.ai/webcomponents-1.0.74`. Use the live cell's runtime settings. Provider thinking must be ignored, while answers, calls, approvals and the existing `think demo` tag box work. |

## Phase 3 viewer check

The coordinator starts the cell with the Phase 3 Session and Host changes,
the deterministic thinking fixtures, and these runtime settings:

```text
-o wippy.session:session_show_tool_details:default=full
-o wippy.session:session_show_thinking:default=full
-o wippy.session:session_thinking_stream:default=live
-o wippy.session:details_viewer_check:default=true
```

The `user.hide_thinking` policy is already included in
`src/app/security/_index.yaml`. It denies thinking reads for the
`app.security:user` group only while `details_viewer_check` is on.
The admin's `admin.all_access` policy is unchanged.

```yaml
- name: user.hide_thinking
  kind: security.policy
  groups:
    - app.security:user
  policy:
    resources: '*'
    actions:
      - session.details.read
    conditions:
      - field: meta.part
        operator: eq
        value: thinking
    effect: deny
```

Seed a separate user in `app.security:user` with access to the thinking
fixtures. Set `E2E_THINKING_SECOND_EMAIL` and
`E2E_THINKING_SECOND_PASSWORD` in `.env`. Admin credentials use the existing
`USERSPACE_USER_DEFAULT_ADMIN_EMAIL` and
`USERSPACE_USER_DEFAULT_ADMIN_PASSWORD` variables.

Set `WIPPY_URL` and `APP_BASE_URL` to the running cell URL, and set
`WIPPY_LOG_FILE` to its absolute log path. Run against the existing cell:

```powershell
$env:E2E_THINKING_CELL = 'live'
$env:E2E_THINKING_PEER = 'current'
npx --no-install playwright test -c playwright.viewer-check.config.ts
```

The config selects only `thinking-viewer-check.spec.ts` in Chromium, Firefox
and WebKit. It retains `testMatch` when the coordinator's installed-browser
config replaces the projects. Run output goes to
`test-results/viewer-check-run`. The admin and user tests save 1280 px wide
screenshots to `test-results/viewer-check/<browser>-<admin|user>.png`.
The audit test reads the running cell log after requests settle and polls
for each owner's record for up to 10 seconds.

## Facade import map error

`facade-import-map-error.spec.ts` (G1-29) runs in the default suite. After
sign-in it answers `import-map.json` with HTTP 503 and reloads. It checks that
the facade shows the error page "Failed to load import map" with the URL and
the status, and that the browser never requests the Host bundle.

The check needs a facade with the import map error fix (wippyai/framework#327).
Until a facade release has it, replace `wippy/facade` in a workspace file with
a framework checkout that has the fix. The test fails when the served facade
lacks the fix. A compatibility run against facade 0.6.57 or older sets
`E2E_FACADE_IMPORT_MAP_FIX=optional`: the test then skips and names the reason.

## Adding tests

- Use `helpers/login.ts` (`loginAsAdmin`, `navigateHostTo`) to skip boilerplate.
  Credentials come from `.env` (loaded by `playwright.config.ts` via
  `dotenv/config`); missing env vars throw instead of falling back.
- The bridge demo page (`frontend/applications/iframe-demo/src/pages/bridge.vue`)
  mirrors every parent-side log line into `window.__bridgeLog` so tests can
  read interaction history without scraping the `<pre>`. The child srcdoc
  exposes `data-testid="child-post-btn"`, `child-request-btn`, and
  `child-request-result` for chained `frameLocator` access.
- Frame chain depth: `page → host iframe → iframe-demo iframe → bridge.vue
  <w-iframe> → child srcdoc`. Use `.frameLocator('iframe').first()` per level.
