-- Test-only adapter for the function-backed built-in tiles used by Ultraviolet.
-- Mirrors src/spec.lua, src/routes.lua and src/check/{points,tiles}.lua of
-- wippy-dashboards rc2-design. Unsupported features fail closed; this is not a
-- replacement for the engine's service, permissions or database checks.
local json = require("json")
local registry = require("registry")
local M = {}

local function need(ok, message, code)
    if not ok then error({ code = code or "invalid_spec", message = message }) end
end
local function object(value, where)
    need(type(value) == "table", where .. " must be an object")
    return value
end
local function count(value)
    local n = 0
    for _ in pairs(value) do n = n + 1 end
    return n
end
local function array(value)
    if type(value) ~= "table" then return false end
    for i = 1, count(value) do if value[i] == nil then return false end end
    return true
end
local function name(value)
    return type(value) == "string" and #value <= 41 and value:match("^[a-z][a-z0-9_]*$")
end
local function size(value, pixels)
    if type(value) ~= "string" then return false end
    local number = value:match("^(.-)px$")
    if not pixels then number = number or value:match("^(.-)fr$") or value:match("^(.-)%%$") end
    return number and (number:match("^%d+$") or number:match("^%d+%.%d+$")) and tonumber(number) > 0
end
local function reference(value, depth)
    if type(value) ~= "table" then return false end
    if depth > 8 or value["$param"] ~= nil or value["$event"] ~= nil then return true end
    for _, child in pairs(value) do if reference(child, depth + 1) then return true end end
    return false
end
local function options_depth(value, depth)
    if type(value) ~= "table" then return depth end
    local deepest = depth
    for _, child in pairs(value) do deepest = math.max(deepest, options_depth(child, depth + 1)) end
    return deepest
end

local shapes = { text = { record = true }, kpi = { scalar = true, record = true }, stats = { record = true },
    chart = { series = true, category = true }, table = { table = true, category = true, series = true },
    ["chart.echarts"] = { series = true, category = true, scalar = true },
    ["control.select"] = { options = true } }
local slots = { text = { text = {} }, stats = {},
    kpi = { value = { role = "measure", number = true, decimal = true },
        previous = { role = "measure", number = true, decimal = true, optional = true } },
    chart = { x = { role = "dimension", date = true, time = true, number = true, string = true },
        y = { role = "measure", number = true, decimal = true, multiple = true },
        series = { role = "dimension", string = true, optional = true } },
    ["chart.echarts"] = {
        x = { role = "dimension", date = true, time = true, number = true, string = true, optional = true },
        y = { role = "measure", number = true, decimal = true, multiple = true, optional = true },
        series = { role = "dimension", string = true, optional = true },
        value = { role = "measure", number = true, decimal = true, optional = true },
        total = { role = "measure", number = true, decimal = true, optional = true },
    },
    table = { columns = { multiple = true, optional = true } },
    ["control.select"] = { value = { role = "dimension" }, label = { role = "dimension", string = true, optional = true } } }

