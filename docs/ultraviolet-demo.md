# Ultraviolet demo

The RC2.5 page on branch `rc2-5-demo` uses ten synthetic point bindings and thirteen tiles. The spec is `src/demo_actor/ultraviolet.lua`. The fixed fixture, readers and declarations are in `src/demo_ultraviolet/`. Readers do not use application data, SQL, a clock, network access or writes. Invalid model and date arguments fail closed.

The page requires the integrated BOARD, KPI and ECharts module changes in the shared RC2.5 rebuild interface. CLI tests validate data and the test publication adapter. Live publication, rendered sizes and theme propagation require the lead checks below.

## Composition and renderer contract

The header shows the fixed period, workspace scope, Demo data disclosure and Model control. Model has no empty-string default, so initial and cleared states use the same null reset contract. The renderer supplies one reset option; the options point supplies six nonempty model IDs.

At a board width of 1140 px or more, the quiet growth rail and analysis use a 3:9 split. The growth tile reserves 428 px of height within its rail and uses `hero_size: 100`. Fixture context and methodology fill the rail below it. Analysis stacks below that width, with separate layouts above and below 700 px. The daily plot is the only tile with aurora, grain and luminous edges. Spend and sessions use the module's `support` size. Token counts follow the token chart in one layout group at every breakpoint.

| Tile | Type and treatment | Point |
| --- | --- | --- |
| model_picker | control.select, inline header | model_options through Model |
| growth | kpi, hero size, quiet surface | summary |
| daily | chart.echarts, area, glow, missing zero, hero surface | daily_calls |
| daily_context | text, quiet | daily_context |
| weekly | chart.echarts, stacked_area, missing observed, grain week | weekly_calls_by_model |
| adoption | chart.echarts, ring | adoption |
| spend | kpi | summary |
| sessions | kpi | summary |
| tokens | chart, doughnut | token_kinds |
| token_counts | text, quiet, four exact counts and total | token_counts |
| stats | stats, quiet | summary |
| supporting | text, quiet | supporting |
| report_context | text, quiet, fixture end and read-time meaning | report_context |

The ten bindings are `summary`, `daily_calls`, `daily_context`, `weekly_calls_by_model`, `model_options`, `adoption`, `token_kinds`, `token_counts`, `report_context` and `supporting`. Point limits count keys in `spec.data`, including unused aliases. KPI details remain both at the top level and in `options.details` for the shared interface and current renderer.

The host declares `wc-echarts` next to `wc-chartjs`, exactly as app-template-raw commit `2303692` does: component `wippy-swiss/echarts`, version `>=v0.0.0`, parameter `server = app:gateway`. The lead owns the workspace replacement and lock files.

The renderer contract is in the module's `src/components/_index.yaml` and `src/docs/contracts/tile-v1.md`. Daily and weekly use x/y mappings and optional series. Daily counts use `missing = "zero"`; weekly counts use `missing = "observed"` and `grain = "week"`, so the renderer must retain twelve dates without inserting intervening zeroes. Weekly dates are named `week_start`, and the chart title gives the covered range and says partial weeks are omitted. Adoption supplies one scalar-frame row with measures `value = 384` and `total = 480`. Its centre shows 80% and "seats active". Its denominator reads "384 active / 480 licensed". Daily options declare `annotations = [{ x = "2026-10-15", label = "Support rollout" }]`. Nearby text states "illustrative timing, not evidence of a cause".

The facade gives time plots a local 500 px minimum and horizontal scrollbars, without a permanent right-edge shadow. Context and the module's overflow cue name the scroll action. The header groups the badge with its note and puts Model beside Refresh. Inline controls retain the module's 68 px minimum height and visible focus outline. The ring keeps its normal width. Header content uses the same 22 px leading inset as frame content under the current 12 px margin and 10 px padding contract. The module owns frame metrics. Methodology remains a labelled quiet text tile. Report context states the fixture end and read-time meaning. `footer: report` consolidates routine times below the report, while tile refresh controls retain source details and stale or partial marks remain visible.

Phone stats reserve 372 px, including the unchanged 68 px frame allowance, for the audit's measured 294 px of content. Exact counts reserve 224 px for the measured 143 px text. The eight summary readings use `columns: 8`, capped by the module at four and two columns on narrower tiles. Mini's exact-count total reads 99.2M; the numeric summary retains its fixed billions unit because the stats contract has no automatic unit selection.

Chart slots reserve 392 px to meet the current module's 320 px content minimum plus the 68 px frame. The Chart.js consumer retains a 200 px internal plot minimum, so its surrounding title and wrapping legend need this space. The token chart and exact counts occupy a 616 px group. The desktop layout ends after its 1564 px analysis row and 180 px summary strip; context and methodology use the rail rather than adding full-width rows.

Sales navigation permits the canonical Ultraviolet, LLM usage, App activity and LLM calls routes, plus Overview and People. Other pages remain reachable by their existing routes. The full page list still serves the route resolver.

## Reconciled data and scope

The selected 90 days, 28 Aug to 25 Nov 2026, contain 1,240,000 calls. The prior 90 days, 30 May to 27 Aug, contain 898,550. Growth rounds to +38%. Seed `20261126`, version `demo-ultraviolet-v1` and model-cell checksum `121381278` are unchanged.

Models sum to 2.48B tokens and $8,940 estimated USD, versus $7,440 prior spend. Spend is 74.5% of a $12,000 workspace budget. Cost per 1,000 calls is $7.21 versus $8.28, about 12.9% lower. Costs are scenario allocations, not provider prices.

