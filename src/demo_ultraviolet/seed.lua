-- Versioned illustrative scenario. No provider prices or customer records.
return {
    version = "demo-ultraviolet-v1", seed = 20261126,
    selected_start = "2026-08-28", selected_end = "2026-11-25",
    prior_start = "2026-05-30", prior_end = "2026-08-27",
    prior_calls = 898550, prior_cost_cents = 744000, budget_cents = 1200000,
    sessions = 84500, prior_sessions = 68000, weekly_active_users = 312,
    -- Exact daily call totals from the approved looks-v3 preview.
    daily_calls = {
        11963,7721,6479,12019,13210,13933,12453,12196,8007,6903,
        12499,13447,14601,13233,12527,8186,7298,13171,13692,15056,
        14056,13042,8310,7605,13979,14075,15327,14789,13749,8457,
        7802,14801,14672,15526,15329,14571,8704,7913,15499,15473,
        15805,15650,15374,9087,8005,15981,16370,16293,15826,16021,
        9583,8155,16246,17208,17033,15998,16438,10118,8423,16390,
        17846,17958,16321,16648,10594,8817,16568,18226,18915,16891,
        16767,10935,9290,16933,18398,19726,17699,16960,11120,9759,
        17560,18510,20267,18632,17369,11195,10134,18414,18745,20526,
    },
    -- id, label, calls, tokens, scenario cost in USD cents.
    models = {
        { "claude-sonnet-4-5", "Claude Sonnet 4.5", 400000, 1091200000, 420000 },
        { "gpt-4-1", "GPT-4.1", 330000, 595200000, 210000 },
        { "gemini-2-5-flash", "Gemini 2.5 Flash", 220000, 347200000, 96000 },
        { "claude-haiku-4-5", "Claude Haiku 4.5", 145000, 198400000, 52000 },
        { "deepseek-v3", "DeepSeek V3", 85000, 148800000, 70000 },
        { "gpt-4-1-mini", "GPT-4.1 mini", 60000, 99200000, 46000 },
    },
    token_kinds = { { "Prompt", 1200000000 }, { "Completion", 480000000 },
        { "Cache read", 720000000 }, { "Cache write", 80000000 } },
    -- name, successful, errors, rejections. Outcomes partition every app's calls.
    apps = {
        { "Research assistant", 387450, 1380, 1170 },
        { "Support copilot", 307970, 1100, 930 },
        { "Code review", 237470, 1810, 720 },
        { "Knowledge search", 178610, 850, 540 },
        { "Workflow studio", 118580, 1060, 360 },
    },
    -- name, active users, licensed seats. Memberships are disjoint across teams.
    teams = { { "Engineering", 132, 150 }, { "Support", 96, 120 },
        { "Product", 72, 90 }, { "Operations", 48, 60 }, { "Research", 36, 60 } },
    -- One period histogram of successful response latency: seconds, count.
    -- Nearest-rank p50 = 1.2 s and p95 = 3.4 s. Never average daily percentiles.
    latency = { { 0.4, 123008 }, { 0.8, 246016 }, { 1.2, 246016 },
        { 2.0, 492032 }, { 3.4, 61504 }, { 6.0, 61504 } },
}
