# Ultraviolet demo

The RC2.5 page on branch `rc2-5-demo` uses eight synthetic point bindings and eleven tiles, including the header control. The spec is `src/demo_actor/ultraviolet.lua`. The fixed fixture, readers and declarations are in `src/demo_ultraviolet/`. Readers do not use application data, SQL, a clock, network access or writes. Invalid model and date arguments fail closed.

The page requires the integrated BOARD, KPI and ECharts module changes in the shared RC2.5 rebuild interface. CLI tests validate data and the test publication adapter. Live publication, rendered sizes and theme propagation require the lead checks below.

## Composition and renderer contract

The header shows the fixed period, workspace scope and Model control. It has no Demo data badge or note. The fixture remains synthetic, and the daily context retains its illustrative, non-causal rollout sentence. Model has no empty-string default, so initial and cleared states use the same null reset contract. The renderer supplies one reset option; the options point supplies six nonempty model IDs. The header reserves its selection-summary row so selecting or clearing a model cannot move the tiles.

At a board width of 1120 px or more, the quiet narrative rail reserves 292 px, leaving 248 px of hero content after the unchanged frame allowance. Growth retains 428 px in that narrow rail, where its dated baselines stack. The rail has no divider. From 1000 to 1119 px, growth and context share a 356 px row above the analysis. Tablet growth and methodology share a 428 px row, which also fits stacked baselines at the 700 px boundary. Phone growth uses 348 px. The hero claim permits 280 px of short content; longer copy needs a measured allocation. The facade retains hero caps of 112/92/90 px for desktop/tablet/phone, 48 px support values, 30 px baseline values and 14 px labels. A 1366 px window has a 1130 px board and gets the desktop rail. A 1280 px window has a 1044 px board and uses the compact laptop composition. Boards from 364 to 699 px stack the tiles. The default layout retains a taller growth slot for smaller legacy canvases.

Desktop analysis below 1144 px and tablet use two support columns. Tokens above sessions occupy 428 + 308 px, while spend above adoption occupy 348 + 388 px. Both columns end at 736 px, so there is no empty continuation below tokens. Weekly spans the analysis width in those layouts. Wider desktops and compact laptops retain three support columns. Every token figure contains the existing doughnut, four exact value rows and their total. `options.size: values` selects that module presentation and its 360 px content claim; `unit: " tokens"` labels the total. The daily plot retains the aurora and grain, and its shared surface includes the context sentence. Every card edge uses an even inset stroke rather than a masked gradient. Context and methodology share one text region. The desktop rail stays in normal scroll flow; no sticky behavior is applied.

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
| tokens | chart, doughnut with exact value legend and total | token_kinds |
| stats | stats, quiet | summary |
| supporting | text, quiet, report context and methodology | supporting |

The eight bindings are `summary`, `daily_calls`, `daily_context`, `weekly_calls_by_model`, `model_options`, `adoption`, `token_kinds` and `supporting`. The reusable `token_counts` reader remains tested but is no longer bound by this page. Point limits count keys in `spec.data`, including unused aliases. KPI details remain both at the top level and in `options.details` for the shared interface and current renderer.

The host declares `wc-echarts` next to `wc-chartjs`, exactly as app-template-raw commit `2303692` does: component `wippy-swiss/echarts`, version `>=v0.0.0`, parameter `server = app:gateway`. The lead owns the workspace replacement and lock files.

The renderer contract is in the module's `src/components/_index.yaml` and `src/docs/contracts/tile-v1.md`. Daily and weekly use x/y mappings and optional series. Daily counts use `missing = "zero"`; weekly counts use `missing = "observed"` and `grain = "week"`, so the renderer must retain twelve dates without inserting intervening zeroes. Weekly dates are named `week_start`. Report context gives the covered weeks and omitted partial weeks. The chart titles are "Calls per day", "Calls per week by model", "Seat adoption" and "Token mix". Adoption supplies one scalar-frame row with measures `value = 384` and `total = 480`. Its centre shows 80% and "seats active / All models". Its denominator reads "384 active / 480 licensed". The daily annotation names the 15 Oct support rollout. Nearby text states "illustrative, not causal".

