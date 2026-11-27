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
            unit = "%", signed = true, size = "hero", caption = "AI use is expanding. Equal periods. Full-window totals." },
            nil, {
                { field = "prior_calls", label = "Prior 90 days / 30 May to 27 Aug 2026" },
                { field = "selected_calls", label = "Selected 90 days / 28 Aug to 25 Nov 2026" },
            }),
        -- EE2-2927 currently has no gradient/glow, stacked_area or ring-centre options.
        -- Built-in fallbacks publish without a host ECharts installation.
        daily = chart("daily_calls", "line", "day", "calls", "Every day of demand / calls per day"),
        daily_context = { type = "text", data = { main = "daily_context" }, emphasis = "quiet" },
        weekly = chart("weekly_calls_by_model", "bar", "week", "calls",
            "Calls per week by model / 12 complete weeks", "model"),
        adoption = chart("adoption", "doughnut", "status", "seats", "Seat adoption / All models"),
        adoption_rate = kpi("adoption_percent", { label = "Seats active / All models", unit = "%", size = "compact",
            caption = "384 active / 480 licensed seats. Synthetic memberships." }),
        spend = kpi("estimated_usd", { label = "Estimated spend", prefix = "$", unit = " USD",
            good_direction = "down", baseline_label = "Prior 90 days", caption = "Scenario cost; not provider pricing." },
            "prior_estimated_usd", {
                { field = "budget_percent", label = "Of the workspace 90-day budget", unit = "%" },
                { field = "budget_usd", label = "Workspace budget / All models", prefix = "$", unit = " USD" },
                { field = "cost_per_thousand", label = "Cost per 1,000 calls", prefix = "$", unit = " USD" },
                { field = "prior_cost_per_thousand", label = "Prior cost per 1,000 calls", prefix = "$", unit = " USD" },
                { field = "unit_cost_reduction_percent", label = "Unit cost reduction vs prior 90 days", unit = "%" },
            }),
        sessions = kpi("sessions", { label = "Sessions / All models", unit = " sessions", good_direction = "up",
            baseline_label = "Prior 90 days / All models", caption = "People using AI across the workspace." },
            "prior_sessions", {
                { field = "weekly_active_users", label = "Weekly active users / All models", unit = " people" },
                { field = "active_users", label = "People using AI / All models", unit = " people" },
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
    tiles.growth.emphasis, tiles.daily.emphasis = "hero", "hero"
    -- The narrative spans the full desktop analysis. Header controls are outside the trees.
    local analysis = column({
        slot("daily", "390px"), slot("daily_context", "220px"),
        row("420px", { slot("weekly", "2fr"), column({
            slot("adoption", "240px"), slot("adoption_rate", "180px"),
        }, "1fr") }),
        row("460px", { slot("spend", "1fr"), slot("sessions", "1fr"), slot("tokens", "1fr") }),
    }, "9fr")
    local function stacked(hero_height, stats_height, notes_height)
        return column({ slot("growth", hero_height), slot("daily", "390px"), slot("daily_context", "280px"),
            slot("weekly", "390px"), slot("adoption", "280px"), slot("adoption_rate", "180px"),
            slot("spend", "480px"), slot("sessions", "320px"),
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
        params = { model = { type = "select", label = "Model", default = "", options = { data = "model_options" } } },
        data = data, tiles = tiles,
        layout = {
            breakpoints = { md = 700, lg = 1140 },
            layouts = {
                default = stacked("460px", "480px", "700px"),
                md = stacked("460px", "300px", "420px"),
                lg = column({ row("1490px", { slot("growth", "3fr"), analysis }),
                    slot("stats", "240px"), slot("supporting", "300px") }),
            },
        },
    }
end

return M