local function validate(body)
    object(body, "body")
    need(body.publish == true, "publish must be true")
    need(body.spec == "wippy.dashboard_page/v1", "invalid spec version")
    need(name(body.id) and #body.id >= 2, "invalid page id")
    need(type(body.title) == "string" and #body.title >= 1 and #body.title <= 120 and not body.title:find("%c"), "invalid title")
    need(body.icon == nil or (type(body.icon) == "string" and #body.icon <= 80 and not body.icon:find("%c")), "invalid icon")
    need(body.order == nil or (type(body.order) == "number" and body.order % 1 == 0 and body.order >= 0 and body.order <= 10000), "invalid order")
    need(body.time_zone == nil or (type(body.time_zone) == "string" and #body.time_zone <= 64), "invalid time_zone")
    local base = body.base_revision
    need(base == nil or (type(base) == "number" and base >= 0 and base % 1 == 0 and base <= 9007199254740991), "invalid base_revision", "bad_request")
    local key = body.idempotency_key
    need(key == nil or (type(key) == "string" and #key >= 1 and #key <= 128 and key:match("^[%w._:~%-]+$")), "invalid idempotency_key", "bad_request")
    local route = body.route
    need(type(route) == "string", "route must be a string", "invalid_route")
    local segments = {}
    for part in route:gmatch("[^/]+") do
        need(part:match("^[a-z0-9][a-z0-9%-]*$"), "invalid route segment", "invalid_route")
        segments[#segments + 1] = part
    end
    need(#segments >= 1 and #segments <= 4 and route == "/" .. table.concat(segments, "/"), "invalid route", "invalid_route")
    local reserved = { login = true, logout = true, chat = true, keeper = true, c = true,
        web = true, page = true, app = true, api = true, wc = true }
    need(not reserved[segments[1]], "reserved route", "reserved_route")
    local params, data, tiles = body.params or {}, body.data or {}, body.tiles or {}
    object(params, "params"); object(data, "data"); object(tiles, "tiles")
    local actions = object(body.actions or {}, "actions")
    need(next(actions) == nil, "action validation is outside this fixture harness")
    need(count(params) <= 8, "at most 8 parameters per page")
    need(count(tiles) <= 30, "at most 30 tiles per page")
    need(body.footer == nil or body.footer == "quiet" or body.footer == "full" or body.footer == "report", "invalid footer")
    local controls = {}
    if body.header ~= nil then
        local header = object(body.header, "header")
        local limits = { eyebrow = 120, subtitle = 500, badge = 80, badge_note = 500 }
        for key, value in pairs(header) do
            need(limits[key] ~= nil or key == "controls", "unknown header field")
            if limits[key] then
                need(type(value) == "string" and #value <= limits[key] and not value:find("%c"), "invalid header " .. key)
            end
        end
        local invalid_param
        local remaining = (header.subtitle or ""):gsub("{([^{}]+)}", function(id)
            if not name(id) or params[id] == nil then invalid_param = true end
            return ""
        end)
        need(not invalid_param and not remaining:find("[{}]"), "invalid header subtitle parameter")
        need(array(header.controls or {}), "header controls must be a list")
        for _, id in ipairs(header.controls or {}) do
            need(type(id) == "string" and tiles[id] and tiles[id].type == "control.select"
                and type(tiles[id].param) == "string", "header needs a control tile")
            need(not controls[id], "duplicate header control")
            controls[id] = true
        end
    end
    local param_types = { select = true, date = true, string = true, number = true, boolean = true }
    for id, p in pairs(params) do
        need(name(id), "bad parameter name"); object(p, "parameter")
        need(param_types[p.type], "invalid parameter type")
        need(p.label == nil or (type(p.label) == "string" and #p.label <= 120), "invalid parameter label")
        need(p.from_path == nil or (type(p.from_path) == "number" and p.from_path >= 0 and p.from_path % 1 == 0), "invalid from_path")
        if p.options ~= nil then
            object(p.options, "parameter options")
            need(type(p.options.data) == "string" and data[p.options.data] ~= nil, "undeclared options point", "undeclared_point")
        end
    end
    local outputs = {}
    for id, p in pairs(data) do
        need(name(id), "bad data point name"); object(p, "data point")
        need(p.kind == nil or p.kind == "function", "point must be of kind function")
        need(type(p.ref) == "string" and p.ref ~= "", "missing point ref", "undeclared_point")
        local decl, err = registry.get(p.ref)
        local meta = not err and decl and decl.meta
        need(type(meta) == "table" and meta.type == "wippy.dashboards.point"
            and type(meta.args_schema) == "table" and next(meta.args_schema) ~= nil,
            "point has no declaration with args_schema", "undeclared_point")
        need(meta.func ~= nil and meta.mapping == nil and p.mapper == nil and p.output == nil,
            "mapper validation is outside this fixture harness")
        for arg, value in pairs(object(p.args or {}, "point args")) do
            need(type(arg) == "string", "args must be an object")
            if type(value) == "table" and value["$param"] ~= nil then
                need(count(value) == 1 and type(value["$param"]) == "string" and params[value["$param"]] ~= nil,
                    "arg must be exactly { $param = <declared parameter> }")
            else need(not reference(value, 1), "arg contains a nested reference") end
        end
        outputs[id] = object(meta.output, "point output")
    end
    -- Count page-local keys, including unused points and aliases of the same ref.
    need(count(data) <= 12, "at most 12 data points per page")
    for id, tile in pairs(tiles) do
        need(name(id), "bad tile id"); object(tile, "tile")
        local accepted = shapes[tile.type]
        need(accepted, "unknown tile type", "unknown_tile")
        need(tile.emphasis == nil or tile.emphasis == "hero" or tile.emphasis == "default" or tile.emphasis == "quiet", "invalid emphasis")
        local input = object(tile.data or {}, "tile data")
        for key, point in pairs(input) do
            need(key == "main" or (key == "context" and tile.type == "chart.echarts"), "unknown tile input")
            need(type(point) == "string" and data[point] ~= nil, "undeclared tile point", "undeclared_point")
            if key == "context" then need(outputs[point].shape == "record", "context needs a text record", "format_mismatch") end
        end
        local main = input.main
        if tile.param ~= nil then
            need(type(tile.param) == "string" and params[tile.param] ~= nil, "undeclared tile parameter")
            local p = params[tile.param]
            if p.options then
                need(outputs[p.options.data].shape == "options", "parameter options need shape options", "format_mismatch")
                main = main or p.options.data
            end
        end
        need(main ~= nil, "tile needs input main", "undeclared_point")
        local output = outputs[main]
        need(output and accepted[output.shape], "tile rejects point shape", "format_mismatch")
        local fields = object(tile.fields or {}, "tile fields")
        for slot, value in pairs(fields) do
            need(slots[tile.type][slot] ~= nil, "unknown field slot")
            need(type(value) == "string" or (array(value) and #value > 0), "invalid field mapping")
            if type(value) == "table" then
                for _, field in ipairs(value) do need(type(field) == "string", "invalid field name") end
            end
        end
        if type(output.fields) == "table" and #output.fields > 0 then
            local lookup = {}
            for _, field in ipairs(output.fields) do lookup[field.name] = field end
            for slot, rule in pairs(slots[tile.type]) do
                local mapped = fields[slot] or (lookup[slot] and slot)
                need(mapped ~= nil or rule.optional, "required field slot missing", "format_mismatch")
                if mapped ~= nil then
                    local list = type(mapped) == "table" and mapped or { mapped }
                    need(rule.multiple or #list == 1, "field slot is not multiple", "format_mismatch")
                    for _, field in ipairs(list) do
                        local f = lookup[field]
                        need(f and (not rule.role or f.role == rule.role), "field missing or wrong role", "format_mismatch")
                        local typed = rule.number or rule.string or rule.date
                        need(not typed or rule[f.type], "wrong field type", "format_mismatch")
                    end
                end
            end
        end
        local options = object(tile.options or {}, "tile options")
        need(options_depth(options, 0) <= 16, "options exceed 16 levels")
        need(options.label == nil or type(options.label) == "string", "invalid option label")
        local function readings(items, where, minimum, maximum)
            need(array(items) and #items >= minimum and #items <= maximum, where .. " has an invalid item count")
            for _, item in ipairs(items) do
                object(item, where .. " item")
                need(type(item.field) == "string" and #item.field > 0 and type(item.label) == "string",
                    where .. " needs field and label")
                for key in pairs(item) do
                    need(key == "field" or key == "label" or key == "unit" or key == "prefix", "unknown reading property")
                end
                local found
                for _, field in ipairs(output.fields or {}) do if field.name == item.field then found = field end end
                need(found and found.role == "measure" and (found.type == "number" or found.type == "decimal"),
                    where .. " needs a numeric field", "format_mismatch")
                for _, key in ipairs({ "label", "unit", "prefix" }) do
                    need(item[key] == nil or type(item[key]) == "string", "invalid " .. where .. " " .. key)
                end
            end
        end
        if tile.type == "kpi" then
            for _, key in ipairs({ "eyebrow", "unit", "prefix", "caption", "baseline_label" }) do
                need(options[key] == nil or type(options[key]) == "string", "invalid KPI " .. key)
            end
            need(options.signed == nil or type(options.signed) == "boolean", "invalid KPI signed")
            need(options.size == nil or options.size == "hero" or options.size == "support"
                or options.size == "default" or options.size == "compact", "invalid KPI size")
            need(options.hero_size == nil or (type(options.hero_size) == "number"
                and options.hero_size >= 32 and options.hero_size <= 112), "invalid KPI hero_size")
            need(options.good_direction == nil or options.good_direction == "up" or options.good_direction == "down", "invalid KPI direction")
            if tile.details ~= nil then readings(tile.details, "KPI details", 0, 8) end
            if options.details ~= nil then readings(options.details, "KPI option details", 0, 8) end
        else need(tile.details == nil, "only KPI has details") end
        if tile.type == "stats" then
            for key in pairs(options) do need(key == "items" or key == "columns", "unknown stats option") end
            need(options.columns == nil or (type(options.columns) == "number" and options.columns % 1 == 0
                and options.columns >= 1 and options.columns <= 12), "invalid stats columns")
            readings(options.items, "stats", 1, 12)
        end
        if tile.type == "chart" and options.kind ~= nil then
            local kinds = { bar = true, line = true, pie = true, doughnut = true, polarArea = true, radar = true }
            need(kinds[options.kind], "invalid chart kind")
        end
        if tile.type == "chart.echarts" then
            local kinds = { line = true, area = true, bar = true, stacked_bar = true,
                doughnut = true, stacked_area = true, ring = true }
            need(options.kind == nil or kinds[options.kind], "invalid ECharts kind")
            need(options.glow == nil or type(options.glow) == "boolean", "invalid ECharts glow")
            need(options.missing == nil or options.missing == "gap" or options.missing == "zero"
                or options.missing == "observed", "invalid missing policy")
            need(options.grain == nil or options.grain == "day" or options.grain == "week"
                or options.grain == "month", "invalid date grain")
            if options.annotations ~= nil then
                need(array(options.annotations) and #options.annotations <= 32, "invalid annotations")
                for _, marker in ipairs(options.annotations) do
                    object(marker, "annotation")
                    need(type(marker.x) == "string" or type(marker.x) == "number", "invalid annotation x")
                    need(type(marker.label) == "string" and #marker.label >= 1 and #marker.label <= 80,
                        "invalid annotation label")
                    for key in pairs(marker) do need(key == "x" or key == "label", "unknown annotation property") end
                end
            end
            for _, key in ipairs({ "caption", "value_label", "total_label" }) do
                need(options[key] == nil or type(options[key]) == "string", "invalid ECharts " .. key)
            end
            if options.kind == "ring" then
                need(fields.value ~= nil and fields.total ~= nil, "ring needs value and total", "format_mismatch")
            else
                need(fields.x ~= nil and fields.y ~= nil, "Cartesian chart needs x and y", "format_mismatch")
            end
        end
        for state, value in pairs(object(tile.state_display or {}, "state_display")) do
            need(state == "refreshing" or state == "computing" or state == "error", "unknown display state")
            need(value == "keep" or value == "replace", "invalid state display")
        end
        for key, value in pairs(object(tile.live or {}, "live")) do
            need(key == "stream" and type(value) == "boolean", "invalid live option")
        end
        for _, param in ipairs(object(tile.params or {}, "tile params")) do need(params[param], "undeclared read parameter") end
        need(array(tile.params or {}), "tile params must be a list")
        need(next(object(tile.actions or {}, "tile actions")) == nil, "built-in tile has no actions")
        for event, handler in pairs(object(tile.on or {}, "tile events")) do
            need(((tile.type == "chart" or tile.type == "chart.echarts") and event == "select")
                or (tile.type == "control.select" and event == "change"), "unknown tile event")
            object(handler, "event handler")
            for param in pairs(object(handler.set, "event set")) do need(params[param], "event sets undeclared parameter") end
        end
    end
    local layout = object(body.layout, "layout")
    local breakpoints = object(layout.breakpoints or {}, "breakpoints")
    need(count(breakpoints) <= 8, "too many breakpoints")
    for id, px in pairs(breakpoints) do
        need(name(id) and id ~= "default" and type(px) == "number" and px > 0, "invalid breakpoint")
    end
    local layouts = object(layout.layouts, "layouts")
    need(type(layouts.default) == "table", "default layout required")
    for id in pairs(breakpoints) do need(layouts[id] ~= nil, "breakpoint has no layout") end
    for id, tree in pairs(layouts) do
        need(id == "default" or breakpoints[id] ~= nil, "layout is not a breakpoint")
        local seen, nodes = {}, 0
        local function walk(node, depth)
            object(node, "layout node"); nodes = nodes + 1
            need(depth <= 8 and nodes <= 200, "layout is too large or too deep")
            if node.panel ~= nil then
                need(type(node.panel) == "string" and tiles[node.panel] ~= nil, "unknown layout panel")
                need(not controls[node.panel], "header control must not appear in layout")
                need(not seen[node.panel], "duplicate layout panel"); seen[node.panel] = true
                need(node.size == nil or size(node.size), "invalid panel size")
                for _, key in ipairs({ "minSize", "maxSize" }) do need(node[key] == nil or size(node[key], true), "invalid pixel size") end
                for _, key in ipairs({ "fixed", "borderBefore" }) do need(node[key] == nil or type(node[key]) == "boolean", "invalid panel flag") end
                need(node.dividerBefore == nil or node.dividerBefore == "default" or node.dividerBefore == "none" or node.dividerBefore == "line", "invalid divider")
            else
                need(node.direction == "horizontal" or node.direction == "vertical", "invalid layout direction")
                need(depth == 1 or node.size == nil or size(node.size), "invalid nested size")
                need(array(node.children), "layout children must be a list")
                for _, child in ipairs(node.children) do walk(child, depth + 1) end
            end
        end
        walk(tree, 1)
        for tile in pairs(tiles) do need(seen[tile] or controls[tile], "layout does not place tile " .. tile) end
    end
end

function M.get()
    return { revision = 7 }
end
function M.publish(raw)
    if type(raw) ~= "string" or raw == "" or #raw > 262144 then
        return nil, { status = 400, code = "invalid_spec", message = "Invalid request body size" }
    end
    local body, err = json.decode(raw)
    if err then
        -- Wippy 0.3.68a rejects duplicate member names during decoding. The
        -- engine's request_hash classifies them as bad_request, not invalid_spec.
        local duplicate = tostring(err):find("duplicate object member name", 1, true)
        return nil, { status = 400, code = duplicate and "bad_request" or "invalid_spec", message = tostring(err) }
    end
    local ok, failure = pcall(validate, body)
    if not ok then
        if type(failure) ~= "table" then error(failure) end
        failure.status = 400
        return nil, failure
    end
    -- The store fixture has revision 7; model the engine's apply-time refusal.
    if body.base_revision == nil then
        return nil, { status = 400, code = "base_revision_required", message = "base_revision is required" }
    elseif body.base_revision ~= 7 then
        return nil, { status = 409, code = "revision_conflict", message = "Revision differs", current_revision = 7 }
    end
    return { id = body.id, revision = 8, base_revision = body.base_revision, body = body }
end
return M
