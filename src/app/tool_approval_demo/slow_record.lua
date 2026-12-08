-- Same slow fixture behavior, with its time import scoped to its own entry.
local time = require("time")
local function slow_record(params: any)
    local value = type(params) == "table" and params.record or nil
    local restart = type(value) == "string" and string.sub(value, 1, 8) == "restart-"
    time.sleep(restart and "10m" or "20s")
    return { ran = true, tool = "slow_record", record = value, wait_seconds = restart and 600 or 20 }
end
return { slow_record = slow_record }
