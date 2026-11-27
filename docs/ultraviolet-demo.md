# Ultraviolet Demo

The RC2.5 page spec is in `src/demo_actor/ultraviolet.lua` on branch `rc2-5-demo`. It uses only synthetic `demo.ultraviolet:*` points. `src/demo_ultraviolet/` contains the fixed seed, pure generator, readers and registry declarations. No reader uses application data, a clock, SQL, network access or writes. Invalid filters fail closed.

The page uses the shared rebuild interface from `C:/Projects/wippy-dashboards/.local/rc2-design/plans/2026-11-27-[in-progress]-rc2.5-rebuild-interface.md`. The BOARD and KPI module changes must be integrated and built before publication. The page test adapter checks this interface; it does not replace a running-engine publication or browser check.

## Composition and scope

The visible page title is "Usage growth in 90 days". This remains accurate when the selected model has a different growth rate. The header has the eyebrow "AI usage intelligence", the fixed period and workspace scope, a "Demo data" badge, its disclosure, and the inline Model select. The board's active-selection chips show the chosen model. The select never appears in a grid layout. The subtitle does not interpolate `{model}`, because the current BOARD implementation substitutes the raw ID and leaves the empty reset value blank.

The hero KPI shows signed growth with a percent suffix, an eyebrow, a caption and both exact call totals with their dates. Its details preserve the equal-window comparison. Desktop uses a 3:9 narrative and analysis split, with the narrative spanning the analysis. Below the daily chart are active-day and rollout context, weekly calls with adoption, spend, unit cost, sessions, and token kinds. The eight-reading stats strip follows the analysis. "About this demo data" is last, with quiet emphasis. All tile footers use `quiet`.

The layout uses the board width, rather than the outer browser width. At 1140 px and above it uses the split layout. At 700 to 1139 px it puts the narrative above stacked analysis. Below 700 px every analysis panel stacks. The trees cover the requested 1440, 768 and 390 px widths, plus both breakpoint boundaries and the 334 px harness case. The 1140 px threshold leaves the hero at least its 240 px content minimum plus the new 44 px frame. Hero slots exceed the 360 px content minimum plus the 68 px frame. No table or page-level minimum forces a wider canvas. The host sidebar, heading sizes, theme propagation and card effects belong to the THEME and module lanes. Rendered parity at those viewports still needs browser verification after integration.

Model selection changes growth, both period call totals, daily and weekly calls, spend, unit cost, token mix and cache share. Sessions, people, memberships, outcomes and latency remain workspace totals, with visible "All models" labels. `model_options` returns exactly six nonempty model IDs in stable palette order. The select component supplies the one empty reset choice, currently labelled "All". Resetting it returns every scoped reading to All models.

The shared interface places KPI `details` at the tile's top level. The current KPI renderer reads `options.details`. The page helper supplies the same list in both locations so the baseline pair works during integration. The module compiler can later normalize the top-level form. Units include their required spacing because the renderer appends suffixes literally.

## Reconciled readings

The selected period is 28 August to 25 November 2026, inclusive. Its 90 daily call totals reproduce the approved preview and sum to 1,240,000. The prior period is 30 May to 27 August, also 90 days, with 898,550 calls. The increase is approximately 38.0001%, displayed as +38%. The deterministic model matrix retains checksum `121381278`, seed `20261126`, version `demo-ultraviolet-v1`.

The six models sum to 2,480,000,000 disjoint tokens and $8,940 estimated USD, versus $7,440 prior spend. Spend is 74.5% of the $12,000 workspace budget. Cost per 1,000 calls is $7.21 versus $8.28, rounded to cents, about 12.9% lower. Costs are scenario allocations, not provider pricing.

Token kinds are prompt 1.20B, completion 480M, cache read 720M and cache write 80M. Cache read plus cache write is 800M / 2.48B, displayed as 32.3%. This corrects the reference's unreconciled 36% cache reading. Model-specific shares use the same formula on the filtered token kinds.

Workspace outcomes partition the calls into 1,230,080 successes (99.2%), 6,200 errors (0.5%) and 3,720 rejections (0.30%). Synthetic memberships give 384 active users and 480 licensed seats (80%). Sessions total 84,500. The added prior-session scenario is 68,000, giving a +24.3% delta. Its prior daily allocation sums to 68,000; the selected allocation sums to 84,500. Weekly active users is an illustrative workspace aggregate of 312. Latency p50/p95 of 1.2/3.4 seconds comes from one successful-response histogram.

Weekly calls cover twelve full Monday to Sunday weeks from 31 August to 22 November. They total 1,156,152 calls, equal to the matching daily subset. The six partial-boundary dates are excluded. The daily context shows 90 / 90 active days for each selectable scope. The 15 October support rollout is illustrative and does not establish a cause for growth.

