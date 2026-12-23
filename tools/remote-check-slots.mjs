/*
 * At most MAX_SLOTS checks at once on the gaming PC, held by marker files like wait-for-quiet's
 * (its own folder, `~/gameslate-runner/slots`), live only while the runner that wrote one is. A
 * runner claims, looks again, and withdraws if it isn't among the first MAX_SLOTS claims, so two
 * runners that saw a free slot together don't both take it.
 */

/* 16 cores and 30 GB: a core check took about 5 GB at its peak there (2026-12-23) */
export const MAX_SLOTS = 3;
/* while an agent's headless game runs (an emulator, a few GB), for memory: decided by the lead,
 * 2026-12-23 (#290). A check already running is never stopped for it. */
export const HEADLESS_SLOTS = 2;

/** How many checks may run now: fewer while an agent's headless game runs. */
export const slotLimit = headlessRunning => (headlessRunning ? HEADLESS_SLOTS : MAX_SLOTS);
export const SLOT_POLL_MS = 10_000;
const SAY_EVERY_POLLS = 6;

const claimedBefore = (a, b) =>
    a.startedAt < b.startedAt || (a.startedAt === b.startedAt && a.pid < b.pid);

/** The live markers, dead ones removed on the way (a runner killed with SIGKILL leaves one). */
export function liveSlots({ markers, isLive }) {
    const live = [];
    for (const m of markers.list()) {
        if (isLive(m)) live.push(m);
        else markers.remove(m.pid);
    }
    return live;
}

/**
 * Waits for a free slot and claims it for `self` (a wait-for-quiet marker). `deps`: `markers`,
 * `isLive`, `wallClock()` (stamps the claim, which other runners compare), `sleep(ms)`,
 * `log(line)`, and `stopped()`, true once the run is abandoned: then it gives up, false.
 * `limit()` is how many may run, asked again each poll.
 */
export async function claimSlot(self, deps, limit = () => MAX_SLOTS) {
    let polls = 0;
    for (;;) {
        if (deps.stopped()) return false;
        const max = limit();
        const others = liveSlots(deps).filter(m => m.pid !== self.pid);
        if (others.length < max) {
            const claim = { ...self, startedAt: deps.wallClock() };
            deps.markers.write(claim);
            const ahead = liveSlots(deps).filter(
                m => m.pid !== self.pid && claimedBefore(m, claim),
            );
            /* asked again: a headless game may have started since (#290) */
            if (ahead.length < Math.min(max, limit())) return true;
            deps.markers.remove(self.pid);
        }
        /* said again each minute: a write to a closed channel tells the runner its laptop went away */
        if (polls % SAY_EVERY_POLLS === 0)
            deps.log(`remote check: waiting for a slot (${max} checks running on the PC)`);
        polls++;
        await deps.sleep(SLOT_POLL_MS);
    }
}
