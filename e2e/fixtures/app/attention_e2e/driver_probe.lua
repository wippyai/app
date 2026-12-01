local http = require("http")
local security = require("security")
local session_repo = require("session_repo")
local context_repo = require("context_repo")

local function handler()
    local req, res = http.request(), http.response()
    local actor, id = security.actor(), req:param("id")
    local session = actor and session_repo.get(id, actor:id()) or nil
    if not session or session.user_id ~= actor:id() then
        res:set_status(404); res:write_json({ success = false }); return
    end
    local token = req:query("token")
    if type(token) ~= "string" or #token ~= 36 or not string.match(token, "^[%x%-]+$") then
        res:set_status(400); res:write_json({ success = false }); return
    end
    local counter = context_repo.get("a5-rollback-model-" .. token)
    res:write_json({ success = true, invocations = counter and tonumber(counter.data) or 0 })
end

return { handler = handler }
