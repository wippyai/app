-- Pure, repeatable synthetic aggregates. No clock, SQL, network or writes.
local seed = require("seed")
local M = {}

local function sum(values)
    local total = 0
    for _, value in ipairs(values) do total = total + value end
    return total
end

-- Stable largest-remainder integer allocation, with input order breaking ties.
local function allocate(total, weights)
    local denominator, result, ranked, used = sum(weights), {}, {}, 0
    for i, weight in ipairs(weights) do
        local exact = total * weight / denominator
        result[i] = math.floor(exact)
        used = used + result[i]
        ranked[i] = { i = i, fraction = exact - result[i] }
    end
    table.sort(ranked, function(a, b)
        if a.fraction == b.fraction then return a.i < b.i end
        return a.fraction > b.fraction
    end)
    for i = 1, total - used do result[ranked[i].i] = result[ranked[i].i] + 1 end
    return result
end
M.allocate = allocate

-- Calendar arithmetic avoids machine timezone and daylight-saving differences.
function M.dates(start, count)
    local y, m, d = start:match("^(%d%d%d%d)%-(%d%d)%-(%d%d)$")
    y, m, d = tonumber(y), tonumber(m), tonumber(d)
    assert(y and m and d, "invalid demo start date")
    local result = {}
    for i = 1, count do
        result[i] = string.format("%04d-%02d-%02d", y, m, d)
        local days = { 31, (y % 4 == 0 and (y % 100 ~= 0 or y % 400 == 0)) and 29 or 28,
            31, 30, 31, 30, 31, 31, 30, 31, 30, 31 }
        d = d + 1
        if d > days[m] then d, m = 1, m + 1 end
        if m > 12 then m, y = 1, y + 1 end
    end
    return result
end

