-- demo.actor:build_pages stands in for the agent: it publishes the two page
-- specs of specs.lua through wippy.dashboards:publish, as the caller. Running
-- it again updates the same rows and entries (one per page): a page that exists is published again with
-- base_revision, the revision that the build reads from the store first (RC2-01).
-- POST /api/v1/demo/build runs it for a caller allowed dashboards.publish.
-- ?page=ultraviolet publishes only the curated synthetic sales page.
local http = require("http")
local json = require("json")
local publish_lib = require("publish")
local page_store = require("page_store")
local specs = require("specs")

-- Returns the list of publication results, or nil plus { status, code, message }.
local function publish_all(selection)
    local pages
    if selection == "ultraviolet" then
        pages = { specs.ultraviolet() }
        for _, binding in pairs(pages[1].data) do
            if binding.kind ~= "function" or binding.ref:sub(1, 17) ~= "demo.ultraviolet:" then
                return nil, { status = 500, code = "internal", message = "Demo page has a non-synthetic binding" }
            end
        end
    elseif selection == nil or selection == "" then
        pages = specs.all()
    else
        return nil, { status = 400, code = "bad_request", message = "Unknown demo page selection" }
    end
    local results = {}
    for _, spec in ipairs(pages) do
        -- A page that exists names the revision that was read; a new page names none.
        local stored = page_store.get(spec.id)
        local body = {}
        for k, v in pairs(spec) do
            body[k] = v
        end
        body.base_revision = stored and stored.revision or nil
        local raw, jerr = json.encode(body)
        if jerr or type(raw) ~= "string" then
            return nil, { status = 500, code = "internal", message = "Cannot encode page " .. tostring(spec.id) }
        end
        local result, err = publish_lib.publish(raw)
        if not result then
            err.message = "page " .. tostring(spec.id) .. ": " .. tostring(err.message)
            return nil, err
        end
        results[#results + 1] = result
    end
    return results
end

-- Function form, for callers other than HTTP.
local function build_pages(input)
    local results, err = publish_all(input and input.page)
    if not results then
        return nil, err.code .. ": " .. err.message
    end
    return { pages = results }
end

local function handler()
    local res = http.response()
    res:set_content_type(http.CONTENT.JSON)

    local req = http.request()
    local results, err = publish_all(req:query("page"))
    if not results then
        res:set_status(err.status)
        res:write_json({ error = { code = err.code, message = err.message } })
        return
    end

    res:set_status(http.STATUS.OK)
    res:write_json({ pages = results })
end

return { build_pages = build_pages, handler = handler }
