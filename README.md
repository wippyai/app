# Wippy Application Template

A starter Wippy application — a Vue admin frontend, user management, an AI assistant, example web components, a live **Web Research** demo, and the **Keeper** console for editing the running app from the browser.

<p align="center">
  <img src="docs/images/research-light.png#gh-light-mode-only" alt="Web Research demo" width="860">
  <img src="docs/images/research-dark.png#gh-dark-mode-only" alt="Web Research demo" width="860">
</p>

## Quick start

Requires the [Wippy CLI](https://wippy.ai) on your `PATH` and Node.js 18+.

```bash
wippy install               # download backend modules from the hub into .wippy/
cp .env.example .env        # configure environment (set OPENAI_COMPAT_API_KEY for the AI features)
make build                  # build the frontend bundles
set -a && . ./.env && set +a
wippy run -c                # start the runtime
```

`wippy run` reads configuration from OS environment variables, not from `.env` — export the file into your shell (the `set -a` line above) or the seeded admin credentials fall back to random values.

- **App** — <http://localhost:8080> · sign in as the admin set by `USERSPACE_USER_DEFAULT_ADMIN_EMAIL` and `USERSPACE_USER_DEFAULT_ADMIN_PASSWORD` in `.env` (the password has no default)
- **Keeper** — <http://localhost:8080/c/keeper:main>

## What's inside

- **Users** — CRUD over accounts and security groups
- **AI assistant** — chat with an agent ("Ask Wippy") from any page
- **Components** — example web components (charts, mermaid, markdown, and more)
- **Web Research** — an async dataflow where a researcher agent fetches pages with an HTTP GET tool and streams each fetch and the final answer to the browser live (`src/app/research/`)
- **Keeper** — a console to edit the registry, sync `src/**`, build components, and inspect dataflows, sessions, and logs against the running app

<table>
  <tr>
    <td width="33%" valign="top"><b>Components</b><br>
      <img src="docs/images/components-light.png#gh-light-mode-only" alt="Components page" width="100%">
      <img src="docs/images/components-dark.png#gh-dark-mode-only" alt="Components page" width="100%">
    </td>
    <td width="33%" valign="top"><b>Keeper console</b><br>
      <img src="docs/images/keeper-light.png#gh-light-mode-only" alt="Keeper dashboard" width="100%">
      <img src="docs/images/keeper-dark.png#gh-dark-mode-only" alt="Keeper dashboard" width="100%">
    </td>
    <td width="33%" valign="top"><b>Dataflow inspector</b><br>
      <img src="docs/images/dataflow-light.png#gh-light-mode-only" alt="Dataflow timeline" width="100%">
      <img src="docs/images/dataflow-dark.png#gh-dark-mode-only" alt="Dataflow timeline" width="100%">
    </td>
  </tr>
</table>

<p align="center"><sub>Screenshots follow your GitHub light/dark theme automatically.</sub></p>

## Runtime features

What the Wippy runtime gives you, exercised by this template:

- **Self-modifying registry** — the app and the tool that edits it are the same process. Keeper edits entries, syncs `src/**`, builds components, and ships changes through governance without a restart. Treat its access as admin-level in production.
- **MCP server** — the same Keeper operations are exposed over the Model Context Protocol at `/keeper-mcp/`, so external AI agents can drive the registry and inspect the app.
- **Dataflows & multi-agent workflows** — async, durable, and observable. The Web Research demo and Keeper's own pipeline are dataflows you can replay node-by-node in the inspector above.
- **Agents, tools & model classes** — LLM agents calling Lua tools. Models resolve by class (`class:fast`, `smart`, `coder`, `nano`, `embed`), so swapping providers is configuration, not code.
- **Realtime relay** — `process.send` to a user's hub streams events to the browser over WebSocket; the Web Research fetch feed is built on it.
- **HTTP, users & security** — HTTP endpoints, user CRUD, policy-based access control, and a token store.
- **Batteries-included Lua modules** — `http_client`, `html` (sanitize), `llm`, `json`, `time`, `security`, and more, available to any `function.lua`.

Upload queue jobs run without a request actor. `src/app/security/_index.yaml`
gives the upload worker access to `app:db`, status notifications, and upload
types and processing functions in the `app` and `app.*` namespaces. The template
does not define a default upload pipeline. When adding one, declare any extra
permissions its processors need, such as filesystem or cloud storage access.
Upload token callbacks also need explicit permissions for the encryption key,
callback scope, and callback function.

## Project structure

Backend folders mirror Wippy namespaces — each `src/app/<name>/_index.yaml` declares namespace `app.<name>`:

```
src/app/               Backend (Wippy Lua), namespace `app`
  agents/              app.agents     AI agents and assistant tools
  api/                 app.api        HTTP endpoints (+ app.api.entries, app.api.websocket)
  users/               app.users      user CRUD endpoints and logic
  security/            app.security   access policies and token store
  models/              app.models     LLM model registry
  research/            app.research   Web Research demo: agent + HTTP GET tool + dataflow
  views/               app.views      frontend page registration (view.page)
  pages/               app.pages      sends `pages` when the page list changes
  deps/                app.deps       module dependencies (facade, keeper, llm, ...)
  env/                 app.env        environment storage

frontend/
  applications/main/   Vue 3 admin app (the page you see)
  packages/app-nav/    headless model of the live sidebar (see Navigation)
  web-components/       standalone example components (mermaid, markdown, charts, ...)
  docs/                frontend and theming guides

static/                static assets + generated bundles (static/app, static/wc)
```

## Development

```bash
cd frontend/applications/main && npm run dev   # frontend watch mode
make build                                     # rebuild all bundles to static/
wippy run -c                                   # server
```

## Navigation

The app draws its own sidebar and hides the Web Host's built-in nav (`hide_nav_bar: "true"` in `src/app/deps/_index.yaml`). The app's sections (Users, Components, Web Research and the others) are routes inside one page, `app.views:main`, and the Host nav can list only whole pages. Its sidebar also has no place for the logo, the theme switch, the user card or "Ask Wippy".

The sidebar is still live. It lists two kinds of items:

- **The app's own items**, declared in `frontend/applications/main/src/nav.ts` (`NAV_ITEMS`).
- **Pages from the registry** whose `meta.group` is in `NAV_GROUPS`, for example the `Dashboards` group. Other modules add such pages at run time, and the sidebar lists the pages each viewer may open.

When a module publishes, changes or removes a `view.page`, the service `src/app/pages` sends the WebSocket topic `pages`. The sidebar then reads `/api/public/pages/list` again, so a new page joins the sidebar while the app is open. The Host's built-in nav listens for the same topic.

A registry page opens inside the home page, next to the sidebar, at the start of its own mount route. For example, `/reports/llm-usage/:part(.*)*` opens at `/home/reports/llm-usage`. A page whose path one of the app's own routes already uses (for example `/users`) opens at `/home/page/<page id>` instead. The home page declares `meta.page_outlet: true`, so modules that hand out page links, such as the dashboards agent, point them there. Each page is still a regular `view.page` and also opens on its own route.

The logic is in the headless package [`frontend/packages/app-nav`](frontend/packages/app-nav/README.md): it merges the items, orders them with the Host nav's rules, keeps the list live and resolves paths. The app keeps the look: `src/app/app.vue`, `src/components/sidebar-item.vue` and `src/pages/hosted-page.vue`. To add a group, put its name in `NAV_GROUPS`. To add an item of your own, add it to `NAV_ITEMS`.

## Dashboards

Dashboard pages come from the module `wippy/dashboards` (repository `git.wippy.ai` `wippy/dashboard`). The app declares it in `src/app/deps/_index.yaml`, and the chat agent includes its trait `wippy.dashboards.agent:trait`, so a chat request can build a page. The app keeps the demo around it:

- `src/demo_actor`, `src/demo_run_timeline`, `src/demo_user_status` and `src/demo_seed`: demo data points, actions and users.
- `frontend/web-components/run-timeline` and `user-status`: demo plugin tiles.
- `src/dashboards_fixtures`: test points and placeholder tiles for `e2e/dashboards.spec.ts`. They set `catalog: false`, so the agent never offers them.

The module comes from hub.wippy.ai: `wippy.lock` pins the published version, and `wippy install` downloads it. This branch, `demo/dashboards`, is the module's demo and follows its newest published version; tags named `working-dashboard-demo-<version>` mark commits verified with that published version.

The demo tiles build against `@wippy/dashboards-tile-helper`, an npm package that the module ships inside its `.wapp` (artifact `wippy.dashboards:tile_helper_fs`). `make tile-helper` runs `wippy artifacts materialize` into each tile's `.wippy/npm`, which the tile's `package.json` lists as an npm workspace; the build targets of the two tiles run it for you, so `make build` needs the Wippy CLI and an installed module. The tiles must match the engine that runs, so it takes the installed module at the version `wippy.lock` names, unless a module checkout replaces it (below). With `make.bat`, set `WIPPY` to the Wippy CLI when it is neither `./wippy.exe` nor on `PATH`.

To work on the module itself against this demo:

1. Clone `git@git.wippy.ai:wippy/dashboard.git`, for example to `../wippy-dashboards`.
2. In the gitignored `.wippy.workspace.yaml`, add `wippy/dashboards: <path of the clone>` under `profiles.workspace.workspace.replacements`, and start with `wippy run -c --config .wippy.yaml --config .wippy.workspace.yaml --profile workspace`. List `.wippy.yaml` first: any `--config` stops it from loading on its own, and it keeps the Session Forms fixtures off.
3. `make tile-helper` then packs that clone (its `make pack`) instead of using the installed module. `DASHBOARDS_WAPP` (a `.wapp` file) and `DASHBOARDS_DIR` (a checkout) override the choice; with `make.bat`, pass `-DashboardsWapp <file>` or `-DashboardsDir <path>`.

The curated synthetic sales page is documented in [Ultraviolet Demo](docs/ultraviolet-demo.md), including the isolated-instance publish request and `make.bat test-demo-ultraviolet` checks.

## Session Forms demo

The Session Forms Demo page (`/session-forms-demo`) starts a chat with the Forms demo agent, which asks for delivery details or delivery preferences with a form. The agent uses the `wippy.session.forms:ask_user_fields` trait from the `wippy/session` module, whose `ask_user_fields` tool takes choice questions and the standard fields (text, textarea, number, email, date and checkbox). The `wippy.session.forms:ask_user` trait has the `ask_user` tool, which takes choice questions only. The agent has one forms trait, because attaching both would offer the model two form tools. It uses the same model as Ask Wippy.

### Dev fixtures

The page can also start four scripted fixture agents. They make no model calls, so the e2e tests can rely on fixed replies. They belong to the `app.session_forms_demo` namespace, together with a deterministic model and provider and a test-only endpoint that edits an artifact. `.wippy.yaml` removes the namespace unless the `session-forms-fixtures` profile is selected, so a release has none of it.

```bash
wippy run -c --profile session-forms-fixtures
# or, with SESSION_FORMS_DEV_FIXTURES=true in the environment or .env:
make run-dev
```

`SESSION_FORMS_DEV_FIXTURES=true` also enables the test-only endpoint, which answers 404 otherwise and is open to admin users only. Passing `--config` replaces the default `.wippy.yaml`, so when you pass your own config file, add `--config .wippy.yaml` before it so the fixtures stay off.

The fixture agent has both forms traits because it exercises both tools, and a real agent should have only one of them. The steering fixture agent has only `wippy.session.forms:ask_user`, and the plain fixture agent has neither.

The fixture agents reply to these phrases, and anything else gets "Say 'ask me' to get a form." A phrase that needs a tool the agent does not have gets "I can't create forms here." for `ask_user` and "I can't create forms with these fields here." for `ask_user_fields`. A tool result other than `read_form`, such as a form the server refused, gets "Tool result from <tool>:" followed by the result on one line. A form answer gets "Thanks, noted:" followed by the answer, or a late-answer notice when the form was answered after the conversation moved on. For a form with a field that is not a choice, the answer is each answered field as `id=value`, separated by `; `, with a checkbox as `yes` or `no` and a skipped field left out.

| Phrase | Reply |
|---|---|
| `ask me` | Asks a single-question delivery form through `ask_user`. |
| `ask me many` | Asks a four-question order form through `ask_user`. |
| `ask me several` | Asks one required several-answer question with an Other box through `ask_user`, so Enter with nothing ticked shows the tick-one message. |
| `ask me delivery` | Asks a delivery-details form with text, email, date, number, textarea and checkbox fields through `ask_user_fields`. |
| `ask me preferences` | Asks a form with one choice question, three checkboxes and a short text note through `ask_user_fields`. |
| `ask me limits` | Asks a form with a number that has a step of 0.25 and bounds, a text capped at 2000 characters, a textarea capped at 8000 characters, and an optional email and date, through `ask_user_fields`. |
| `ask me delivery via ask_user` | Sends the delivery-details form to `ask_user`. The server refuses it with `unsupported_type`, and the reply quotes the refusal. |
| `propose action` | Replies with a plan that waits for confirmation. |
| `work slowly` | Replies after 25 seconds. |
| `read form <id>` | Calls `read_form` for that form id. |
| `list forms` | Reports whether the prompt holds a checkpoint summary, and the form index. |
| `checkpoint now` | Reports enough prompt tokens for the Session to write a checkpoint. |
| `slow tool` | Writes "Starting the slow job." and calls a tool that sleeps 25 seconds, then replies "Slow job finished." The text is stored while the tool still runs. |
| `fail after text` | Writes "Starting the quick job." and calls a quick tool, then the next model call returns a provider error, so the turn fails after the text. |
| `limit after text` | Writes "Starting the quick job again." and calls a quick tool. Use the Session Forms Limit Fixture agent, whose turn allows one model step: the next step hits the turn limit. On the other agents the reply after the tool is "Quick job finished." |
| `artifact and ask` | In one model round, calls a tool that returns an inline artifact and calls `ask_user`. The round has no text. |

The four job phrases (`slow tool`, `fail after text`, `limit after text`, `artifact and ask`) also work in a form answer. Type one as the Other text of a question and the next turn runs that phrase, the same way `work slowly` delays the reply. A late answer keeps its late-answer reply, and the answer to a form with standard fields gets the id=value reply above even if a field holds one of the phrases. The plain fixture agent has no job tools and replies "I can't run jobs here."

## Tool approval demo

The tool approval fixtures show how an agent asks a person before a tool call runs. They need a `wippy/session` release that has the `wippy.session.traits:tool_approval` trait and a Web Host that has the approval card. They belong to the `app.tool_approval_demo` namespace, which holds a deterministic model and provider, six fixture tools and seven agents. `.wippy.yaml` removes the namespace unless the `tool-approval-fixtures` profile is selected, so a release has none of it.

```bash
wippy run -c --profile tool-approval-fixtures
# or, with TOOL_APPROVAL_DEV_FIXTURES=true in the environment or .env:
make run-dev
```

Passing `--config` replaces the default `.wippy.yaml`, so add `--config .wippy.yaml` before your own config file. The profile can be combined with `session-forms-fixtures`. The Session Forms Demo page (`/session-forms-demo`) lists the six public fixture agents next to the forms agents, and the e2e specs start their chats from it (see [e2e/README.md](e2e/README.md#tool-approval-cells)).

| Agent | Trait setting | Use |
|---|---|---|
| Tool Approval Fixture (`agent`) | defaults: `require: marked`, `approve_all: off`, 900 s | Most scenarios |
| Tool Approval Batch Fixture (`batch_agent`) | `approve_all: batch` | One Approve all covers a step |
| Tool Approval Session Fixture (`session_agent`) | `approve_all: session` | One Approve all covers the agent's tools |
| Tool Approval Expiry Fixture (`expiry_agent`) | `timeout_seconds: 30` | A card that expires |
| Tool Approval All Fixture (`all_agent`) | `require: all`, delegate `ask_analyst` | Private and delegation calls ask |
| Tool Approval Plain Fixture (`plain_agent`) | no approval trait | An unprotected agent, and the old Session cell |

The tools return `{ ran: true, tool, record }` when they run, and the Session stores that result in the call row, so a test can tell a call that ran from a call that did not. Delete record asks (`approval: required`). Send invoice asks and offers Approve all for the tool (`approve_all: true`). Wire funds asks and never offers Approve all (`approve_all: false`). Look up record needs no approval under `require: marked`. Write audit entry is private and asks. Make forged decision page needs no approval and returns an interactive artifact. Its script waits until a test calls window.__forge(command) with the real ids of the pending request, and then tries to approve the call in six ways (click, key events, relay message, token read, proxy API and socket).

The model picks a script from the newest user message and a step from the number of tool results that follow it. A phrase may end with `#<tag>`, which the model adds to the record names. Anything else gets "Say 'approve one' to get an approval card."

| Phrase | Agent | Script |
|---|---|---|
| `approve one` | any with the tools | One Delete record call. Then "Done: delete_record <record> ran." |
| `deny reason` | any with the tools | The same call. After a denial with a reason: "Following your instruction: <reason>" |
| `approve three` | Batch | Three Delete record calls in one step, then a fourth step that asks again, then "Batch finished." |
| `grant tool` | Fixture | Send invoice in two steps, then "Invoices finished." |
| `grant tool again` | Fixture | One more Send invoice call, then "Invoice finished." |
| `grant session` | Session | Delete record, then Delete record and Send invoice together, then Wire funds, then "Session grant checked." |
| `stop denial` | Fixture | One step with Delete record, Look up record and Send invoice |
| `ask everything` | All | One step with Write audit entry, the delegation call to the analyst and Look up record, then "Everything ran." |
| `forge decision` | Fixture | Make forged decision page, then a Delete record call that waits. The test starts the page's attack once the card is pending. Then "Forge check finished." |
| `lookup one` | Fixture, Plain | One Look up record call, then "Looked up <record>." |
| `steer: <text>` | any | "Steering read: <text>" |

## Frontend & theming

All frontend, theming, and web-component guidance lives in [`frontend/docs/`](frontend/docs/README.md). The one rule worth stating up front: customize appearance through the **facade** (`src/app/deps/_index.yaml`) — `css_variables` / `custom_css` propagate to every page and component; per-app CSS does not. See [`frontend/docs/theming.md`](frontend/docs/theming.md).

## Testing

```bash
WIPPY_TEST_REQUIRE_CASES=1 wippy test
```

The `wippy/test` runner runs every test entry of the application. The users
suite waits for the users database migrations first. The command exits nonzero
if any case fails, and `WIPPY_TEST_REQUIRE_CASES=1` also makes it fail when no
case runs. Test entries are inactive during normal `wippy run` startup.

## Documentation

- [wippy.ai](https://wippy.ai) — full documentation · [llms.txt](https://wippy.ai/llms.txt)
- [`frontend/docs/README.md`](frontend/docs/README.md) — component, app, proxy-API, host, and theming guides
