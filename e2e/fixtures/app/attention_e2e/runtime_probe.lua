-- Installed only by prepare-e2e. Never copy this endpoint into src/app.
local http = require("http")
local security = require("security")
local session_repo = require("session_repo")
local uuid = require("uuid")

local function handler()
    local req, res = http.request(), http.response()
    local actor = security.actor()
    local id = req:param("id")
    local session = actor and session_repo.get(id, actor:id()) or nil
    if not session or session.user_id ~= actor:id() then
        res:set_status(404)
        res:write_json({ success = false })
        return
    end
    local pid = process.registry.lookup("session." .. id)
    if not pid then
        res:set_status(409)
        res:write_json({ success = false, code = "session_not_open" })
        return
    end
    local request_id = uuid.v7()
    -- Q-b: trusted internal user input, with no browser runtime authority.
    local _, err = process.send(pid, "message", {
        request_id = request_id,
        data = { type = "user", text = "attention inventory" },
    })
    if err then
        res:set_status(500)
        res:write_json({ success = false })
        return
    end
    res:write_json({ success = true, request_id = request_id })
end

return { handler = handler }
