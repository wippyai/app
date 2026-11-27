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
        token_kinds = true, token_counts = true, daily_context = true }
    for _, name in ipairs({ "summary", "daily_calls", "weekly_calls_by_model", "model_options",
        "adoption", "token_kinds", "token_counts", "daily_context", "supporting" }) do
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
        daily = { type = "chart.echarts", data = { main = "daily_calls" },
            fields = { x = "day", y = { "calls" } },
            options = { kind = "area", glow = true, missing = "zero", label = "Calls per day",
                annotations = { { x = "2026-10-15", label = "Support rollout" } } } },
        daily_context = { type = "text", data = { main = "daily_context" }, emphasis = "quiet",
            options = { size = "note" } },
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
            }),
        tokens = chart("token_kinds", "doughnut", "kind", "tokens", "Token mix"),
        token_counts = { type = "text", data = { main = "token_counts" }, emphasis = "quiet",
            options = { label = "Exact token counts", size = "note" } },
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
    -- The narrative spans the full desktop analysis. Header controls are outside the trees.
    local analysis = column({
        slot("daily", "388px"), slot("daily_context", "110px"),
        row("388px", { slot("weekly", "1fr"), slot("adoption", "284px") }),
        row("576px", { column({ slot("spend", "376px") }, "1fr"),
            column({ slot("sessions", "308px") }, "1fr"),
            column({ slot("tokens", "388px"), slot("token_counts", "188px") }, "1fr") }),
    }, "1fr")
    -- Laptop desktops keep the narrative rail, with two support columns so
    -- each KPI retains its 240 px content claim. Wider desktops fit three.
    local laptop_analysis = column({ analysis.children[1], analysis.children[2], analysis.children[3],
        row("348px", { column({ slot("spend", "348px") }, "1fr"),
            column({ slot("sessions", "308px") }, "1fr") }),
        row("388px", { slot("tokens", "2fr"), slot("token_counts", "1fr") }) }, "1fr")
    local function desktop(body, height)
        return column({ row(height, { column({ slot("growth", "428px"),
            slot("supporting", "340px") }, "292px"), body }), slot("stats", "164px") })
    end
    -- A 1044 px laptop board cannot fit the rail plus a 500 px weekly plot and
    -- adoption. Put the narrative above the analysis instead of stacking it all.
    local compact_laptop = column({
        row("428px", { slot("growth", "1fr"), slot("supporting", "1fr") }),
        analysis.children[1], analysis.children[2], analysis.children[3],
        laptop_analysis.children[4], laptop_analysis.children[5], slot("stats", "164px"),
    })
    local tablet = column({ slot("growth", "428px"), analysis.children[1], analysis.children[2],
        slot("weekly", "388px"), laptop_analysis.children[4],
        row("388px", { slot("adoption", "1fr"), slot("supporting", "1fr") }),
        laptop_analysis.children[5], slot("stats", "220px") })
    local phone = column({ slot("growth", "428px"), analysis.children[1], slot("daily_context", "124px"),
        slot("weekly", "388px"), slot("adoption", "388px"),
        slot("spend", "348px"), slot("sessions", "308px"),
        column({ slot("tokens", "388px"), slot("token_counts", "188px") }, "576px"),
        slot("stats", "362px"), slot("supporting", "280px") })
    return {
        spec = "wippy.dashboard_page/v1", publish = true,
        id = "demo_ultraviolet", title = "Usage growth in 90 days", route = "/dash/ultraviolet",
        icon = "tabler:chart-line", order = 40, time_zone = "UTC", actions = {},
        header = { eyebrow = "AI usage intelligence",
            subtitle = "28 Aug to 25 Nov 2026 / 90 days / Workspace usage",
            badge = "Demo data", badge_note = "Illustrative figures, not customer data", controls = { "model_picker" } },
        footer = "report",
        params = { model = { type = "select", label = "Model", options = { data = "model_options" } } },
        data = data, tiles = tiles,
        layout = {
            breakpoints = { md = 700, laptop = 1000, lg = 1120, xl = 1144 },
            layouts = {
                default = phone,
                md = tablet,
                laptop = compact_laptop,
                lg = desktop(laptop_analysis, "1622px"),
                xl = desktop(analysis, "1462px"),
            },
        },
    }
end

return M
