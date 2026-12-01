# Ultraviolet demo

The RC2.5 page on branch `rc2-5-demo` uses eight synthetic point bindings and ten tiles, including the header control. The spec is `src/demo_actor/ultraviolet.lua`. The fixed fixture, readers and declarations are in `src/demo_ultraviolet/`. Readers do not use application data, SQL, a clock, network access or writes. Invalid model and date arguments fail closed.

The page requires the integrated BOARD, KPI and ECharts module changes in the shared RC2.5 rebuild interface. CLI tests validate data and the test publication adapter. Live publication, rendered sizes and theme propagation require the lead checks below.

## Composition and renderer contract

The header shows the fixed period, workspace scope and Model control. It has no Demo data badge or note. Active selections and Clear all share the existing Model label row, so selecting or clearing a model adds no header height. Initial and cleared states use the same null reset contract.

Growth and context form a 292 px narrative rail from 1000 px board width. Growth receives 424 px for its stacked dated baselines and context receives 340 px. The context frame moves up 76 px into the unused frame spacing, leaving about 24 px between the last growth reading and the first note. Both content allocations and size claims remain intact. The independent narrative ends above the analysis and before the balanced support section. Below 1000 px, growth and context share a 348 px row with separate 348/316 px tile allocations and an 8 px context inset. Phone growth receives 348 px. The default layout retains 428 px below the board's normal minimum. Hero caps remain 112/92/90 px, support values 48 px and baseline values 30 px.

At 1280 and 1366 px outer widths, the rail stays beside daily and weekly. Full-width support rows follow, pairing spend with tokens and sessions with adoption. Tablet uses the same support pairs. At 1144 px board width, weekly and adoption share a row and a full-width row of spend, sessions and tokens follows. Every support slot receives 444 px, giving equal 428 px visible frame heights. Sessions shows weekly active users, people using AI, the licensed-seat share and licensed seats. The All models heading covers every participation reading, even with a model selected. KPI details use one column in these slots. The phone keeps spend, sessions and tokens in that order, with 348/444/428 px allocations.

Daily binds its existing daily_context point to the ECharts tile's optional context input. The same filtered sentence sits inside the figure, directly after the plot, with an 8 px margin. Daily and weekly retain 388 px allocations. Adoption receives 388 px beside weekly and 444 px in the support pairs. Tokens keeps the doughnut, four exact readings and total. The plot uses flex sizing to fill the available height. Card edges, aurora, grain, palette and fonts are unchanged.

The page has nine content tiles and one inline control. The eight bindings remain summary, daily_calls, daily_context, weekly_calls_by_model, model_options, adoption, token_kinds and supporting. KPI details remain both at the top level and in options for compatibility. Every layout is checked against the active module catalogue, including the 1600 px breakpoint.

Ultraviolet keeps the 22 px leading inset and the existing frame accounting. Theme margins subtract 4 px from the board variable while padding adds 4 px, preserving both 44/68 and legacy 14/38 metrics. Report mode keeps one page update time. Titled tiles show their refresh action on hover or keyboard focus, and always on devices without hover. Titleless tiles use Refresh page. Retained-data updates use overlays and do not move frames.

The installed Markdown consumer still hardcodes the system font without a public font property, exported part or stylesheet hook. An upstream font boundary remains necessary for Figtree prose. No vendor or shadow-root edit is used. Sales navigation and the synthetic fixture are unchanged.

## Reconciled data and scope

The selected 90 days, 28 Aug to 25 Nov 2026, contain 1,240,000 calls. The prior 90 days, 30 May to 27 Aug, contain 898,550. Growth rounds to +38%. Seed `20261126`, version `demo-ultraviolet-v1` and model-cell checksum `121381278` are unchanged.

Models sum to 2.48B tokens and $8,940 estimated USD, versus $7,440 prior spend. Spend is 74.5% of a $12,000 workspace budget. Cost per 1,000 calls is $7.21 versus $8.28, about 12.9% lower. Costs are scenario allocations, not provider prices.

Disjoint token kinds are prompt 1.20B, completion 480M, cache read 720M and cache write 80M. Cache share is read plus write divided by all tokens: 800M / 2.48B = 32.3%. Weekly ribbons cover 31 Aug to 22 Nov 2026, twelve complete Monday to Sunday weeks. Partial weeks are omitted, so weekly totals differ from full-window calls.

Model changes growth, both call totals, daily and weekly calls, spend, unit cost, tokens and cache share. Memberships, sessions, people, outcomes and latency stay All models. Workspace readings are 384 / 480 seats, 84,500 sessions versus 68,000 prior, 312 weekly active users, 99.2% success, 0.3% rejected, and p50/p95 latency of 1.2/3.4 seconds. The illustrative 15 Oct rollout does not establish a cause for growth.

The fixture ends 25 Nov 2026 UTC. Computed timestamps mean read time. Data-as-of remains unknown in the point envelope.

## Validation

From this worktree:

```powershell
.\make.bat test-demo-ultraviolet
```

The target takes the Wippy binary from `$env:WIPPY` when it is set, then from `./wippy.exe` in the repository root, then from `wippy` on the path.

