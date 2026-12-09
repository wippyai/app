local dataset = require("dataset")
local views = require("views")
local ultraviolet = require("ultraviolet")
local io = require("io")
local registry = require("registry")
local build = require("build")
local specs = require("specs")
local publish = require("publish")
local json = require("json")
local check_layout = require("check_layout")
local claims = require("claims")

local function equal(a, b, context)
    assert(a == b, (context or "value") .. ": expected " .. tostring(b) .. ", got " .. tostring(a))
end
local function sum(rows, field)
    local total = 0
    for _, row in ipairs(rows) do total = total + row[field] end
    return total
end
local function main()
    local cases = {}
    local function case(name, run) cases[#cases + 1] = { name, run } end
    local f = dataset.generate()

    case("fixed seed reproduces every daily model cell and changes with a different seed", function()
        local again, different = dataset.generate(20261126), dataset.generate(7)
        local changed = false
        for i, day in ipairs(f.selected.days) do
            for j, value in ipairs(day.models) do
                equal(value, again.selected.days[i].models[j])
                if value ~= different.selected.days[i].models[j] then changed = true end
            end
        end
        assert(changed, "alternate seed must change model patterns")
        equal(f.selected.days[1].calls, 11963)
        equal(f.selected.days[90].calls, 20526)
        equal(f.version, "demo-ultraviolet-v1")
        local checksum = 0
        for _, day in ipairs(f.selected.days) do
            for _, value in ipairs(day.models) do checksum = (checksum * 31 + value) % 2147483647 end
        end
        equal(checksum, 121381278, "fixed-seed model checksum")
    end)
    case("both periods contain exactly 90 continuous fixed dates", function()
        for _, period in ipairs({ f.selected, f.prior }) do
            local dates = dataset.dates(period.start, 90)
            equal(#period.days, 90)
            local seen = {}
            for i, day in ipairs(period.days) do
                equal(day.day, dates[i])
                assert(not seen[day.day], "duplicate date")
                seen[day.day] = true
            end
            equal(period.days[90].day, period.finish)
        end
        equal(f.prior.finish, "2026-08-27")
        equal(f.selected.start, "2026-08-28")
        equal(dataset.dates("2028-02-28", 3)[2], "2028-02-29")
        equal(dataset.dates("2026-12-31", 2)[2], "2027-01-01")
    end)
    case("daily and model margins reconcile for both periods", function()
        for _, period in ipairs({ f.selected, f.prior }) do
            local totals = { 0, 0, 0, 0, 0, 0 }
            equal(sum(period.days, "calls"), period.calls)
            for _, day in ipairs(period.days) do
                equal(#day.models, 6)
                local calls = 0
                for j, value in ipairs(day.models) do
                    assert(value >= 0 and value == math.floor(value), "noninteger or negative model count")
                    calls, totals[j] = calls + value, totals[j] + value
                end
                equal(calls, day.calls)
            end
            for j, model in ipairs(f.models) do
                equal(totals[j], period == f.prior and model.prior_calls or model.calls)
            end
        end
        equal(f.selected.calls, 1240000)
        equal(f.prior.calls, 898550)
        equal(views.growth().rows[1][1], 38)
    end)
    case("weekday rhythm and later-period demand growth remain visible", function()
        local weekdays, weekends, first, last = 0, 0, 0, 0
        local weekday_count, weekend_count = 0, 0
        -- Selected fixture begins on Friday; indices 2 and 3 are weekend.
        for i, day in ipairs(f.selected.days) do
            local weekday = (i + 3) % 7
            if weekday == 5 or weekday == 6 then
                weekends, weekend_count = weekends + day.calls, weekend_count + 1
            else weekdays, weekday_count = weekdays + day.calls, weekday_count + 1 end
            if i <= 28 then first = first + day.calls end
            if i > 62 then last = last + day.calls end
        end
        assert(weekdays / weekday_count > weekends / weekend_count)
        assert(last > first)
    end)
    case("model tokens, disjoint kinds and scenario costs reconcile", function()
        equal(sum(f.models, "tokens"), 2480000000)
        equal(sum(f.models, "cost_cents"), 894000)
        equal(sum(f.models, "prior_cost_cents"), 744000)
        for j, model in ipairs(f.models) do
            local total = 0
            for _, value in ipairs(model.token_kinds) do total = total + value end
            equal(total, model.tokens, "model token total " .. tostring(j))
        end
        for k, kind in ipairs(f.token_kinds) do
            local total = 0
            for _, model in ipairs(f.models) do total = total + model.token_kinds[k] end
            equal(total, kind[2], "token kind " .. kind[1])
        end
    end)
    case("apps partition calls and outcomes exactly", function()
        equal(sum(f.apps, "calls"), f.selected.calls)
        equal(sum(f.apps, "successes"), 1230080)
        equal(sum(f.apps, "errors"), 6200)
        equal(sum(f.apps, "rejections"), 3720)
        for _, app in ipairs(f.apps) do equal(app.calls, app.successes + app.errors + app.rejections) end
    end)
    case("synthetic memberships and sessions reconcile without model double counting", function()
        equal(#f.users, 480)
        equal(f.active_users, 384)
        equal(sum(f.users, "sessions"), 84500)
        equal(sum(f.selected.days, "sessions"), 84500)
        local ids, active = {}, 0
        for _, user in ipairs(f.users) do
            assert(not ids[user.id])
            ids[user.id] = true
            if user.active then active = active + 1; assert(user.sessions > 0)
            else equal(user.sessions, 0) end
        end
        equal(active, 384)
        local adoption = views.adoption()
        equal(#adoption.rows, 1)
        equal(adoption.rows[1][1], active)
        equal(adoption.rows[1][2], #f.users)
        equal(adoption.rows[1][1] / adoption.rows[1][2] * 100, 80)
    end)
    case("latency percentiles come from all successful responses", function()
        equal(sum(f.histogram, 2), f.successes)
        equal(dataset.quantile(f.histogram, 0.5), 1.2)
        equal(dataset.quantile(f.histogram, 0.95), 3.4)
        equal(views.latency().rows[1][1], 1.2)
    end)
    case("weekly bars reconcile to twelve complete weeks and daily subset", function()
        local weekly = views.weekly_calls_by_model()
        equal(weekly.fields[1].name, "week_start")
        equal(#weekly.rows, 72)
        equal(weekly.rows[1][1], "2026-08-31")
        equal(weekly.rows[72][1], "2026-11-16")
        local total = 0
        for i = 4, 87 do total = total + f.selected.days[i].calls end
        equal(sum(weekly.rows, 3), total)
        for week = 0, 11 do
            local days, bars = 0, 0
            for i = 4 + week * 7, 10 + week * 7 do days = days + f.selected.days[i].calls end
            for j = 1, 6 do bars = bars + weekly.rows[week * 6 + j][3] end
            equal(days, bars)
        end
    end)
    case("every model filter updates all dependent aggregates consistently", function()
        local combined_calls, combined_prior, combined_cost, combined_tokens = 0, 0, 0, 0
        for model_index, model in ipairs(f.models) do
            local input = { args = { model = model.id, start_date = "2026-08-28", end_date = "2026-11-25" } }
            local current, prior = views.totals(input).rows[1], views.prior_totals(input).rows[1]
            equal(sum(views.daily_calls(input).rows, 2), current[1])
            equal(sum(views.token_kinds(input).rows, 2), current[2])
            equal(#views.weekly_calls_by_model(input).rows, 12)
            local weekly_calls = 0
            for i = 4, 87 do weekly_calls = weekly_calls + f.selected.days[i].models[model_index] end
            equal(sum(views.weekly_calls_by_model(input).rows, 3), weekly_calls)
            local detail = views.models(input).rows
            equal(#detail, 1)
            equal(detail[1][2], current[1]); equal(detail[1][3], current[2]); equal(detail[1][4], current[3])
            equal(views.growth(input).rows[1][1], math.floor((current[1] / prior[1] - 1) * 100 + 0.5))
            assert(views.story(input).text:find(model.label, 1, true))
            assert(views.story(input).text:find("Demo data: illustrative figures, not customer data", 1, true))
            assert(not views.story(input).text:find("Weekly", 1, true))
            assert(views.growth_story(input).text:find(string.format("+%.0f%%", (current[1] / prior[1] - 1) * 100), 1, true))
            combined_calls, combined_prior = combined_calls + current[1], combined_prior + prior[1]
            combined_cost, combined_tokens = combined_cost + current[3], combined_tokens + current[2]
        end
        equal(combined_calls, 1240000); equal(combined_prior, 898550)
        equal(combined_cost, 8940); equal(combined_tokens, 2480000000)
        equal(views.totals({ args = { model = "" } }).rows[1][1], 1240000)
    end)
    case("invalid model, dates, period and extra arguments fail closed", function()
        for _, args in ipairs({ { model = "real-data" }, { start_date = "2026-08-29" },
            { end_date = "2026-11-26" }, { period = "today" }, { customer = "x" } }) do
            local result, err = dataset.validate(args)
            equal(result, nil); assert(type(err) == "string")
        end
        local result, err = views.totals({ args = { model = "unknown" } })
        equal(result, nil); assert(err)
    end)
    case("page uses eight synthetic bindings and complete layouts excluding header controls", function()
        local spec = ultraviolet.spec()
        equal(spec.id, "demo_ultraviolet")
        equal(spec.title, "Usage growth in 90 days")
        local ids = {}
        for id, binding in pairs(spec.data) do
            assert(binding.ref:match("^demo%.ultraviolet:"))
            ids[#ids + 1] = binding.ref
        end
        equal(#ids, 8, "page-local point budget")
        table.sort(ids)
        io.print("Point ids (8 of 12): " .. table.concat(ids, ", "))
        equal(spec.data.apps, nil); equal(spec.tiles.apps, nil)
        equal(spec.data.latency, nil); equal(spec.data.scope_notes, nil)
        equal(spec.tiles.scope_notes, nil)
        local allowed = { text = true, kpi = true, chart = true, ["chart.echarts"] = true, stats = true, ["control.select"] = true }
        local tile_list = {}
        for id, tile in pairs(spec.tiles) do
            assert(allowed[tile.type]); tile_list[#tile_list + 1] = id .. "=" .. tile.type
        end
        table.sort(tile_list)
        equal(#tile_list, 10)
        io.print("Tiles: " .. table.concat(tile_list, ", "))
        for _, layout in pairs(spec.layout.layouts) do
            local seen = {}
            local function visit(node)
                if node.panel then
                    assert(spec.tiles[node.panel]); assert(not seen[node.panel]); seen[node.panel] = true
                    assert(node.panel ~= "model_picker", "header control leaked into layout")
                end
                for _, child in ipairs(node.children or {}) do visit(child) end
            end
            visit(layout)
            for id in pairs(spec.tiles) do assert(seen[id] or id == "model_picker", "tile missing in layout: " .. id) end
        end
        equal(views.story().text, "# +38%\n\nUsage grew 38% in 90 days"
            .. "\n\n28 Aug to 25 Nov 2026 · All models"
            .. "\n\nDemo data: illustrative figures, not customer data")
        assert(views.supporting().text:find("All models", 1, true))
    end)
    case("shared header, hero details, support cards and quiet notes expose scope", function()
        local s = ultraviolet.spec()
        equal(s.header.eyebrow, "AI usage intelligence")
        equal(s.header.badge, nil)
        equal(s.header.badge_note, nil)
        equal(s.header.controls[1], "model_picker"); equal(#s.header.controls, 1)
        assert(s.header.subtitle:find("28 Aug to 25 Nov 2026", 1, true))
        equal(s.footer, "report")
        equal(s.tiles.growth.emphasis, "quiet"); equal(s.tiles.daily.emphasis, "hero")
        equal(s.tiles.growth.options.size, "hero"); equal(s.tiles.growth.options.unit, "%")
        equal(s.tiles.growth.options.hero_size, 112)
        equal(s.tiles.spend.options.size, "support"); equal(s.tiles.sessions.options.size, "support")
        equal(s.tiles.growth.options.signed, true)
        equal(s.tiles.growth.details[1].field, "prior_calls")
        equal(s.tiles.growth.details[2].field, "selected_calls")
        equal(s.tiles.spend.fields.previous, "prior_estimated_usd")
        equal(s.tiles.sessions.fields.previous, "prior_sessions")
        equal(s.tiles.spend.options.unit, " USD"); equal(s.tiles.sessions.options.unit, nil)
        equal(s.tiles.sessions.options.caption, nil)
        equal(s.tiles.sessions.options.label, "Sessions / All models")
        for i, field in ipairs({ "weekly_active_users", "active_users", "adoption_percent", "licensed_seats" }) do
            equal(s.tiles.sessions.details[i].field, field)
        end
        equal(s.tiles.growth.options.details, s.tiles.growth.details)
        for _, id in ipairs({ "growth", "spend", "sessions", "stats" }) do
            equal(s.tiles[id].data.main, "summary")
        end
        equal(s.tiles.stats.type, "stats"); equal(#s.tiles.stats.options.items, 8)
        equal(s.tiles.stats.options.columns, 8)
        equal(s.tiles.supporting.emphasis, "quiet")
        equal(s.params.model.label, "Model")
        equal(s.params.model.default, nil, "null reset and initial state must converge")
        equal(s.tiles.growth.options.caption, "AI use is expanding.")
        equal(s.tiles.adoption_rate, nil)
        for _, id in ipairs({ "daily", "weekly", "adoption" }) do equal(s.tiles[id].type, "chart.echarts") end
        equal(s.tiles.daily.options.kind, "area"); equal(s.tiles.daily.options.glow, true)
        equal(s.tiles.daily.options.missing, "zero"); equal(s.tiles.weekly.options.missing, "observed")
        equal(s.tiles.weekly.options.grain, "week")
        equal(s.tiles.weekly.fields.x, "week_start")
        equal(s.tiles.daily.options.label, "Calls per day")
        equal(s.tiles.weekly.options.label, "Calls per week by model")
        equal(s.tiles.adoption.options.label, "Seat adoption")
        equal(s.tiles.tokens.options.label, "Token mix")
        equal(#s.tiles.daily.options.annotations, 1)
        equal(s.tiles.daily.options.annotations[1].x, "2026-10-15")
        equal(s.tiles.daily.options.annotations[1].label, "Support rollout")
        equal(s.tiles.tokens.type, "chart"); equal(s.tiles.tokens.options.kind, "doughnut")
        equal(s.tiles.weekly.options.kind, "stacked_area"); equal(s.tiles.weekly.fields.series, "model")
        equal(s.tiles.adoption.options.kind, "ring"); equal(s.tiles.adoption.options.missing, nil)
        equal(s.tiles.adoption.fields.value, "value"); equal(s.tiles.adoption.fields.total, "total")
        equal(s.tiles.adoption.options.caption, "seats active / All models")
        equal(s.tiles.adoption.options.value_label, "active"); equal(s.tiles.adoption.options.total_label, "licensed")
        equal(s.tiles.prior, nil); equal(s.tiles.selected, nil); equal(s.tiles.story, nil); equal(s.tiles.models, nil)
        local choices = views.model_options().rows
        equal(#choices, 6)
        for _, choice in ipairs(choices) do assert(choice[1] ~= "", "duplicate component reset option") end
        local notes = views.supporting().text
        for _, phrase in ipairs({ "### Methodology and source", "Equal 90-day totals",
            "Model filters calls, cost, tokens and cache share; others stay All models.", "Disjoint token kinds", "not provider prices", "demo-ultraviolet-v1" }) do
            assert(notes:find(phrase, 1, true), "missing note: " .. phrase)
        end
        assert(views.report_context().text:find("25 Nov 2026 UTC", 1, true))
        assert(views.report_context().text:find("refresh only", 1, true))
        assert(views.report_context().text:find("31 Aug to 22 Nov; partial weeks omitted", 1, true))
        assert(views.daily_context().text:find("illustrative, not causal", 1, true))
    end)
    case("responsive narrative rail and analysis order cover 1440, 768, 390 and 334 boards", function()
        local s = ultraviolet.spec()
        local desktop = s.layout.layouts.xl.children
        equal(desktop[1].direction, "horizontal")
        equal(desktop[1].children[1].children[1].panel, "growth"); equal(desktop[1].children[1].size, "292px")
        local analysis = desktop[1].children[2]
        equal(analysis.size, "1fr"); equal(analysis.children[1].panel, "daily")
        equal(analysis.children[2].children[1].panel, "weekly")
        equal(analysis.children[2].children[2].panel, "adoption")
        equal(desktop[2].children[1].panel, "spend")
        equal(desktop[2].children[2].panel, "sessions")
        equal(desktop[2].children[3].panel, "tokens")
        equal(s.tiles.token_counts, nil)
        equal(s.data.token_counts, nil)
        equal(s.tiles.tokens.options.size, "values")
        equal(s.tiles.tokens.options.unit, " tokens")
        equal(desktop[1].children[1].children[2].panel, "supporting")
        equal(#desktop[1].children[1].children, 2)
        equal(s.tiles.report_context, nil)
        equal(s.tiles.daily_context, nil)
        equal(s.tiles.daily.data.context, "daily_context")
        assert(views.supporting().text:find(views.report_context().text, 1, true))
        assert(292 - 44 >= 240, "desktop rail below hero minimum")
        equal(s.layout.layouts.default.children[1].panel, "growth")
        equal(s.layout.layouts.default.children[2].panel, "daily")
        equal(s.layout.layouts.md.children[1].children[1].panel, "growth")
        equal(s.layout.layouts.laptop.children[1].direction, "horizontal")
        equal(s.layout.layouts.laptop.children[1].children[1].children[1].panel, "growth")
        equal(s.layout.layouts.laptop.children[1].children[2].children[1].panel, "daily")
        -- The host uses 224 px for its sidebar and 12 px for its scrollbar.
        assert(1366 - 224 - 12 >= s.layout.breakpoints.lg, "1366 laptop must get desktop")
        assert(1280 - 224 - 12 >= s.layout.breakpoints.laptop, "1280 must get the two-column laptop composition")
        assert(1280 - 224 - 12 < s.layout.breakpoints.lg, "1280 uses the compact narrative row")
    end)
    case("audit content allowances retain every phone reading and exact count without shrinking type", function()
        local s = ultraviolet.spec()
        for _, sample in ipairs({ { 378, 294 }, { 334, 294 } }) do
            local slots = check_layout.resolve(s.layout.layouts.default, sample[1])
            -- Stats retain the audit's 294 px content. Values share one chart.
            assert(slots.stats.height - 68 >= sample[2], "phone stats allowance hides readings")
            assert(slots.tokens.height - 68 >= 360, "integrated token chart needs its value-legend claim")
        end
        for _, input in ipairs({ {}, { args = { model = "gpt-4-1-mini" } } }) do
            local summary = views.summary(input)
            for _, item in ipairs(s.tiles.stats.options.items) do
                equal(type(summary[item.field]), "number", "phone reading " .. item.field)
            end
        end
        assert(#views.daily_context().text < 160, "daily caveat must fit its smaller region")
        assert(#views.report_context().text < 120, "report caveat must fit its smaller region")
        assert(#views.supporting().text < 360, "combined context and methodology must fit its quiet tile")
    end)
    case("spend fits the audit content and token counts stay attached in shorter layouts", function()
        local s = ultraviolet.spec()
        for _, sample in ipairs({ { "xl", 1204, 1626 }, { "lg", 1130, 1830 }, { "laptop", 1044, 2230 }, { "md", 756, 2770 }, { "sm", 378, 3480 } }) do
            local tree = s.layout.layouts[sample[1]]
            local slots = check_layout.resolve(tree, sample[2])
            -- Real browser content includes padding and the facade's 48 px value.
            local spend_content = sample[1] == "xl" and 303 or 275
            assert(slots.spend.height - 68 >= spend_content, "spend must fit measured content")
            if sample[1] ~= "sm" then
                equal(slots.sessions.height, slots.tokens.height, "sessions share the token card height")
                equal(slots.spend.height, slots.tokens.height, "support cards share one height")
            end
            assert(slots.tokens.height - 68 >= 360, "token legend must fit the active claim")
            local function extent(node)
                local fixed = node.size and tonumber(node.size:match("^(%d+)px$"))
                if fixed then return fixed end
                local total = 0
                for _, child in ipairs(node.children or {}) do
                    if node.direction == "horizontal" then total = math.max(total, extent(child))
                    else total = total + extent(child) end
                end
                return total
            end
            assert(extent(tree) < sample[3], "report must be shorter than the audited allocation")
        end
    end)
    case("active module declares the page presentation options used by the demo", function()
        local s = ultraviolet.spec()
        local board, err = registry.get("wippy.dashboards.components:dashboard-layout")
        assert(board and not err, "active module must declare dashboard-layout")
        local function contains(list, value)
            for _, item in ipairs(list) do if item == value then return true end end
            return false
        end
        assert(contains(board.meta.props.properties.footer.enum, s.footer), "module does not support report footer")
        local scan = claims.scan()
        local options = claims.find(scan, "kpi").descriptor.options_schema.properties
        assert(contains(options.size.enum, s.tiles.spend.options.size), "module does not support support KPI size")
        local cap = s.tiles.growth.options.hero_size
        assert(cap >= options.hero_size.minimum and cap <= options.hero_size.maximum, "hero cap outside module contract")
        local columns = claims.find(scan, "stats").descriptor.options_schema.properties.columns
        assert(s.tiles.stats.options.columns >= columns.minimum and s.tiles.stats.options.columns <= columns.maximum,
            "summary columns outside module contract")
    end)
    case("real module size claims produce no slot_too_small warnings", function()
        local s = ultraviolet.spec()
        -- Publication adds the current frame contract before checking a spec.
        s.frame_version = 2
        local scan = claims.scan()
        for _, diagnostic in ipairs(scan.diagnostics or {}) do io.eprint(json.encode(diagnostic)) end
        local missing_claims = {}
        for _, tile in pairs(s.tiles) do
            if not claims.find(scan, tile.type) then missing_claims[tile.type] = true end
        end
        local warnings = check_layout.warnings(s)
        for _, warning in ipairs(warnings) do
            io.eprint(json.encode(warning))
        end
        -- Browser previews consume the tested spec instead of duplicating its layout.
        io.print("ULTRAVIOLET_BROWSER_SPEC " .. json.encode(s))
        for _, sample in ipairs({ { 1920, 1684 }, { 1440, 1204 }, { 1366, 1130 }, { 1280, 1044 }, { 768, 756 }, { 390, 378 },
            { 0, 334 }, { 0, 364 }, { 0, 450 }, { 0, 451 }, { 0, 699 }, { 0, 700 }, { 0, 999 }, { 0, 1000 }, { 0, 1119 }, { 0, 1120 }, { 0, 1143 }, { 0, 1144 }, { 0, 1599 }, { 0, 1600 } }) do
            local viewport, width = sample[1], sample[2]
            local key = width >= s.layout.breakpoints.xxl and "xxl" or width >= s.layout.breakpoints.xl and "xl" or width >= s.layout.breakpoints.lg and "lg"
                or width >= s.layout.breakpoints.laptop and "laptop" or width >= s.layout.breakpoints.md and "md"
                or width >= s.layout.breakpoints.sm and "sm" or "default"
            local slots = check_layout.resolve(s.layout.layouts[key], width)
            local spans = {}
            for id, dimensions in pairs(slots) do
                local tile = s.tiles[id]
                -- At or above the 364 px board minimum, pass the slot width and board width, as the
                -- core publish check does. Without them the claim uses the 112 px hero cap, which
                -- the tablet board never draws. Below the minimum the board is not drawn, so the
                -- plain claim keeps the taller allocation honest.
                local descriptor = claims.find(scan, tile.type).descriptor
                local size = width >= s.layout.breakpoints.sm
                    and claims.size_for(descriptor, tile.options, tile.fields, nil, dimensions.width - 44, width)
                    or claims.size_for(descriptor, tile.options)
                assert(dimensions.width - 44 >= size.width.min, key .. "/" .. id .. " width below claim")
                assert(dimensions.height - 68 >= size.height.min, key .. "/" .. id .. " height below claim")
                spans[#spans + 1] = id .. "=" .. dimensions.width .. "x" .. dimensions.height
            end
            table.sort(spans)
            io.print("Viewport " .. viewport .. " / board " .. width .. " (" .. key .. "): " .. table.concat(spans, ", "))
        end
        assert(next(missing_claims) == nil, "missing real claim " .. tostring(next(missing_claims)))
        equal(#warnings, 0, "actual module layout warnings")
    end)
    case("visible token names and exact counts reconcile for all models and each model", function()
        equal(views.token_counts().text, "Prompt 1.2B\nCompletion 480M\nCache read 720M\nCache write 80M\nTotal 2.48B tokens.")
        equal(views.token_counts({ args = { model = "gpt-4-1-mini" } }).text,
            "Prompt 48M\nCompletion 19.2M\nCache read 28.8M\nCache write 3.2M\nTotal 99.2M tokens.")
        for _, model in ipairs(f.models) do
            local input = { args = { model = model.id } }
            local text = views.token_counts(input).text
            local function reading(label)
                local value, unit = text:match(label .. " ([%d,%.]+)([BM]?)")
                assert(value, "missing token count " .. label)
                return tonumber((value:gsub(",", ""))) * (unit == "B" and 1000000000 or unit == "M" and 1000000 or 1)
            end
            for _, kind in ipairs(views.token_kinds(input).rows) do
                equal(reading(kind[1]), kind[2], "exact token kind " .. kind[1])
            end
            equal(reading("Total"), model.tokens, "exact token total")
        end
        local value, err = views.token_counts({ args = { model = "unknown" } })
        equal(value, nil); assert(err)
    end)
    case("shared summary reconciles with every model and keeps global measures explicit", function()
        local base = views.summary()
        equal(base.selected_calls, 1240000); equal(base.prior_calls, 898550); equal(base.growth_percent, 38)
        equal(base.estimated_usd, 8940); equal(base.prior_estimated_usd, 7440)
        equal(base.cost_per_thousand, 7.21); equal(base.prior_cost_per_thousand, 8.28)
        equal(base.unit_cost_reduction_percent, 12.9)
        equal(base.budget_percent, 74.5); equal(base.budget_usd, 12000)
        equal(base.tokens, 2480000000); equal(base.tokens_billions, 2.48); equal(base.cache_share_percent, 32.3)
        equal(base.adoption_percent, 80); equal(base.weekly_active_users, 312)
        equal(base.active_users, 384); equal(base.licensed_seats, 480)
        equal(base.sessions, 84500); equal(base.prior_sessions, 68000)
        equal(sum(f.prior.days, "sessions"), base.prior_sessions)
        equal(base.success_percent, 99.2); equal(base.rejected_percent, 0.3)
        local selected, prior, cost, tokens = 0, 0, 0, 0
        for _, model in ipairs(f.models) do
            local input = { args = { model = model.id } }
            local s = views.summary(input)
            equal(s.selected_calls, sum(views.daily_calls(input).rows, 2))
            equal(s.tokens, sum(views.token_kinds(input).rows, 2))
            equal(s.estimated_usd, model.cost_cents / 100)
            equal(s.growth_percent, views.growth(input).rows[1][1])
            equal(s.cost_per_thousand, math.floor(s.estimated_usd * 100000 / s.selected_calls + 0.5) / 100)
            for _, field in ipairs({ "sessions", "prior_sessions", "active_users", "licensed_seats", "weekly_active_users",
                "adoption_percent", "successes", "errors", "rejections", "p50_seconds", "p95_seconds" }) do
                equal(s[field], base[field], "All-model field " .. field)
            end
            assert(views.daily_context(input).text:find("90/90 active days / " .. model.label, 1, true))
            local kinds = views.token_kinds(input).rows
            equal(s.cache_share_percent, math.floor((kinds[3][2] + kinds[4][2]) / s.tokens * 1000 + 0.5) / 10)
            selected, prior = selected + s.selected_calls, prior + s.prior_calls
            cost, tokens = cost + s.estimated_usd, tokens + s.tokens
        end
        equal(selected, base.selected_calls); equal(prior, base.prior_calls)
        equal(cost, base.estimated_usd); equal(tokens, base.tokens)
        equal(views.summary({ args = { model = "" } }).selected_calls, base.selected_calls)
        local value, err = views.summary({ args = { model = "invalid" } })
        equal(value, nil); assert(err)
    end)
    case("loaded point declarations match their returned frames and examples", function()
        local spec = ultraviolet.spec()
        for name, binding in pairs(spec.data) do
            local entry, read_err = registry.get(binding.ref)
            assert(entry and entry.meta, "missing declaration " .. binding.ref .. ": " .. tostring(read_err))
            local meta, output = entry.meta, views[name]()
            equal(meta.type, "wippy.dashboards.point")
            assert(meta.title:find("Demo", 1, true))
            assert(#meta.description <= 300)
            assert(meta.live_read ~= true, "fixture cannot claim current source freshness")
            if meta.output.shape == "record" then
                if name == "summary" then
                    for _, field in ipairs(meta.output.fields) do
                        equal(type(output[field.name]), "number", name .. " numeric record field " .. field.name)
                        equal(type(meta.example.data[field.name]), "number")
                        assert(math.abs(meta.example.data[field.name] - output[field.name]) < 0.000001,
                            "example differs for " .. field.name)
                    end
                else assert(type(output.text) == "string") end
            else
                equal(output.schema, "wippy.dashboard_frame/v1")
                equal(#output.fields, #meta.output.fields)
                for i, declared in ipairs(meta.output.fields) do
                    for _, property in ipairs({ "name", "type", "role", "unit", "nullable", "additive" }) do
                        equal(output.fields[i][property], declared[property], name .. " field " .. property)
                        equal(meta.example.data.fields[i][property], declared[property], name .. " example field " .. property)
                    end
                end
                for _, row in ipairs(output.rows) do
                    equal(#row, #output.fields)
                    for i, cell in ipairs(row) do
                        equal(type(cell), output.fields[i].type == "number" and "number" or "string")
                    end
                end
            end
        end
    end)
    case("publication selection publishes one demo page and preserves base revision", function()
        local result, err = build.build_pages({ page = "ultraviolet" })
        equal(err, nil); equal(#result.pages, 1)
        local published = result.pages[1]
        equal(published.id, "demo_ultraviolet")
        equal(published.base_revision, 7)
        for _, binding in pairs(published.body.data) do assert(binding.ref:match("^demo%.ultraviolet:")) end
        local rejected, failure = build.build_pages({ page = "unknown" })
        equal(rejected, nil); assert(failure:find("bad_request", 1, true))
        equal(#specs.all(), 3, "legacy spec selection is unchanged")
    end)

    local function refused(edit, code, message)
        local spec = ultraviolet.spec()
        edit(spec)
        local raw, encode_err = json.encode(spec)
        equal(encode_err, nil)
        local result, err = publish.publish(raw)
        equal(result, nil, "invalid spec must not publish")
        assert(err, "refusal must include an error")
        equal(err.status, 400); equal(err.code, code or "invalid_spec")
        if message then assert(err.message:find(message, 1, true), err.message) end
    end
    case("publication rejects a thirteenth unused alias of an existing point", function()
        refused(function(spec)
            for i = 1, 5 do spec.data["extra_" .. tostring(i)] = spec.data.summary end
        end,
            "invalid_spec", "at most 12 data points per page")
    end)
    case("publication rejects the original fifteen-point page budget", function()
        refused(function(spec)
            for _, id in ipairs({ "apps", "latency", "scope_notes", "growth_story", "story", "totals", "prior_totals" }) do
                spec.data[id] = { kind = "function", ref = "demo.ultraviolet:" .. id }
            end
        end, "invalid_spec", "at most 12 data points per page")
    end)
    case("publication rejects duplicate JSON keys and checks the stored revision", function()
        for _, raw in ipairs({ '{"publish":true,"publish":true}',
            '{"publish":true,"nested":{"x":1,"\\u0078":2}}' }) do
            local result, err = publish.publish(raw)
            equal(result, nil); equal(err.code, "bad_request", err.message)
        end
        local spec = ultraviolet.spec()
        local result, err = publish.publish(json.encode(spec))
        equal(result, nil); equal(err.code, "base_revision_required")
        spec.base_revision = 6
        result, err = publish.publish(json.encode(spec))
        equal(result, nil); equal(err.status, 409); equal(err.code, "revision_conflict")
        equal(err.current_revision, 7)
        spec.base_revision = 7
        result, err = publish.publish(json.encode(spec))
        equal(err, nil); equal(result.revision, 8)
    end)
    case("publication validates envelope, metadata, routes and resource limits", function()
        refused(function(s) s.publish = false end)
        refused(function(s) s.spec = "unknown" end)
        refused(function(s) s.id = "Bad id" end)
        refused(function(s) s.title = string.rep("x", 121) end)
        refused(function(s) s.title = "bad\nname" end)
        refused(function(s) s.icon = 1 end)
        refused(function(s) s.order = -1 end)
        refused(function(s) s.time_zone = false end)
        refused(function(s) s.route = "/api/demo" end, "reserved_route")
        refused(function(s) s.route = "/dash/ultraviolet/" end, "invalid_route")
        refused(function(s) s.base_revision = 0.5 end, "bad_request")
        refused(function(s) s.idempotency_key = "bad key" end, "bad_request")
        refused(function(s) for i = 1, 9 do s.params["p" .. i] = { type = "string" } end end)
        refused(function(s) for i = 1, 31 do s.tiles["t" .. i] = s.tiles.growth end end)
        for _, raw in ipairs({ "", "{", "false", string.rep(" ", 262145) }) do
            local result, err = publish.publish(raw)
            equal(result, nil); equal(err.code, "invalid_spec")
        end
    end)
    case("publication validates declarations, args and parameter option sources", function()
        refused(function(s) s.data.summary.kind = "sql" end)
        refused(function(s) s.data.summary.ref = "demo.ultraviolet:missing" end, "undeclared_point")
        refused(function(s) s.data.summary.ref = "demo.ultraviolet:dataset" end, "undeclared_point")
        refused(function(s) s.data.summary.args = "bad" end)
        refused(function(s) s.data.summary.args.model = { ["$param"] = "missing" } end)
        refused(function(s) s.data.summary.args.model.extra = true end)
        refused(function(s) s.data.summary.args.model = { nested = { ["$param"] = "model" } } end)
        refused(function(s) s.params.model.type = "unknown" end)
        refused(function(s) s.params.model.from_path = -1 end)
        refused(function(s) s.params.model.options.data = "missing" end, "undeclared_point")
        refused(function(s) s.params.model.options.data = "summary" end, "format_mismatch")
    end)
    case("publication validates tile inputs, shapes, fields, options and events", function()
        refused(function(s) s.tiles.daily.type = "unknown" end, "unknown_tile")
        refused(function(s) s.tiles.daily.data.main = "missing" end, "undeclared_point")
        refused(function(s) s.tiles.daily.data.extra = "daily_calls" end)
        refused(function(s) s.tiles.daily.data.main = "supporting" end, "format_mismatch")
        refused(function(s) s.tiles.daily.fields.y = { "day" } end, "format_mismatch")
        refused(function(s) s.tiles.daily.fields.y = { "missing" } end, "format_mismatch")
        refused(function(s) s.tiles.daily.fields.extra = "calls" end)
        refused(function(s) s.tiles.daily.options.kind = "stacked" end)
        refused(function(s) s.tiles.daily.options.label = 42 end)
        refused(function(s) s.tiles.daily.options.glow = "true" end)
        refused(function(s) s.tiles.weekly.options.missing = "interpolate" end)
        refused(function(s) s.tiles.weekly.options.grain = "year" end)
        refused(function(s) s.tiles.daily.options.annotations = "bad" end)
        refused(function(s) s.tiles.daily.options.annotations = { { x = {}, label = "Support rollout" } } end)
        refused(function(s) s.tiles.daily.options.annotations = { { x = "2026-10-15", label = "" } } end)
        refused(function(s) s.tiles.daily.options.annotations = { { x = "2026-10-15", label = "Support rollout", formatter = "bad" } } end)
        refused(function(s) s.tiles.adoption.options.caption = 80 end)
        refused(function(s) s.tiles.adoption.fields.total = nil end, "format_mismatch")
        refused(function(s) s.tiles.daily.fields.x = nil end, "format_mismatch")
        refused(function(s) s.tiles.model_picker.param = "missing" end)
        refused(function(s) s.tiles.daily.state_display = { error = "unknown" } end)
        refused(function(s) s.tiles.daily.live = { stream = "true" } end)
        refused(function(s) s.tiles.daily.on = { bad = { set = {} } } end)
        refused(function(s) s.tiles.daily.on = { select = { set = { missing = 1 } } } end)
    end)
    case("publication validates header controls, report footer, emphasis, KPI and stats additions", function()
        refused(function(s) s.header.controls = { "daily" } end)
        refused(function(s) s.header.controls = { "model_picker", "model_picker" } end)
        refused(function(s) s.header.controls = { "missing" } end)
        refused(function(s) s.header.subtitle = false end)
        refused(function(s) s.header.subtitle = "Scope: {missing}" end)
        refused(function(s) s.header.subtitle = "Scope: {model" end)
        refused(function(s) s.header.badge = string.rep("x", 81) end)
        refused(function(s) s.header.eyebrow = "bad\nlabel" end)
        refused(function(s) s.footer = "hidden" end)
        refused(function(s) s.tiles.growth.emphasis = "loud" end)
        refused(function(s) s.tiles.growth.options.size = "giant" end)
        refused(function(s) s.tiles.growth.options.hero_size = 113 end)
        refused(function(s) s.tiles.growth.options.hero_size = "100" end)
        refused(function(s) s.tiles.growth.options.signed = "true" end)
        refused(function(s) s.tiles.spend.options.good_direction = "left" end)
        refused(function(s) s.tiles.spend.fields.previous = "missing" end, "format_mismatch")
        refused(function(s) s.tiles.growth.details[1].field = "missing" end, "format_mismatch")
        refused(function(s) s.tiles.stats.options.items[1].field = "missing" end, "format_mismatch")
        refused(function(s) s.tiles.stats.options.items = {} end)
        refused(function(s) s.tiles.stats.options.columns = 0 end)
        refused(function(s) s.tiles.stats.options.columns = 2.5 end)
        refused(function(s) for i = 1, 13 do s.tiles.stats.options.items[i] = { field = "sessions", label = "Sessions" } end end)
        refused(function(s) for i = 1, 9 do s.tiles.growth.details[i] = { field = "prior_calls", label = "Prior" } end end)
        refused(function(s) s.tiles.stats.options.items[1].label = nil end)
        refused(function(s) s.tiles.stats.options.items[1].extra = true end)
        refused(function(s) s.layout.layouts.default.children[1].panel = "model_picker" end)
        refused(function(s) s.header.controls = {} end)
    end)
    case("publication validates every responsive layout and its size grammar", function()
        refused(function(s) s.layout.layouts.default = nil end)
        refused(function(s) s.layout.layouts.md = nil end)
        refused(function(s) s.layout.layouts.extra = s.layout.layouts.md end)
        refused(function(s) s.layout.breakpoints.md = 0 end)
        refused(function(s) table.remove(s.layout.layouts.default.children) end)
        refused(function(s) s.layout.layouts.default.children[1].panel = "missing" end)
        refused(function(s) s.layout.layouts.default.children[2] = s.layout.layouts.default.children[1] end)
        refused(function(s) s.layout.layouts.default.children[1].size = "auto" end)
        refused(function(s) s.layout.layouts.default.children[1].minSize = "1fr" end)
        refused(function(s) s.layout.layouts.default.children[1].fixed = "true" end)
        refused(function(s) s.layout.layouts.default.direction = "diagonal" end)
        refused(function(s)
            local root = s.layout.layouts.default
            for _ = 1, 8 do root = { direction = "vertical", children = { root } } end
            s.layout.layouts.default = root
        end)
    end)

    local failed = 0
    for _, entry in ipairs(cases) do
        local ok, err = pcall(entry[2])
        if ok then io.print("PASS " .. entry[1])
        else failed = failed + 1; io.eprint("FAIL " .. entry[1] .. ": " .. tostring(err)) end
    end
    io.print(string.format("Ultraviolet demo: %d/%d passed", #cases - failed, #cases))
    return failed == 0 and 0 or 1
end

return { main = main }