The module gives time plots a local 500 px minimum and native horizontal scrolling. The viewport can scroll before measurement; each plot clips its renderer's rounding overflow. Measured overflow adds the keyboard region and cue. The header puts Model beside Refresh. Inline controls retain the module's 68 px minimum height and visible focus outline. Header and tile content retain a 22 px leading inset. On Ultraviolet only, frame margins subtract 4 px from the board variable while body padding adds 4 px. Version 2 therefore uses 8/14 px and legacy uses 3/4 px, preserving both frame contracts. Pairing rules use the board's `data-page-url` boundary. Other pages with the same tile ids receive no pairing. `footer: report` consolidates routine times below the report, while tile refresh controls retain source details and stale or partial marks remain visible.

Phone stats reserve 362 px, including the unchanged 68 px frame allowance, for 294 px of content. The facade removes the text renderer's extra 24 px padding and contains paragraph margins with `display: flow-root`. The eight summary readings use `columns: 8`, capped by the module at four and two columns on narrower tiles. Exact token readings use locale digit grouping without rounding or converting decimal cells to floats. All shows 2,480,000,000 tokens and mini shows 99,200,000 tokens. The numeric summary retains its fixed billions unit because the stats contract has no automatic unit selection.

Daily, weekly and adoption reserve 388 px, including 320 px of content and the 68 px frame. Tokens reserve 428 px, including their 360 px value-legend claim and the unchanged 200 px Chart.js plot minimum. Spend reserves 376 px in three-column support rows and 348 px elsewhere. Sessions retain their 308 px minimum. Wider desktops reserve a 1314 px analysis row; desktops with two support columns reserve 1622 px. Their summary strip is 164 px. Tablet stats use 220 px. Daily context uses 124 px below 700 px board width and 110 px from 700 px; the surface extension uses the same boundary. Context and methodology use 340 px in the rail and 280 px on phone, or share a row with growth. Report refresh controls sit at the top right beside tile titles, appear on hover or focus within a tile, and remain visible without hover. Title rows reserve space for the control. The footer stays 24 px tall. Updating uses an overlay and dimmed retained content, without changing tile geometry. A tile claim can set `refreshing: self` to draw its own feedback. PrimeVue Select uses `scrollHeight` to show all six models and All when they fit, with a 32rem/window cap for long lists.

The installed `wippy-swiss/markdown` 0.1.1 bundle hardcodes the system font on `.markdown-container`. Its metadata and registry expose only content and sanitizer props. It has no font custom property, exported part or documented stylesheet hook. The ineffective facade `.markdown-container` selector was removed. The Markdown owner can expose `--wippy-markdown-font-family`, with the current system stack as fallback, and document it as inherited on `<wippy-markdown>`. The facade can then set that property to `var(--uv-font-ui)`. No shadow-root modification or vendor edit is used.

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

The suite passes 30/30 CLI cases on 27 Nov 2026, including arithmetic for every model, eight bindings out of the twelve allowed, exact token counts and totals, absent header badge/note and integrated token readings. It checks every tile against the active module's size claims at the requested widths and breakpoint boundaries, including 450, 451, 699 and 700 px, without `slot_too_small` warnings. It prints the exact spec for browser previews so the preview does not maintain a second layout.

Browser previews cover 1920, 1440, 1366, 1280, 768 and 390 px in light and dark, with the menu closed/open, an update delayed at the network boundary, mini selected and All restored. Chromium launches with `ignoreDefaultArgs: ['--hide-scrollbars']`. The recursive overflow probe permits only the board's vertical scroll and daily/weekly plots below 500 px. The open menu fits. All frame and tile-content rectangles are identical before, during and after a model change in all twelve width/theme pairs. The themed 320 by 280 growth content fits dated details for All and all six models in both themes. Evidence is in `C:/Projects/wippy-dashboards/.local/rc2-design/audit/round9/`.

Default report heights at windows of 1920/1440/1366/1280/768/390 px are 1711/1711/2019/2067/2563/3644 px, compared with revision 22's 1651/1651/1879/2007/2735/3623 px in the same browser. Both themes agree. The fixed header summary space adds height before selection but prevents subsequent shifts. At 1366 px the balanced support composition adds 80 px. Tablet height falls by 172 px overall. Every allocation retains the active module's minimum size. Font caps, captions, exact values and dated baselines remain unchanged.

