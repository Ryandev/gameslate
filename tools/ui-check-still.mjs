/*
 * Waits for something the page moves by smooth scrolling to stop: reads it again every `pollMs`
 * until two readings `stableMs` apart are the same, and returns the last. A long scroll takes longer
 * than any fixed wait, so a reading taken at a fixed time says where the page was on its way, not
 * where it arrived (SETTINGS-174). `now` and `sleep` are given by tests, which run no real clock.
 */

const sameBox = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export async function untilStill(read, o = {}) {
    const pollMs = o.pollMs ?? 100;
    const stableMs = o.stableMs ?? 300;
    const maxMs = o.maxMs ?? 5000;
    const sleep = o.sleep ?? (ms => new Promise(done => setTimeout(done, ms)));
    let last = await read();
    let still = 0;
    for (let waited = 0; waited < maxMs && still < stableMs; waited += pollMs) {
        await sleep(pollMs);
        const next = await read();
        still = sameBox(next, last) ? still + pollMs : 0;
        last = next;
    }
    return last;
}
