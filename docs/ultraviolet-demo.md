# Ultraviolet demo

The RC2.5 page on branch `rc2-5-demo` uses eight synthetic point bindings and eleven tiles. The spec is `src/demo_actor/ultraviolet.lua`. The fixed fixture, readers and declarations are in `src/demo_ultraviolet/`. Readers do not use application data, SQL, a clock, network access or writes. Invalid model and date arguments fail closed.

The page requires the integrated BOARD, KPI and ECharts module changes in the shared RC2.5 rebuild interface. CLI tests validate data and the test publication adapter. Live publication, rendered sizes and theme propagation require the lead checks below.

## Composition and renderer contract

The header shows the fixed period, workspace scope, Demo data disclosure and Model control. Model has no empty-string default, so initial and cleared states use the same null reset contract. The renderer supplies one reset option; the options point supplies six nonempty model IDs.

At a board width of 1140 px or more, the quiet growth rail and analysis use a 4:8 split. Analysis stacks below that width, with separate layouts above and below 700 px. The daily plot is the only tile with aurora, grain and luminous edges. Context, summary and methodology use smaller regions. The separate adoption-rate KPI is removed.

| Tile | Type and treatment | Point |
| --- | --- | --- |
| model_picker | control.select, inline header | model_options through Model |
| growth | kpi, hero size, quiet surface | summary |
| daily | chart.echarts, area, glow, missing zero, hero surface | daily_calls |
| daily_context | text, quiet | daily_context |
| weekly | chart.echarts, stacked_area, missing zero | weekly_calls_by_model |
| adoption | chart.echarts, ring | adoption |
| spend | kpi | summary |
| sessions | kpi | summary |
| tokens | chart, bar | token_kinds |
| stats | stats, quiet | summary |
| supporting | text, quiet | supporting |

The eight bindings are `summary`, `daily_calls`, `daily_context`, `weekly_calls_by_model`, `model_options`, `adoption`, `token_kinds` and `supporting`. Point limits count keys in `spec.data`, including unused aliases. KPI details remain both at the top level and in `options.details` for the shared interface and current renderer.

The host declares `wc-echarts` next to `wc-chartjs`, exactly as app-template-raw commit `2303692` does: component `wippy-swiss/echarts`, version `>=v0.0.0`, parameter `server = app:gateway`. The lead owns the workspace replacement and lock files.

The renderer contract is in the ECharts lane's `src/components/_index.yaml` and `src/docs/overview.md`. Daily and weekly use x/y mappings and optional series. Only call counts use `missing = "zero"`. Adoption supplies one scalar-frame row with measures `value = 384` and `total = 480`. Its centre shows 80% and "seats active". Its denominator reads "384 active / 480 licensed". A plotted rollout annotation remains a renderer follow-up; nearby text retains the illustrative timing and non-causal caveat.

The facade gives time plots a local 500 px minimum, horizontal scrollbars and an inset edge cue. Context names the scroll action. The ring keeps its normal width. Header content uses the same 22 px leading inset as frame content under the current 12 px margin and 10 px padding contract. The module owns frame metrics. Raw HTML is disabled in Markdown, so methodology remains visible text rather than an unsupported inline disclosure.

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

The pure CLI suite passes 25/25 cases on 27 Nov 2026. It checks arithmetic, every model, declarations/examples, the point budget, every layout, ECharts mappings/options, ring data, and publication acceptance/refusal through the test stub. The target prepares eleven byte-verified inputs in `.local/tmp/tmp-ultraviolet-tests`; it starts no app services or database. Permissions, engine sizing, route collisions, transactions and idempotency storage still require the engine.

The host build and type check pass. Navigation uses `mountPrefix` before the route allowlist comparison, preserving pages whose published mount ends in `/:part(.*)*`. The navigation package passes 62 tests; a local source-level check passes fourteen allowlist cases, including dynamic mounts and excluded copies. The scoped host gate has zero failures and two warnings: surface-scale use in attention-tracer and source import-map coverage for host-less loading. The install reports eight moderate dependency advisories. The structural registry scanner falsely reports four duplicate keys at the valid `- &reader` anchor. Wippy's loader and a full YAML parser accept the file.

## Exact lead browser checks

Live browser acceptance is pending integration. Use only the isolated instance at port 8096 and its `.local/wippy-run.md`. Do not publish to 8086.

1. Integrate and build the module lanes. Follow the run card's preflight/restart/check procedure to load dependency and Lua changes. Publish with authenticated `POST /api/v1/demo/build?page=ultraviolet`. Require one result, ID `demo_ultraviolet`, a completed revision and no `slot_too_small` warning in any layout. An `applying` result is pending.
2. Open `http://127.0.0.1:8096/home/dash/ultraviolet` with a fresh cache query. Check light and dark at outer widths 1440, 768 and 390 px. Record board width because the sidebar can change the active layout. Also check board-width boundaries 699/700 and 1139/1140. Require eleven tiles, one inline control, one luminous daily card, both dated baseline totals, and no clipped text or vertical inner scrolling in any tile.
3. In both modes, open Model, focus an unselected option, select GPT-4.1 mini, then use All, Clear and Clear all. Require one labelled reset option, no blank row or null chip, no control-height jump, readable selected/focused colours, and restored +38% with 1,240,000 / 898,550 calls. Repeat all six models; require 80% and 384 / 480 to remain constant while call/cost/token values change.
4. Confirm rendered `<wippy-echarts>` elements in daily, weekly and adoption. Check area glow/fading fill, stacked ribbons, a neutral ring remainder, themed axes, stable series colours across filter/reset, an 80% centre and the full denominator. Confirm exact-data tables remain available. At phone width, scroll both time plots to their final date. Require plot width at least 500 px, visible scrollbar/edge cue and nearby instruction, with no board-wide horizontal overflow.
5. Probe actual overlay and selected-option consumer roots. Light overlay: `#fcfaff`; selected: `#e4d8ff` / `#582b9b`; focused selected: `#d8baff` / `#442073`. Dark overlay: `#19132c`; selected: `#2c1d48` / `#d3a4ff`; focused selected: `#482968` / `#fbf4ff`. Check menu colours, 22 px leading content alignment, Figtree text, summary readings and complete methodology. Check console and failed network requests.
6. At 390 px, open Menu, navigate, reopen and press Escape. Require close/focus return and no development, fixture or timestamp navigation entries. At desktop, collapse and expand the sidebar. Open a known excluded development route directly to verify routing remains intact.