Persistent module browser regressions check legacy 14/38 and versioned 44/68 frame accounting in both modes, caption edges at 450/451/699/700 px, a non-interactive badge, refresh placement/reveal, model-update geometry, all seven dated growth readings at 320 by 280, and the 240 by 360 token legend with decimal, zero and missing readings. Run the module's `make.bat test-ui` with `DASHBOARDS_PLAYWRIGHT_PACKAGE` pointing to this checkout's `package.json` and `DASHBOARDS_DEMO_THEME` pointing to its `static/theme/ultraviolet.css`.

The pure CLI suite uses Wippy's loader to parse declarations and the active module catalogue. Render previews substitute client attributes, disk bundles and the facade CSS response without changing stored data. The baseline is running revision 22. Port 8096 was not restarted. Build the module, restart 8096 through its run card, and republish Ultraviolet before live acceptance. The installed Markdown font still needs the upstream styling boundary described above. Compiler frame metrics are unchanged.

## Exact lead browser checks

Live browser acceptance is pending integration. Use only the isolated instance at port 8096 and its `.local/wippy-run.md`. Do not publish to 8086.

1. Integrate and build the module lanes. Follow the run card's preflight/restart/check procedure to load dependency and Lua changes. Publish with authenticated `POST /api/v1/demo/build?page=ultraviolet`. Require one result, ID `demo_ultraviolet`, a completed revision and no `slot_too_small` warning in any layout. An `applying` result is pending.
2. Open `http://127.0.0.1:8096/home/dash/ultraviolet` with a fresh cache query. Check light and dark at outer widths 1920, 1440, 1366, 1280, 768 and 390 px. Record board width because the sidebar can change the active layout. Also check board-width boundaries 450/451, 699/700, 999/1000, 1119/1120 and 1143/1144. Require eleven tiles including one inline control, one luminous daily group, paired dated baseline totals on the phone, and no clipped text or vertical inner scrolling in any tile. At the 248 px desktop rail content width, require a hero value at least as large as the phone's 90 px. Check that the combined context and methodology fit in the desktop rail.
3. In both modes, open Model, focus an unselected option, select GPT-4.1 mini, then use All, Clear and Clear all. Require one labelled reset option, no blank row or null chip, an unclipped 68 px control beside Refresh, readable selected/focused colours, and restored +38% with 1,240,000 / 898,550 calls. Require no overlap with the selected chip. In All and mini at 390 px, require all eight stats readings without inner scrolling. Repeat all six models; require 80% and 384 / 480 to remain constant while call/cost/token values change.
4. Confirm rendered `<wippy-echarts>` elements in daily, weekly and adoption. Check area glow/fading fill, twelve weekly observations with continuous stacked ribbons, the 15 Oct annotation, a neutral ring remainder, themed axes, stable series colours across filter/reset, an 80% centre and the full denominator. Confirm exact-data tables remain available. Check the token doughnut beside Prompt 1.2B, Completion 480M, Cache read 720M, Cache write 80M and Total 2.48B. At phone width, scroll both time plots to their final date. Require plot width at least 500 px, visible scrollbar and overflow cue, with no permanent right-edge shadow or board-wide horizontal overflow.
5. Probe actual overlay and selected-option consumer roots. Light overlay: `#fcfaff`; selected: `#e4d8ff` / `#582b9b`; focused selected: `#d8baff` / `#442073`. Dark overlay: `#19132c`; selected: `#2c1d48` / `#d3a4ff`; focused selected: `#482968` / `#fbf4ff`. Check menu colours, 22 px leading content alignment, Figtree text and canvas fonts, summary readings and complete methodology. Require one report read time, accessible per-tile source details and refresh, and visible stale/partial/error states. Verify weekly captions, tooltips and table headings say week starts or covered weeks through 22 Nov. Check console and failed network requests.
6. At 390 px, open Menu, navigate, reopen and press Escape. Require close/focus return and no development, fixture or timestamp navigation entries. At desktop, collapse and expand the sidebar. Open a known excluded development route directly to verify routing remains intact.