## Points and tiles

The page has **8 of the allowed 12 point bindings**. Each ID has prefix `demo.ultraviolet:`:

```text
summary
daily_calls
daily_context
weekly_calls_by_model
model_options
adoption
token_kinds
supporting
```

`summary` is one numeric record shared by five KPI/stats consumers. Point limits count keys in `spec.data`, including unused aliases, rather than tile count or returned rows. Existing unused readers remain available but consume no page binding.

| Tile ID | Type | Input |
| --- | --- | --- |
| model_picker | control.select | model_options through the model parameter |
| growth | kpi, hero | summary |
| daily | chart, line, hero | daily_calls |
| daily_context | text, quiet | daily_context |
| weekly | chart, bar | weekly_calls_by_model |
| adoption | chart, doughnut | adoption |
| adoption_rate | kpi, compact | summary |
| spend | kpi | summary |
| sessions | kpi | summary |
| tokens | chart, bar | token_kinds |
| stats | stats, quiet | summary |
| supporting | text, quiet | supporting |

The stats items are sessions, active users, success, rejected calls, p50, p95, cache share and total tokens. The first six explicitly state All models. The last two follow Model.

## ECharts fallbacks

The read-only EE2-2927 checkout is `C:/Projects/wippy-dashboards/.local/worktrees/echarts-tile`. At inspection its `chart.echarts` claim exposes `line`, `area`, `bar`, `stacked_bar` and `doughnut`, with only `kind` and `label` options. Its renderer has a solid area fill, with no gradient/glow preset, stacked area, ring-centre text or rollout annotation. Therefore this page publishes with built-in charts and does not require ECharts to be installed.

| Reference panel | Condition for using ECharts | Working fallback in this spec |
| --- | --- | --- |
| Daily demand | Declared gradient and glow options | Built-in line, with the same 90 exact observations and a nearby rollout caveat |
| Weekly model ribbons | Declared stacked-area kind | Built-in model bars, preserving exact complete-week totals |
| Seat adoption | Declared ring with centre value | Built-in doughnut plus the 80% adoption KPI and 384 / 480 caption |

Do not change those tiles to `chart.echarts` just because its base claim exists. Confirm the new option names and host installation first. The chart source and field mappings can stay unchanged. A plotted rollout annotation remains a renderer follow-up; the visible text is already supplied.

## Verify and publish

From the demo worktree on Windows:

```powershell
$env:WIPPY = 'C:\Projects\wippy-dashboards\.local\bin\wippy-0.3.68a\wippy.exe'
.\make.bat test-demo-ultraviolet
```

The Makefile and Windows adapter run the same pure CLI harness. Preparation copies and byte-verifies 11 production/test inputs under `.local/tmp/tmp-ultraviolet-tests`. No app services, database, credentials or HTTP listener are loaded. The suite checks fixture arithmetic, every model, single-reset source options, declarations and examples, shared KPI/stats fields, responsive composition, and selected publication with revision handling. It prints the point IDs and tile types.

The test-only publish adapter checks the 12-point, 30-tile and 8-parameter limits, duplicate JSON members, routes, point declarations, arguments, fields, shapes, KPI details and options, stats items, header limits and parameter placeholders, header-control exclusion, footer, emphasis, events and all layout trees. It rejects thirteen bindings, including unused aliases, and a fifteen-binding regression. The store fixture requires revision 7. Permissions, stored route collisions, transactions, idempotency storage and concurrent publication still need the engine.

`make.bat test-demo-ultraviolet` passes 25/25 cases with Wippy 0.3.68a on 27 November 2026. This is CLI validation against the shared interface. No real API publication or browser rendering is claimed.

The isolated instance is port **8096**, documented in `.local/wippy-run.md`. After the BOARD/KPI/THEME integration and the required Wippy run-card checks, publish only this page with authenticated `POST /api/v1/demo/build?page=ultraviolet`. The Lua equivalent is `demo.actor:build_pages` with `{ page = "ultraviolet" }`. Never publish to 8086. The existing unqualified builder retains its three-page behavior and preserves base revisions.

Check for exactly one result with ID `demo_ultraviolet`, a revision and no size warnings. An `applying` state is pending. Inside the app, the route is `/home/dash/ultraviolet`. Check both themes at 1440, 768 and 390 px, including every model and reset, the dated baseline pair, header scope, chart labels, quiet freshness details, and the last notes tile. Data-as-of remains unknown in the current point envelope; the fixed fixture end is disclosed as 25 November 2026, and computed time means read time.
