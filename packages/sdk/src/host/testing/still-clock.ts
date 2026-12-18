/**
 * A clock that never moves, for a test about something other than time whose guest ends by
 * itself (the interrupt never fires on it). On the real clock a heavy call (an 8 MB answer, a
 * state at its size limit, the file's first call) ran past twice the 250 ms budget in a loaded
 * check and was recorded or logged as over time too (2026-12-16 and 17). Each budget is held by
 * its own test, on a clock that test steps (testing.md, "Time under load"); roomy-clock.ts is
 * the choice when the guest might not end.
 */
export const stillClock = (): number => 0;