Disjoint token kinds are prompt 1.20B, completion 480M, cache read 720M and cache write 80M. Cache share is read plus write divided by all tokens: 800M / 2.48B = 32.3%. Weekly ribbons cover 31 Aug to 22 Nov 2026, twelve complete Monday to Sunday weeks. Partial weeks are omitted, so weekly totals differ from full-window calls.

Model changes growth, both call totals, daily and weekly calls, spend, unit cost, tokens and cache share. Memberships, sessions, people, outcomes and latency stay All models. Workspace readings are 384 / 480 seats, 84,500 sessions versus 68,000 prior, 312 weekly active users, 99.2% success, 0.3% rejected, and p50/p95 latency of 1.2/3.4 seconds. The illustrative 15 Oct rollout does not establish a cause for growth.

The fixture ends 25 Nov 2026 UTC. Computed timestamps mean read time. Data-as-of remains unknown in the point envelope.

## Validation

From this worktree:

```powershell
$env:WIPPY = 'C:/Projects/wippy-dashboards/.local/bin/wippy-0.3.68a/wippy.exe'
.\make.bat test-demo-ultraviolet
.\make.bat build-app-main
```

The pure CLI suite checks arithmetic, every model, declarations/examples, exact token labels, the point budget, every layout, ECharts mappings/options, ring data, and publication acceptance/refusal through the test stub. It also runs the module's actual sizing checker against its current descriptors. The target prepares eighteen byte-verified inputs in `.local/tmp/tmp-ultraviolet-tests`; it starts no app services or database. `DASHBOARDS_DIR` can select the module source; otherwise the preparation script reads the local workspace replacement or installed module. Permissions, route collisions, transactions and idempotency storage still require the engine.

Iteration 4 passes 29/29 pure CLI cases on 27 Nov 2026, including the actual module size claims with no `slot_too_small` warnings. Switching sessions to the supported `support` size initially exposed a 308 px slot minimum; every layout now supplies 308 px. The final module chart minimum also required increasing chart slots to 392 px. The suite checks the presentation options against the active module declarations, all eight phone readings, exact All and mini token counts, `week_start`, report footer acceptance, hero and support options, and all layouts. An isolated CSS fixture passes 26 light/dark text and header checks and reproduces the audit's 143 px token text measurement. Its actual-control lifecycle, consumer fonts and interactive states still need live acceptance after the module is built and the page is published.

No host application bundle changed in iteration 4. The facade reads the edited theme CSS directly. The module lane owns its component builds. The pure CLI suite uses Wippy's loader to parse the edited point declarations and the active module catalogue.

## Exact lead browser checks

Live browser acceptance is pending integration. Use only the isolated instance at port 8096 and its `.local/wippy-run.md`. Do not publish to 8086.

1. Integrate and build the module lanes. Follow the run card's preflight/restart/check procedure to load dependency and Lua changes. Publish with authenticated `POST /api/v1/demo/build?page=ultraviolet`. Require one result, ID `demo_ultraviolet`, a completed revision and no `slot_too_small` warning in any layout. An `applying` result is pending.
2. Open `http://127.0.0.1:8096/home/dash/ultraviolet` with a fresh cache query. Check light and dark at outer widths 1440, 768 and 390 px. Record board width because the sidebar can change the active layout. Also check board-width boundaries 699/700 and 1139/1140. Require thirteen tiles including one inline control, one luminous daily card, paired dated baseline totals on the phone, and no clipped text or vertical inner scrolling in any tile. At the 257 px desktop rail content width, require a hero value at least as large as the phone's 90 px. Check that context and methodology fit in the desktop rail.
3. In both modes, open Model, focus an unselected option, select GPT-4.1 mini, then use All, Clear and Clear all. Require one labelled reset option, no blank row or null chip, an unclipped 68 px control beside Refresh, readable selected/focused colours, and restored +38% with 1,240,000 / 898,550 calls. Require no overlap with the selected chip. In All and mini at 390 px, require all eight stats readings without inner scrolling. Repeat all six models; require 80% and 384 / 480 to remain constant while call/cost/token values change.
4. Confirm rendered `<wippy-echarts>` elements in daily, weekly and adoption. Check area glow/fading fill, twelve weekly observations with continuous stacked ribbons, the 15 Oct annotation, a neutral ring remainder, themed axes, stable series colours across filter/reset, an 80% centre and the full denominator. Confirm exact-data tables remain available. Check the token doughnut beside Prompt 1.2B, Completion 480M, Cache read 720M, Cache write 80M and Total 2.48B. At phone width, scroll both time plots to their final date. Require plot width at least 500 px, visible scrollbar and overflow cue, with no permanent right-edge shadow or board-wide horizontal overflow.
5. Probe actual overlay and selected-option consumer roots. Light overlay: `#fcfaff`; selected: `#e4d8ff` / `#582b9b`; focused selected: `#d8baff` / `#442073`. Dark overlay: `#19132c`; selected: `#2c1d48` / `#d3a4ff`; focused selected: `#482968` / `#fbf4ff`. Check menu colours, 22 px leading content alignment, Figtree text and canvas fonts, summary readings and complete methodology. Require one report read time, accessible per-tile source details and refresh, and visible stale/partial/error states. Verify weekly captions, tooltips and table headings say week starts or covered weeks through 22 Nov. Check console and failed network requests.
6. At 390 px, open Menu, navigate, reopen and press Escape. Require close/focus return and no development, fixture or timestamp navigation entries. At desktop, collapse and expand the sidebar. Open a known excluded development route directly to verify routing remains intact.
