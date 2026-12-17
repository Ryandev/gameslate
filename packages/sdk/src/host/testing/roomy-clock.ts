/**
 * A clock at a tenth of real speed, for a test about something other than the sandbox's time
 * budgets: they get ten times their room on a loaded machine (the 3 s load budget, 30 s). Not a
 * budget: each budget is held by its own test, on a clock that test moves (testing.md, "Time
 * under load").
 */
export const roomyClock = (): number => performance.now() / 10;
