# Ultraviolet demo

The RC2.5 page on branch `rc2-5-demo` uses nine synthetic point bindings and twelve tiles, including the header control. The spec is `src/demo_actor/ultraviolet.lua`. The fixed fixture, readers and declarations are in `src/demo_ultraviolet/`. Readers do not use application data, SQL, a clock, network access or writes. Invalid model and date arguments fail closed.

The page requires the integrated BOARD, KPI and ECharts module changes in the shared RC2.5 rebuild interface. CLI tests validate data and the test publication adapter. Live publication, rendered sizes and theme propagation require the lead checks below.

## Composition and renderer contract

The header shows the fixed period, workspace scope, Demo data disclosure and Model control. Model has no empty-string default, so initial and cleared states use the same null reset contract. The renderer supplies one reset option; the options point supplies six nonempty model IDs.

At a board width of 1120 px or more, the quiet narrative rail reserves 292 px, leaving 248 px of hero content after the unchanged frame allowance. The growth tile reserves 428 px and uses `hero_size: 112`. The facade retains hero caps of 112/92/90 px for desktop/tablet/phone, 48 px support values, 30 px baseline values and 14 px labels. Analysis stacks below 1120 px, with separate layouts above and below 700 px. A 1366 px window has a 1130 px board and gets the desktop rail. A 1280 px window has a 1044 px board and keeps the tablet composition.

Desktop boards below 1144 px use two support columns with token counts beside their chart below the KPIs. Wider desktops fit three support columns and put counts under the token chart. A shared guide joins stacked token marks and readings. The daily plot retains the aurora and grain, and its shared surface includes the context sentence. Context and methodology share one narrative text region beneath growth. The rail remains in normal scroll flow because its panels are positioned independently and its 812 px content exceeds the usable height of shorter windows. No sticky behavior is applied.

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
| supporting | text, quiet, report context and methodology | supporting |

The nine bindings are `summary`, `daily_calls`, `daily_context`, `weekly_calls_by_model`, `model_options`, `adoption`, `token_kinds`, `token_counts` and `supporting`. Point limits count keys in `spec.data`, including unused aliases. KPI details remain both at the top level and in `options.details` for the shared interface and current renderer.

The host declares `wc-echarts` next to `wc-chartjs`, exactly as app-template-raw commit `2303692` does: component `wippy-swiss/echarts`, version `>=v0.0.0`, parameter `server = app:gateway`. The lead owns the workspace replacement and lock files.

The renderer contract is in the module's `src/components/_index.yaml` and `src/docs/contracts/tile-v1.md`. Daily and weekly use x/y mappings and optional series. Daily counts use `missing = "zero"`; weekly counts use `missing = "observed"` and `grain = "week"`, so the renderer must retain twelve dates without inserting intervening zeroes. Weekly dates are named `week_start`. Report context gives the covered weeks and omitted partial weeks. The chart titles are "Calls per day", "Calls per week by model", "Seat adoption" and "Token mix". Adoption supplies one scalar-frame row with measures `value = 384` and `total = 480`. Its centre shows 80% and "seats active / All models". Its denominator reads "384 active / 480 licensed". The daily annotation names the 15 Oct support rollout. Nearby text states "illustrative, not causal".

The facade gives time plots a local 500 px minimum and horizontal scrollbars, without a permanent right-edge shadow. Context and the module's overflow cue name the scroll action. The header groups the badge with its note and puts Model beside Refresh. Inline controls retain the module's 68 px minimum height and visible focus outline. The ring keeps its normal width. Header content uses the same 22 px leading inset as frame content under the current 12 px margin and 10 px padding contract. The module owns frame metrics. Methodology remains a labelled quiet text tile. Report context states the fixture end and read-time meaning. `footer: report` consolidates routine times below the report, while tile refresh controls retain source details and stale or partial marks remain visible.

Phone stats reserve 372 px, including the unchanged 68 px frame allowance, for the audit's measured 294 px of content. Stacked exact counts reserve 176 px. The facade removes the text renderer's extra 24 px padding and contains paragraph margins with `display: flow-root`. The eight summary readings use `columns: 8`, capped by the module at four and two columns on narrower tiles. Mini's exact-count total reads 99.2M; the numeric summary retains its fixed billions unit because the stats contract has no automatic unit selection.

