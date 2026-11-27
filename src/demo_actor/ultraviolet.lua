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
            unit = "%", signed = true, size = "hero", caption = "AI use is expanding." },
            nil, {
                { field = "prior_calls", label = "Prior 90 days / 30 May to 27 Aug 2026" },
                { field = "selected_calls", label = "Selected 90 days / 28 Aug to 25 Nov 2026" },
            }),
        daily = { type = "chart.echarts", data = { main = "daily_calls" },
            fields = { x = "day", y = { "calls" } },
            options = { kind = "area", glow = true, missing = "zero", label = "Every day of demand / calls per day" } },
        daily_context = { type = "text", data = { main = "daily_context" }, emphasis = "quiet" },
        weekly = { type = "chart.echarts", data = { main = "weekly_calls_by_model" },
            fields = { x = "week", y = { "calls" }, series = "model" },
            options = { kind = "stacked_area", missing = "zero", label = "Calls per week by model / 12 complete weeks" } },
        adoption = { type = "chart.echarts", data = { main = "adoption" },
            fields = { value = "value", total = "total" },
            options = { kind = "ring", label = "Seat adoption / All models", caption = "seats active",
                value_label = "active", total_label = "licensed" } },
        spend = kpi("estimated_usd", { label = "Estimated spend", prefix = "$", unit = " USD",
            good_direction = "down", baseline_label = "Prior 90 days", caption = "Scenario cost; not provider pricing." },
            "prior_estimated_usd", {
                { field = "budget_percent", label = "Of workspace budget", unit = "%" },
                { field = "cost_per_thousand", label = "Cost / 1,000 calls", prefix = "$", unit = " USD" },
                { field = "prior_cost_per_thousand", label = "Prior cost / 1,000 calls", prefix = "$", unit = " USD" },
            }),
        sessions = kpi("sessions", { label = "Sessions / All models", unit = " sessions", good_direction = "up",
            baseline_label = "Prior 90 days / All models", caption = "People using AI across the workspace." },
            "prior_sessions", {
                { field = "weekly_active_users", label = "Weekly active users / All models", unit = " people" },
            }),
        tokens = chart("token_kinds", "bar", "kind", "tokens", "Tokens by kind / disjoint counts"),
        stats = { type = "stats", data = { main = "summary" }, emphasis = "quiet", options = { items = {
            { field = "sessions", label = "Sessions / All models" },
            { field = "active_users", label = "Active users / All models" },
            { field = "success_percent", label = "Success / All models", unit = "%" },
            { field = "rejected_percent", label = "Rejected / All models", unit = "%" },
            { field = "p50_seconds", label = "Latency p50 / All models", unit = " s" },
            { field = "p95_seconds", label = "Latency p95 / All models", unit = " s" },
            { field = "cache_share_percent", label = "Cache read + write", unit = "%" },
            { field = "tokens_billions", label = "Total tokens", unit = "B" },
        } } },
        supporting = { type = "text", data = { main = "supporting" }, emphasis = "quiet" },
    }
    tiles.growth.emphasis, tiles.daily.emphasis = "quiet", "hero"
    -- The narrative spans the full desktop analysis. Header controls are outside the trees.
    local analysis = column({
        slot("daily", "370px"), slot("daily_context", "140px"),
        row("370px", { slot("weekly", "2fr"), slot("adoption", "1fr") }),
        row("520px", { slot("spend", "1fr"), slot("sessions", "1fr"), slot("tokens", "1fr") }),
    }, "8fr")
    local function stacked(hero_height, stats_height, notes_height)
        return column({ slot("growth", hero_height), slot("daily", "370px"), slot("daily_context", "180px"),
            slot("weekly", "390px"), slot("adoption", "340px"),
            slot("spend", "520px"), slot("sessions", "300px"),
            slot("tokens", "320px"), slot("stats", stats_height), slot("supporting", notes_height) })
    end
    return {
        spec = "wippy.dashboard_page/v1", publish = true,
        id = "demo_ultraviolet", title = "Usage growth in 90 days", route = "/dash/ultraviolet",
        icon = "tabler:chart-line", order = 40, time_zone = "UTC", actions = {},
        header = { eyebrow = "AI usage intelligence",
            subtitle = "28 Aug to 25 Nov 2026 / 90 days / Workspace usage",
            badge = "Demo data", badge_note = "Illustrative figures, not customer data", controls = { "model_picker" } },
        footer = "quiet",
        params = { model = { type = "select", label = "Model", options = { data = "model_options" } } },
        data = data, tiles = tiles,
        layout = {
            breakpoints = { md = 700, lg = 1140 },
            layouts = {
                default = stacked("540px", "380px", "540px"),
                md = stacked("500px", "220px", "300px"),
                lg = column({ row("1400px", { slot("growth", "4fr"), analysis }),
                    slot("stats", "220px"), slot("supporting", "240px") }),
            },
        },
    }
end

return M
