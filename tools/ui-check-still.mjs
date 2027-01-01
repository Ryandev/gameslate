/*
 * Waits for something the page moves by smooth scrolling to stop: reads it again every `pollMs`
 * until two readings `stableMs` apart are the same, and returns the last. A long scroll takes longer
 * than any fixed wait, so a reading taken at a fixed time says where the page was on its way, not
 * where it arrived (SETTINGS-174). `now` and `sleep` are given by tests, which run no real clock.
 */

/** Waits until `ready` says yes, asked every `pollMs`, and says whether it ever did: for what a press
 * brings, which a loaded machine brings late. The caller judges, or fails by name. */
export async function untilSo(ready, o = {}) {
    const pollMs = o.pollMs ?? 50;
    const maxMs = o.maxMs ?? 5000;
    const sleep = o.sleep ?? (ms => new Promise(done => setTimeout(done, ms)));
    for (let waited = 0; waited < maxMs; waited += pollMs) {
        if (await ready()) return true;
        await sleep(pollMs);
    }
    return Boolean(await ready());
}

/** Presses `target` and waits until what it opens, `opened`, is on the page; whether it came. */
export async function pressFor(page, target, opened) {
    await target.click();
    return untilSo(async () => (await page.locator(opened).count()) > 0);
}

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
