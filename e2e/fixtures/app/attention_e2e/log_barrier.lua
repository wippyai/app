-- Installed only by prepare-e2e. Never copy this endpoint into src/app.
local http = require("http")
local security = require("security")
local session_repo = require("session_repo")
local logger = require("logger")
local uuid = require("uuid")

local function handler()
    local req, res = http.request(), http.response()
    local actor, id = security.actor(), req:param("id")
    local session = actor and session_repo.get(id, actor:id()) or nil
    if not session or session.user_id ~= actor:id() then
        res:set_status(404)
        res:write_json({ success = false })
        return
    end
    local marker = "attention-e2e-log-barrier:" .. uuid.v7()
    logger:info(marker)
    res:write_json({ success = true, marker = marker })
end

return { handler = handler }
