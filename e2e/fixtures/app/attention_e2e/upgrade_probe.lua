local http = require("http")
local security = require("security")
local session_repo = require("session_repo")
local approval_repo = require("approval_repo")
local message_repo = require("message_repo")
local context_repo = require("context_repo")

local function handler()
    local req, res = http.request(), http.response()
    local actor, id = security.actor(), req:param("id")
    local session = actor and session_repo.get(id, actor:id()) or nil
    if not session or session.user_id ~= actor:id() then
        res:set_status(404); res:write_json({ success = false }); return
    end
    local batches, err = approval_repo.list_batches(nil, id, { "open", "closed", "released" })
    if not batches then res:set_status(500); res:write_json({ success = false }); return end
    local states = {}
    for _, batch in ipairs(batches) do
        local records = approval_repo.list_by_batch(nil, id, batch.batch_id)
        if not records then res:set_status(500); res:write_json({ success = false }); return end
        for _, record in ipairs(records) do
            local row = message_repo.get(record.tool_message_id)
            table.insert(states, {
                approval_id = record.approval_id, state = record.state,
                disposition = record.disposition, outcome = row and row.metadata and row.metadata.outcome,
            })
        end
    end
    local counter = context_repo.get("a5-upgrade-" .. id)
    res:write_json({ success = true, states = states, invocations = counter and tonumber(counter.data) or 0 })
end

return { handler = handler }
