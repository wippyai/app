local http = require("http")
local security = require("security")
local json = require("json")
local session_repo = require("session_repo")
local context_repo = require("context_repo")

local function handle(accept)
    local req, res = http.request(), http.response()
    local actor, id = security.actor(), req:param("id")
    local session = actor and session_repo.get(id, actor:id()) or nil
    if not session or session.user_id ~= actor:id() then
        res:set_status(404); res:write_json({ success = false }); return
    end
    local key = "a5-consent-" .. id
    local stored = context_repo.get(key)
    local state = stored and json.decode(stored.data)
    if accept then
        if not state or state.status ~= "pending" or state.call_id ~= req:query("call_id") then
            res:set_status(409); res:write_json({ success = false }); return
        end
        state.status = "confirmed"
        local written = context_repo.update(key, json.encode(state))
        if not written then res:set_status(500); res:write_json({ success = false }); return end
    end
    res:write_json({ success = true, pending = state and state.status == "pending" or false,
        call_id = state and state.call_id or nil })
end

return { status = function() return handle(false) end, accept = function() return handle(true) end }
