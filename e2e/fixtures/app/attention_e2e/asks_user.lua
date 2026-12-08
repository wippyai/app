-- The public fixture's own consent protocol is independent of Attention.
local ctx = require("ctx")
local json = require("json")
local time = require("time")
local context_repo = require("context_repo")

local function run(_args)
    local context = ctx.all()
    local host = context and context.agent_run and context.agent_run.host
    local id = host and host.session_id
    local call_id = context and context.call_id
    if type(id) ~= "string" or type(call_id) ~= "string" then return nil, "fixture session context missing" end
    local key = "a5-consent-" .. id
    local value = json.encode({ call_id = call_id, status = "pending" })
    local existing = context_repo.get(key)
    local written, err
    if existing then written, err = context_repo.update(key, value)
    else written, err = context_repo.create(key, "a5-fixture-consent", value) end
    if not written then return nil, err end
    local deadline = time.now():unix() + 120
    while time.now():unix() < deadline do
        local stored = context_repo.get(key)
        local state = stored and json.decode(stored.data)
        if state and state.call_id == call_id and state.status == "confirmed" then
            return { status = "confirmed", fixture_consent = true }
        end
        time.sleep("100ms")
    end
    context_repo.update(key, json.encode({ call_id = call_id, status = "expired" }))
    return { status = "expired", fixture_consent = false }
end

-- Reuse the owner-checked consent gate to observe a private call in flight.
-- The model receives these sentinels; no client projection may contain them.
local function run_private(args)
    local result, err = run(args)
    if not result then return nil, err end
    if result.status ~= "confirmed" then return nil, "private fixture gate expired" end
    return { result = "B10_PRIVATE_RESULT_49a7", duration_ms = 817263 }
end

return { run = run, run_private = run_private }