The pure CLI suite checks arithmetic, every model, declarations/examples, exact token labels, the point budget, every layout, ECharts mappings/options, ring data, and publication acceptance/refusal through the test stub. It also runs the module's actual sizing checker against its current descriptors. The target prepares eighteen byte-verified inputs in `.local/tmp/tmp-ultraviolet-tests`; it starts no app services or database. `DASHBOARDS_DIR` can select the module source; otherwise the preparation script reads the local workspace replacement or installed module. Permissions, route collisions, transactions and idempotency storage still require the engine.

The suite checks all 30 CLI cases, including arithmetic, every model, publication validation and the real module size claims at the matrix widths and breakpoint boundaries. It emits the tested spec for browser previews. No slot is below its declared minimum.

The browser matrix covers 1920, 1440, 1366, 1280, 768 and 390 px, light and dark, with the filter closed, open, updating, mini selected and All restored. Chromium exposes native scrollbars. The overflow probe permits only the board's vertical scroll and daily/weekly plots below 500 px. All frame and content rectangles must remain identical before, during and after an update. The reusable spacing probe is in the module's dashboard-layout/browser directory. It measures visible leaves inside shadow roots and same-origin iframes. It rejects more than 32 px of unused tile content height or header gap, and more than 32 px beyond the normal panel gap below a tile in any occupied column, including the layout canvas end. At board widths of at least 1000 px, the independent narrative ends at supporting; pass that id in the assertion's columnEnds option. Its measured 104 px trailing gap remains in the report. The balanced support row has no exemption. The round 14 evidence is not part of this repository.

The preview uses the live data points, tested client spec, disk bundles and facade CSS response. It does not publish a page or restart the runtime. Module static assets are built and served directly from the replacement. Round 14 changes only the facade CSS and test code; Claude must restart 8096 to load the theme, then reload with the browser cache disabled. The stored revision 26 specification needs no republish for this round. Port 8086 must remain untouched. Compiler frame metrics are unchanged.

## Exact lead browser checks

Live browser acceptance is pending integration. Use only the isolated instance at port 8096 and its `.local/wippy-run.md`. Do not publish to 8086.

1. Integrate and build the module lanes. Follow the run card's preflight/restart/check procedure to load dependency and Lua changes. Publish with authenticated `POST /api/v1/demo/build?page=ultraviolet`. Require one result, ID `demo_ultraviolet`, a completed revision and no `slot_too_small` warning in any layout. An `applying` result is pending.
2. Open `http://127.0.0.1:8096/home/dash/ultraviolet` with a fresh cache query. Check light and dark at outer widths 1920, 1440, 1366, 1280, 768 and 390 px. Record board width because the sidebar can change the active layout. Also check board-width boundaries 450/451, 699/700, 999/1000, 1119/1120 and 1143/1144. Require ten tiles including one inline control, one luminous daily group, paired dated baseline totals on the phone, and no clipped text or vertical inner scrolling in any tile. At the 248 px desktop rail content width, require a hero value at least as large as the phone's 90 px. Check that the combined context and methodology fit in the desktop rail.
3. In both modes, open Model, focus an unselected option, select GPT-4.1 mini, then use All and Clear all. Require one labelled reset option, no blank row or null chip, an unclipped 68 px control beside Refresh, readable selected/focused colours, and restored +38% with 1,240,000 / 898,550 calls. Require no overlap with the selected chip. In All and mini at 390 px, require all eight stats readings without inner scrolling. Repeat all six models; require 80% and 384 / 480 to remain constant while call/cost/token values change.
4. Confirm rendered `<wippy-echarts>` elements in daily, weekly and adoption. Check area glow/fading fill, twelve weekly observations with continuous stacked ribbons, the 15 Oct annotation, a neutral ring remainder, themed axes, stable series colours across filter/reset, an 80% centre and the full denominator. Confirm exact-data tables remain available. Check the token doughnut beside Prompt 1.2B, Completion 480M, Cache read 720M, Cache write 80M and Total 2.48B. At phone width, scroll both time plots to their final date. Require plot width at least 500 px, visible scrollbar and overflow cue, with no permanent right-edge shadow or board-wide horizontal overflow.
5. Probe actual overlay and selected-option consumer roots. Light overlay: `#fcfaff`; selected: `#e4d8ff` / `#582b9b`; focused selected: `#d8baff` / `#442073`. Dark overlay: `#19132c`; selected: `#2c1d48` / `#d3a4ff`; focused selected: `#482968` / `#fbf4ff`. Check menu colours, 22 px leading content alignment, Figtree text and canvas fonts, summary readings and complete methodology. Require one report read time, accessible per-tile source details and refresh, and visible stale/partial/error states. Verify weekly captions, tooltips and table headings say week starts or covered weeks through 22 Nov. Check console and failed network requests.
6. At 390 px, open Menu, navigate, reopen and press Escape. Require close/focus return and no development, fixture or timestamp navigation entries. At desktop, collapse and expand the sidebar. Open a known excluded development route directly to verify routing remains intact.
