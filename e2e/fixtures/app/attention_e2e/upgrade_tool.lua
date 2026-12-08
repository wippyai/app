local context_repo = require("context_repo")
local time = require("time")

local function run(args)
    local token = type(args) == "table" and args.token or nil
    if type(token) ~= "string" or not string.match(token, "^[%w%-]+$") or #token > 128 then
        return nil, "fixture token required"
    end
    local key = "a5-upgrade-" .. token
    local existing = context_repo.get(key)
    local count = existing and tonumber(existing.data) or 0
    local written, err
    if existing then written, err = context_repo.update(key, tostring(count + 1))
    else written, err = context_repo.create(key, "a5-upgrade-execution", "1") end
    if not written then return nil, err end
    -- The coordinator stops the seed runtime while this execution is in flight.
    time.sleep("10m")
    return { ran = true, count = count + 1 }
end

return { run = run }