-- Rake the six model patterns to exact daily and model margins. Integer
-- residual allocation preserves both margins, including the last model.
local function matrix(row_totals, column_totals, random)
    local cells = {}
    for i, total in ipairs(row_totals) do
        cells[i] = {}
        local t = (i - 1) / (#row_totals - 1)
        local patterns = { 1 + 0.5 * math.sin(i * 0.43), 1,
            0.55 + 1.1 * t, (i % 9 < 2) and 2.6 or 0.8,
            (i % 7 == 4) and 1.9 or 0.85, 0.45 + 1.4 * t }
        for j, column in ipairs(column_totals) do
            cells[i][j] = total * column * patterns[j] * (0.94 + random() * 0.12)
        end
    end
    for _ = 1, 80 do
        for j, target in ipairs(column_totals) do
            local actual = 0
            for i in ipairs(row_totals) do actual = actual + cells[i][j] end
            for i in ipairs(row_totals) do cells[i][j] = cells[i][j] * target / actual end
        end
        for i, target in ipairs(row_totals) do
            local actual = sum(cells[i])
            for j in ipairs(column_totals) do cells[i][j] = cells[i][j] * target / actual end
        end
    end
    local rows_left, columns_left, ranked = {}, {}, {}
    for j, value in ipairs(column_totals) do columns_left[j] = value end
    for i, target in ipairs(row_totals) do
        rows_left[i] = target
        for j in ipairs(column_totals) do
            local value = math.floor(cells[i][j])
            ranked[#ranked + 1] = { i = i, j = j, fraction = cells[i][j] - value }
            cells[i][j] = value
            rows_left[i], columns_left[j] = rows_left[i] - value, columns_left[j] - value
        end
    end
    table.sort(ranked, function(a, b)
        if a.fraction ~= b.fraction then return a.fraction > b.fraction end
        if a.i ~= b.i then return a.i < b.i end
        return a.j < b.j
    end)
    for _, cell in ipairs(ranked) do
        local i, j = cell.i, cell.j
        if rows_left[i] > 0 and columns_left[j] > 0 then
            cells[i][j] = cells[i][j] + 1
            rows_left[i], columns_left[j] = rows_left[i] - 1, columns_left[j] - 1
        end
    end
    -- Complete any residual transport deterministically. Usually none remains.
    for i in ipairs(row_totals) do
        for j in ipairs(column_totals) do
            local n = math.min(rows_left[i], columns_left[j])
            cells[i][j] = cells[i][j] + n
            rows_left[i], columns_left[j] = rows_left[i] - n, columns_left[j] - n
        end
        assert(rows_left[i] == 0, "demo matrix row did not balance")
    end
    for _, n in ipairs(columns_left) do assert(n == 0, "demo matrix column did not balance") end
    return cells
end

function M.quantile(histogram, probability)
    local count = 0
    for _, bin in ipairs(histogram) do count = count + bin[2] end
    local target, seen = math.ceil(count * probability), 0
    for _, bin in ipairs(histogram) do
        seen = seen + bin[2]
        if seen >= target then return bin[1] end
    end
end

function M.generate(fixed_seed)
    local state = fixed_seed or seed.seed
    local function random()
        state = (state * 48271) % 2147483647
        return state / 2147483647
    end
    local fixture = { version = seed.version, seed = state, models = {}, apps = {},
        users = {}, teams = seed.teams, histogram = seed.latency, token_kinds = seed.token_kinds,
        budget_cents = seed.budget_cents, sessions = seed.sessions, prior_sessions = seed.prior_sessions,
        weekly_active_users = seed.weekly_active_users, active_users = 0, seats = 0 }
    local model_calls, prior_weights, tokens, cost_cents = {}, {}, 0, 0
    for j, model in ipairs(seed.models) do
        model_calls[j], prior_weights[j] = model[3], model[3] * (0.9 + random() * 0.2)
        tokens, cost_cents = tokens + model[4], cost_cents + model[5]
    end
    local prior_models = allocate(seed.prior_calls, prior_weights)
    local prior_daily = allocate(seed.prior_calls, seed.daily_calls)
    local selected_matrix = matrix(seed.daily_calls, model_calls, random)
    local prior_matrix = matrix(prior_daily, prior_models, random)
    local prior_cost = allocate(seed.prior_cost_cents, prior_weights)
    local prior_tokens = allocate(1800000000, prior_weights)
    local kinds = {}
    for k, kind in ipairs(seed.token_kinds) do kinds[k] = kind[2] end
    -- Token allocations use exact integer model and kind margins.
    local token_matrix = {}
    local kind_remaining, token_remaining = { table.unpack(kinds) }, tokens
    for j, model in ipairs(seed.models) do
        token_matrix[j] = j == #seed.models and kind_remaining or allocate(model[4], kind_remaining)
        if j ~= #seed.models then
            for k in ipairs(kinds) do kind_remaining[k] = kind_remaining[k] - token_matrix[j][k] end
        end
        token_remaining = token_remaining - model[4]
        fixture.models[j] = { id = model[1], label = model[2], calls = model[3],
            tokens = model[4], cost_cents = model[5], token_kinds = token_matrix[j],
            prior_calls = prior_models[j], prior_tokens = prior_tokens[j], prior_cost_cents = prior_cost[j] }
    end
    assert(token_remaining == 0, "demo token allocation did not reconcile")
    local function period(start, finish, daily, model_matrix, calls, period_tokens, period_cost)
        local result = { start = start, finish = finish, calls = calls, tokens = period_tokens,
            cost_cents = period_cost, days = {} }
        local dates = M.dates(start, 90)
        local sessions = allocate(start == seed.prior_start and seed.prior_sessions or seed.sessions, daily)
        for i, day in ipairs(dates) do
            result.days[i] = { day = day, calls = daily[i], models = model_matrix[i], sessions = sessions[i] }
        end
        return result
    end
    fixture.selected = period(seed.selected_start, seed.selected_end, seed.daily_calls,
        selected_matrix, sum(seed.daily_calls), tokens, cost_cents)
    fixture.prior = period(seed.prior_start, seed.prior_end, prior_daily,
        prior_matrix, seed.prior_calls, 1800000000, seed.prior_cost_cents)
    fixture.successes, fixture.errors, fixture.rejections = 0, 0, 0
    for _, app in ipairs(seed.apps) do
        fixture.apps[#fixture.apps + 1] = { name = app[1], successes = app[2], errors = app[3],
            rejections = app[4], calls = app[2] + app[3] + app[4] }
        fixture.successes = fixture.successes + app[2]
        fixture.errors, fixture.rejections = fixture.errors + app[3], fixture.rejections + app[4]
    end
    for _, team in ipairs(seed.teams) do
        fixture.active_users, fixture.seats = fixture.active_users + team[2], fixture.seats + team[3]
        for i = 1, team[3] do
            fixture.users[#fixture.users + 1] = { id = "demo-user-" .. tostring(#fixture.users + 1),
                team = team[1], active = i <= team[2], sessions = 0 }
        end
    end
    local active = {}
    for _, user in ipairs(fixture.users) do if user.active then active[#active + 1] = user end end
    local user_weights = {}
    for i in ipairs(active) do user_weights[i] = 1 + random() end
    local user_sessions = allocate(seed.sessions, user_weights)
    for i, user in ipairs(active) do user.sessions = user_sessions[i] end
    return fixture
end

function M.validate(args)
    args = args or {}
    for name in pairs(args) do
        if name ~= "model" and name ~= "start_date" and name ~= "end_date" and name ~= "period" then
            return nil, "unknown demo argument: " .. tostring(name)
        end
    end
    if args.period and args.period ~= "selected" and args.period ~= "prior" then return nil, "invalid demo period" end
    local prior = args.period == "prior"
    if args.start_date and args.start_date ~= (prior and seed.prior_start or seed.selected_start) then
        return nil, "demo start date must match the fixed 90-day period"
    end
    if args.end_date and args.end_date ~= (prior and seed.prior_end or seed.selected_end) then
        return nil, "demo end date must match the fixed 90-day period"
    end
    if args.model and args.model ~= "" then
        for j, model in ipairs(seed.models) do if model[1] == args.model then return j end end
        return nil, "unknown demo model"
    end
    return 0
end

return M
