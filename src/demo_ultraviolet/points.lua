local dataset = require("dataset")
local fixture = dataset.generate()
local M = {}

local function field(name, kind, role, unit, additive)
    return { name = name, type = kind, role = role, unit = unit, additive = additive, nullable = false }
end
local function number(name, unit, additive) return field(name, "number", "measure", unit, additive) end
local function dimension(name, kind) return field(name, kind or "string", "dimension") end
local function frame(fields, rows)
    return { schema = "wippy.dashboard_frame/v1", fields = fields, rows = rows }
end
local function selection(input)
    return dataset.validate(input and input.args or {})
end
local function scope(index) return index == 0 and "All models" or fixture.models[index].label end
local function totals(index, prior)
    if index == 0 then return prior and fixture.prior or fixture.selected end
    local model = fixture.models[index]
    if prior then return { calls = model.prior_calls, tokens = model.prior_tokens, cost_cents = model.prior_cost_cents } end
    return model
end
local function comma(value)
    local text = tostring(math.floor(value))
    local grouped = text:reverse():gsub("(%d%d%d)", "%1,"):reverse():gsub("^,", "")
    return grouped
end
local function growth(index)
    return (totals(index).calls / totals(index, true).calls - 1) * 100
end
local function record(text)
    return { text = text, seed_version = fixture.version, source_time = "2026-11-25T23:59:59Z" }
end

function M.story(input)
    local index, err = selection(input)
    if not index then return nil, err end
    return record(string.format("# +%.0f%%\n\nUsage grew %.0f%% in 90 days"
        .. "\n\n28 Aug to 25 Nov 2026 · %s"
        .. "\n\nDemo data: illustrative figures, not customer data",
        growth(index), growth(index), scope(index)))
end

function M.growth_story(input)
    local index, err = selection(input)
    if not index then return nil, err end
    local current, prior = totals(index), totals(index, true)
    return record(string.format("# +%.0f%%\n\n90-day call growth / %s"
        .. "\n\n**%s selected calls / %s prior calls.**"
        .. "\n\nEqual 90-day periods. Full-window totals. Growth rounded to a whole percent.",
        growth(index), scope(index), comma(current.calls), comma(prior.calls)))
end

function M.growth(input)
    local index, err = selection(input)
    if not index then return nil, err end
    return frame({ number("growth_percent", "%", false) }, { { math.floor(growth(index) + 0.5) } })
end

-- One record feeds the hero, support KPIs and summary strip. Call, cost and token
-- measures follow Model. Memberships, sessions, outcomes and latency are global.
function M.summary(input)
    local index, err = selection(input)
    if not index then return nil, err end
    local current, prior = totals(index), totals(index, true)
    local kinds = index == 0 and fixture.token_kinds or fixture.models[index].token_kinds
    local cached = index == 0 and (kinds[3][2] + kinds[4][2]) or (kinds[3] + kinds[4])
    return {
        growth_percent = math.floor(growth(index) + 0.5),
        selected_calls = current.calls, prior_calls = prior.calls,
        estimated_usd = current.cost_cents / 100, prior_estimated_usd = prior.cost_cents / 100,
        cost_per_thousand = math.floor(current.cost_cents * 1000 / current.calls + 0.5) / 100,
        prior_cost_per_thousand = math.floor(prior.cost_cents * 1000 / prior.calls + 0.5) / 100,
        unit_cost_reduction_percent = math.floor((1 - (current.cost_cents / current.calls)
            / (prior.cost_cents / prior.calls)) * 1000 + 0.5) / 10,
        budget_usd = fixture.budget_cents / 100,
        budget_percent = math.floor(current.cost_cents / fixture.budget_cents * 1000 + 0.5) / 10,
        tokens = current.tokens, tokens_billions = current.tokens / 1000000000,
        cache_share_percent = math.floor(cached / current.tokens * 1000 + 0.5) / 10,
        sessions = fixture.sessions, prior_sessions = fixture.prior_sessions,
        weekly_active_users = fixture.weekly_active_users,
        active_users = fixture.active_users, licensed_seats = fixture.seats,
        adoption_percent = fixture.active_users / fixture.seats * 100,
        successes = fixture.successes, errors = fixture.errors, rejections = fixture.rejections,
        success_percent = fixture.successes / fixture.selected.calls * 100,
        rejected_percent = fixture.rejections / fixture.selected.calls * 100,
        p50_seconds = dataset.quantile(fixture.histogram, 0.5),
        p95_seconds = dataset.quantile(fixture.histogram, 0.95),
        model_scope = scope(index), seed_version = fixture.version, source_time = "2026-11-25T23:59:59Z",
    }
end

function M.daily_context(input)
    local index, err = selection(input)
    if not index then return nil, err end
    local active = 0
    for _, day in ipairs(fixture.selected.days) do
        if (index == 0 and day.calls or day.models[index]) > 0 then active = active + 1 end
    end
    return record(string.format("%d/90 active days / %s. 15 Oct Support rollout: illustrative timing, not evidence of a cause."
        .. " Scroll plots horizontally on narrow screens.",
        active, scope(index)))
