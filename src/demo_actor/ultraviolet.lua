-- RC2.5 Ultraviolet composition. All readings come from the synthetic fixture.
local M = {}
local function slot(id, size) return { panel = id, size = size } end
local function column(children, size) return { direction = "vertical", children = children, size = size } end
local function row(size, children) return { direction = "horizontal", size = size, children = children } end
local function kpi(value, options, previous, details)
    -- The shared spec uses top-level details; the current KPI renderer reads options.details.
    -- Keep the same list in both until the module compiler normalizes the shared form.
    options.details = details
    return { type = "kpi", data = { main = "summary" },
        fields = { value = value, previous = previous }, options = options, details = details }
end
local function chart(data, kind, x, y, label, series)
    return { type = "chart", data = { main = data }, fields = { x = x, y = { y }, series = series },
        options = { kind = kind, label = label } }
end

-- Rules that serve only this page. The @container rules stay in the theme,
-- because page CSS accepts @media and @supports only.
local PAGE_CSS = [[
[data-page-name="demo-ultraviolet"] [data-tile-name="sessions"] { --uv-support-columns: minmax(0, 1fr); }
[data-page-name="demo-ultraviolet"] .frame:not(.frame--inline) { margin: calc(var(--dash-frame-margin) - 4px); }
[data-page-name="demo-ultraviolet"] .frame:not(.frame--inline) .frame__body { padding: calc(var(--dash-frame-padding) + 4px); }
[data-page-name="demo-ultraviolet"] [data-wippy-panel-mount="daily"]::before {
  content: "";
  position: absolute;
  inset: 8px;
  border-radius: var(--p-content-border-radius);
  background: var(--uv-card-veil), var(--uv-card-aurora), var(--uv-card-glass);
  box-shadow: var(--uv-card-shadow);
  -webkit-backdrop-filter: blur(18px);
  backdrop-filter: blur(18px);
  pointer-events: none;
}
]]