Chart slots reserve 392 px to meet the module's 320 px content minimum plus the 68 px frame. The Chart.js consumer retains a 200 px internal plot minimum. The token group reserves 568 px vertically, or 392 px side by side. Spend reserves 420 px, leaving 352 px after the frame. Wider desktops reserve a 1462 px analysis row; laptop desktops reserve 1706 px. Both use a 180 px summary strip. Daily context uses 110 px, or 132 px on phone. The explicit text `size: note` claim permits a 42 px content minimum without changing default text claims. Combined context and methodology reserve 384/288/356 px on desktop/tablet/phone. Report refresh controls appear on hover or focus within a tile and remain visible without hover. Footer height, source details, refresh and health marks remain available.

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
```

The pure CLI suite checks arithmetic, every model, declarations/examples, exact token labels, the point budget, every layout, ECharts mappings/options, ring data, and publication acceptance/refusal through the test stub. It also runs the module's actual sizing checker against its current descriptors. The target prepares eighteen byte-verified inputs in `.local/tmp/tmp-ultraviolet-tests`; it starts no app services or database. `DASHBOARDS_DIR` can select the module source; otherwise the preparation script reads the local workspace replacement or installed module. Permissions, route collisions, transactions and idempotency storage still require the engine.

The round-six suite passes 30/30 CLI cases on 27 Nov 2026, including arithmetic for every model, nine bindings out of the twelve allowed, exact token counts and totals, plain chart titles, preserved disclosures, attached token groups, laptop layouts and the active module's size claims without `slot_too_small` warnings.

Temporary browser previews cover All models at 1440, 1366, 1280, 768 and 390 px in light and dark. Chromium launches with `ignoreDefaultArgs: ['--hide-scrollbars']`. A probe walks documents, iframes and shadow roots. It finds only the board's vertical scroll and the daily and weekly plot scroll below 500 px. Spend has no inner scrollbar at 1440 px. Support values measure 48 px. Report refresh opacity is zero at rest, one on hover or focus, and one on a touch device with no hover. The footer remains 24 px tall. Evidence is in `C:/Projects/wippy-dashboards/.local/rc2-design/audit/round6/`.

The module layout source and generated frontend assets changed, along with the text size claim. The pure CLI suite uses Wippy's loader to parse point declarations and the active module catalogue. The existing process on 8096 remains untouched. Render checks use temporary client attributes, current disk bundles and CSS in roots that already receive facade styles. They do not establish that the stored page revision contains the new spec. Build the module, restart 8096 using its run card, and republish Ultraviolet before live acceptance. The installed Markdown font and frame metrics remain deferred.

## Exact lead browser checks

Live browser acceptance is pending integration. Use only the isolated instance at port 8096 and its `.local/wippy-run.md`. Do not publish to 8086.

1. Integrate and build the module lanes. Follow the run card's preflight/restart/check procedure to load dependency and Lua changes. Publish with authenticated `POST /api/v1/demo/build?page=ultraviolet`. Require one result, ID `demo_ultraviolet`, a completed revision and no `slot_too_small` warning in any layout. An `applying` result is pending.
2. Open `http://127.0.0.1:8096/home/dash/ultraviolet` with a fresh cache query. Check light and dark at outer widths 1440, 1366, 1280, 768 and 390 px. Record board width because the sidebar can change the active layout. Also check board-width boundaries 699/700, 1119/1120 and 1143/1144. Require twelve tiles including one inline control, one luminous daily group, paired dated baseline totals on the phone, and no clipped text or vertical inner scrolling in any tile. At the 248 px desktop rail content width, require a hero value at least as large as the phone's 90 px. Check that the combined context and methodology fit in the desktop rail.
3. In both modes, open Model, focus an unselected option, select GPT-4.1 mini, then use All, Clear and Clear all. Require one labelled reset option, no blank row or null chip, an unclipped 68 px control beside Refresh, readable selected/focused colours, and restored +38% with 1,240,000 / 898,550 calls. Require no overlap with the selected chip. In All and mini at 390 px, require all eight stats readings without inner scrolling. Repeat all six models; require 80% and 384 / 480 to remain constant while call/cost/token values change.
4. Confirm rendered `<wippy-echarts>` elements in daily, weekly and adoption. Check area glow/fading fill, twelve weekly observations with continuous stacked ribbons, the 15 Oct annotation, a neutral ring remainder, themed axes, stable series colours across filter/reset, an 80% centre and the full denominator. Confirm exact-data tables remain available. Check the token doughnut beside Prompt 1.2B, Completion 480M, Cache read 720M, Cache write 80M and Total 2.48B. At phone width, scroll both time plots to their final date. Require plot width at least 500 px, visible scrollbar and overflow cue, with no permanent right-edge shadow or board-wide horizontal overflow.
5. Probe actual overlay and selected-option consumer roots. Light overlay: `#fcfaff`; selected: `#e4d8ff` / `#582b9b`; focused selected: `#d8baff` / `#442073`. Dark overlay: `#19132c`; selected: `#2c1d48` / `#d3a4ff`; focused selected: `#482968` / `#fbf4ff`. Check menu colours, 22 px leading content alignment, Figtree text and canvas fonts, summary readings and complete methodology. Require one report read time, accessible per-tile source details and refresh, and visible stale/partial/error states. Verify weekly captions, tooltips and table headings say week starts or covered weeks through 22 Nov. Check console and failed network requests.
6. At 390 px, open Menu, navigate, reopen and press Escape. Require close/focus return and no development, fixture or timestamp navigation entries. At desktop, collapse and expand the sidebar. Open a known excluded development route directly to verify routing remains intact.