end

local total_fields = { number("calls", "calls", true), number("tokens", "tokens", true),
    number("estimated_usd", "USD", true) }
function M.totals(input)
    local index, err = selection(input)
    if not index then return nil, err end
    local value = totals(index)
    return frame(total_fields, { { value.calls, value.tokens, value.cost_cents / 100 } })
end
function M.prior_totals(input)
    local index, err = selection(input)
    if not index then return nil, err end
    local value = totals(index, true)
    return frame(total_fields, { { value.calls, value.tokens, value.cost_cents / 100 } })
end

function M.daily_calls(input)
    local index, err = selection(input)
    if not index then return nil, err end
    local rows = {}
    for _, day in ipairs(fixture.selected.days) do
        rows[#rows + 1] = { day.day, index == 0 and day.calls or day.models[index] }
    end
    return frame({ dimension("day", "date"), number("calls", "calls", true) }, rows)
end

function M.weekly_calls_by_model(input)
    local index, err = selection(input)
    if not index then return nil, err end
    local rows = {}
    -- Index 4 is Monday 31 August; index 87 is Sunday 22 November.
    for first = 4, 81, 7 do
        for j, model in ipairs(fixture.models) do
            if index == 0 or index == j then
                local calls = 0
                for day = first, first + 6 do calls = calls + fixture.selected.days[day].models[j] end
                rows[#rows + 1] = { fixture.selected.days[first].day, model.label, calls }
            end
        end
    end
    return frame({ dimension("week", "date"), dimension("model"), number("calls", "calls", true) }, rows)
end

function M.model_options()
    -- dash-select supplies the single empty reset option. Do not add a second one.
    local rows = {}
    for _, model in ipairs(fixture.models) do rows[#rows + 1] = { model.id, model.label } end
    return frame({ dimension("value"), dimension("label") }, rows)
end

function M.models(input)
    local index, err = selection(input)
    if not index then return nil, err end
    local rows = {}
    for j, model in ipairs(fixture.models) do
        if index == 0 or index == j then
            rows[#rows + 1] = { model.label, model.calls, model.tokens, model.cost_cents / 100 }
        end
    end
    return frame({ dimension("model"), number("calls", "calls", true), number("tokens", "tokens", true),
        number("estimated_usd", "USD", true) }, rows)
end

function M.token_kinds(input)
    local index, err = selection(input)
    if not index then return nil, err end
    local rows = {}
    for k, kind in ipairs(fixture.token_kinds) do
        rows[k] = { kind[1], index == 0 and kind[2] or fixture.models[index].token_kinds[k] }
    end
    return frame({ dimension("kind"), number("tokens", "tokens", true) }, rows)
end

function M.token_counts(input)
    local index, err = selection(input)
    if not index then return nil, err end
    local function compact(value)
        if value % 10000000 == 0 and value >= 1000000000 then return string.format("%gB", value / 1000000000) end
        -- All-model counts are exact millions. Selected-model counts retain exact integers.
        if value % 1000000 == 0 then return string.format("%gM", value / 1000000) end
        return comma(value)
    end
    local counts = {}
    for k, kind in ipairs(fixture.token_kinds) do
        local value = index == 0 and kind[2] or fixture.models[index].token_kinds[k]
        counts[#counts + 1] = kind[1] .. " " .. compact(value)
    end
    return record(table.concat(counts, "\n") .. "\nTotal " .. compact(totals(index).tokens) .. " tokens.")
end

function M.adoption()
    return frame({ number("value", "seats", false), number("total", "seats", false) },
        { { fixture.active_users, fixture.seats } })
end

function M.apps()
    local rows = {}
    for _, app in ipairs(fixture.apps) do
        rows[#rows + 1] = { app.name, app.calls, math.floor(app.successes / app.calls * 1000 + 0.5) / 10,
            app.successes, app.errors, app.rejections }
    end
    return frame({ dimension("app"), number("calls", "calls", true), number("success_percent", "%", false),
        number("successes", "calls", true), number("errors", "calls", true), number("rejections", "calls", true) }, rows)
end

function M.latency()
    return frame({ number("p50_seconds", "seconds", false), number("p95_seconds", "seconds", false) },
        { { dataset.quantile(fixture.histogram, 0.5), dataset.quantile(fixture.histogram, 0.95) } })
end

function M.supporting()
    return M.scope_notes()
end

function M.scope_notes()
    return record("### Methodology and source\n\nGrowth compares equal 90-day totals, rounded to a whole percent. Weekly calls cover 31 Aug to 22 Nov 2026; 12 full weeks, with partial weeks omitted."
        .. "\n\nModel filters calls, cost, tokens and cache share. Seats, sessions, people, outcomes and latency stay All models. Clear Model to reset."
        .. "\n\nToken kinds are disjoint. Costs are scenario allocations, not provider prices. Source: demo-ultraviolet-v1.")
end

function M.report_context()
    return record("Fixture ends 25 Nov 2026 (UTC). Read times indicate refresh, not new observations. Synthetic data; methodology and source follow below.")
end

return M