function M.spec()
    local data = {}
    local filtered = { summary = true, daily_calls = true, weekly_calls_by_model = true,
        token_kinds = true, daily_context = true }
    for _, name in ipairs({ "summary", "daily_calls", "weekly_calls_by_model", "model_options",
        "adoption", "token_kinds", "daily_context", "supporting" }) do
        data[name] = { kind = "function", ref = "demo.ultraviolet:" .. name,
            args = filtered[name] and { model = { ["$param"] = "model" },
                start_date = "2026-08-28", end_date = "2026-11-25" } or nil }
    end
    local tiles = {
        model_picker = { type = "control.select", param = "model", options = { label = "Model" } },
        growth = kpi("growth_percent", { label = "90-day call growth", eyebrow = "90-day growth",
            unit = "%", signed = true, size = "hero", hero_size = 112, caption = "AI use is expanding." },
            nil, {
                { field = "prior_calls", label = "Prior / 30 May to 27 Aug" },
                { field = "selected_calls", label = "Selected / 28 Aug to 25 Nov" },
            }),
        daily = { type = "chart.echarts", data = { main = "daily_calls", context = "daily_context" },
            fields = { x = "day", y = { "calls" } },
            options = { kind = "area", glow = true, missing = "zero", label = "Calls per day",
                annotations = { { x = "2026-10-15", label = "Support rollout" } } } },
        weekly = { type = "chart.echarts", data = { main = "weekly_calls_by_model" },
            fields = { x = "week_start", y = { "calls" }, series = "model" },
            options = { kind = "stacked_area", missing = "observed", grain = "week",
                label = "Calls per week by model" } },
        adoption = { type = "chart.echarts", data = { main = "adoption" },
            fields = { value = "value", total = "total" },
            options = { kind = "ring", label = "Seat adoption", caption = "seats active / All models",
                value_label = "active", total_label = "licensed" } },
        spend = kpi("estimated_usd", { label = "Estimated spend", prefix = "$", unit = " USD", size = "support",
            good_direction = "down", baseline_label = "Prior 90 days", caption = "Scenario cost." },
            "prior_estimated_usd", {
                { field = "budget_percent", label = "Workspace budget", unit = "%" },
                { field = "cost_per_thousand", label = "Per 1,000 calls", prefix = "$", unit = " USD" },
                { field = "prior_cost_per_thousand", label = "Prior / 1,000 calls", prefix = "$", unit = " USD" },
            }),
        sessions = kpi("sessions", { label = "Sessions / All models", size = "support", good_direction = "up",
            baseline_label = "Prior 90 days" },
            "prior_sessions", {
                { field = "weekly_active_users", label = "Weekly active users", unit = " people" },
                { field = "active_users", label = "People using AI", unit = " people" },
                { field = "adoption_percent", label = "Share of licensed seats", unit = "%" },
                { field = "licensed_seats", label = "Licensed seats", unit = " seats" },
            }),
        tokens = chart("token_kinds", "doughnut", "kind", "tokens", "Token mix"),
        stats = { type = "stats", data = { main = "summary" }, emphasis = "quiet", options = { columns = 8, items = {
            { field = "sessions", label = "Sessions / All models" },
            { field = "active_users", label = "Active users / All models" },
            { field = "success_percent", label = "Success / All models", unit = "%" },
            { field = "rejected_percent", label = "Rejected / All models", unit = "%" },
            { field = "p50_seconds", label = "Latency p50 / All models", unit = " s" },
            { field = "p95_seconds", label = "Latency p95 / All models", unit = " s" },
            { field = "cache_share_percent", label = "Cache read + write", unit = "%" },
            { field = "tokens_billions", label = "Total tokens", unit = "B" },
        } } },
        supporting = { type = "text", data = { main = "supporting" }, emphasis = "quiet",
            options = { label = "Report context, methodology and source" } },
    }
    tiles.growth.emphasis, tiles.daily.emphasis, tiles.tokens.emphasis = "quiet", "hero", "quiet"
    tiles.tokens.options.size, tiles.tokens.options.unit = "values", " tokens"
    -- The plot and its context share one surface that the page CSS draws (see PAGE_CSS).
    tiles.daily.surface = "plain"
    -- The narrative ends with the plots. Support cards share the full board row.
    local analysis = column({
        slot("daily", "388px"),
        row("388px", { slot("weekly", "1fr"), slot("adoption", "284px") }),
    }, "1fr")
    local support_row = row("444px", { slot("spend", "1fr"), slot("sessions", "1fr"), slot("tokens", "1fr") })
    local support_pair = column({
        row("444px", { slot("spend", "1fr"), slot("tokens", "1fr") }),
        row("444px", { slot("sessions", "1fr"), slot("adoption", "1fr") }),
    })
    local laptop_analysis = column({ analysis.children[1], slot("weekly", "388px") }, "1fr")
    local function desktop(body, support)
        return column({ row("776px", { column({ slot("growth", "424px"),
            slot("supporting", "340px") }, "292px"), body }), support, slot("stats", "164px") })
    end
    -- At 1000 px the rail and two 500 px support slots still satisfy every
    -- claim. Weekly spans the analysis instead of sharing a row with adoption.
    local tablet = column({ row("348px", { slot("growth", "1fr"), column({ slot("supporting", "316px") }, "1fr") }),
        analysis.children[1], slot("weekly", "388px"), support_pair,
        slot("stats", "220px") })
    local phone = column({ slot("growth", "428px"), analysis.children[1],
        slot("weekly", "388px"), slot("adoption", "388px"),
        slot("spend", "348px"), slot("sessions", "444px"),
        slot("tokens", "428px"),
        slot("stats", "362px"), slot("supporting", "280px") })
    -- The board's effective minimum is 364 px. Retain the taller allocation
    -- below it for callers that inspect smaller explicit layouts.
    local compact_phone = column({ slot("growth", "348px"), analysis.children[1],
        phone.children[3], phone.children[4], phone.children[5], phone.children[6],
        phone.children[7], phone.children[8], phone.children[9] })
    return {
        spec = "wippy.dashboard_page/v1", publish = true,
        id = "demo_ultraviolet", title = "Usage growth in 90 days", route = "/dash/ultraviolet",
        icon = "tabler:chart-line", order = 40, time_zone = "UTC", actions = {},
        header = { eyebrow = "AI usage intelligence",
            subtitle = "28 Aug to 25 Nov 2026 / 90 days / Workspace usage",
            controls = { "model_picker" } },
        footer = "report",
        params = { model = { type = "select", label = "Model", options = { data = "model_options" } } },
        data = data, tiles = tiles, style = { css = PAGE_CSS },
        layout = {
            breakpoints = { sm = 364, md = 700, laptop = 1000, lg = 1120, xl = 1144, xxl = 1600 },
            layouts = {
                default = phone,
                sm = compact_phone,
                md = tablet,
                laptop = desktop(laptop_analysis, support_pair),
                lg = desktop(laptop_analysis, support_pair),
                xl = desktop(analysis, support_row),
                xxl = desktop(analysis, support_row),
            },
        },
    }
end

return M
