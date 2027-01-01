import { describe, expect, it } from 'vitest';
import {
    ANSWER_FIRST_MS,
    LOOK_WAIT_MS,
    MabelStop,
    RESTART_AFTER_MS,
    RESTART_STATUS,
    STOP_LIMIT_MS,
    restartControl,
    type StopDeps,
} from './stop.js';

/* The one stop the tray, the updater, the signals and Settings share (STEAMENTRY-29, 30). */

/** A stop on a clock the test steps, with what it did in order. */
function rig(over: Partial<StopDeps> = {}) {
    let at = 0;
    const waits: { until: number; done: () => void }[] = [];
    const did: string[] = [];
    const on = { uninstall: false, trial: false, look: false };
    const settle = () => new Promise<void>(resolve => setImmediate(resolve));
    const advance = async (ms: number) => {
        const end = at + ms;
        for (;;) {
            await settle();
            const next = waits.filter(w => w.until <= end).sort((a, b) => a.until - b.until)[0];
            if (!next) break;
            waits.splice(waits.indexOf(next), 1);
            at = Math.max(at, next.until);
            next.done();
        }
        at = end;
        await settle();
    };
    const stop = new MabelStop({
        offered: true,
        evenKilled: false,
        uninstall: {
            holding: () => on.uninstall,
            stoppingWith: code => (on.uninstall ? 0 : code),
        },
        onTrial: () => on.trial,
        looks: { held: () => on.look },
        close: () => Promise.resolve(void did.push('close')),
        end: status => Promise.resolve(void did.push(`end ${status()}`)),
        log: line => did.push(line),
        now: () => at,
        sleep: ms => new Promise(done => waits.push({ until: at + ms, done })),
        ...over,
    });
    return { stop, did, on, advance };
}

const RESTARTED = ['[stop] Mabel restarts', 'close', `end ${RESTART_STATUS}`];

describe('STEAMENTRY-29: a restart', () => {
    it('STEAMENTRY-29: says yes first, then closes, then ends with the status it is started again on', async () => {
        const r = rig();
        await r.advance(RESTART_AFTER_MS);
        expect(await r.stop.restart()).toBeNull();
        await r.advance(ANSWER_FIRST_MS - 1);
        expect(r.did).toEqual(['[stop] Mabel restarts']);
        await r.advance(1);
        expect(r.did).toEqual(RESTARTED);
    });

    it('STEAMENTRY-29: is refused where nothing starts Mabel again, and nothing is stopped', async () => {
        const r = rig({ offered: false });
        await r.advance(RESTART_AFTER_MS);
        expect(await r.stop.restart()).toBe('not-offered');
        await r.advance(STOP_LIMIT_MS);
        expect(r.did).toEqual([]);
    });

    it('STEAMENTRY-29: ends also when closing fails, and when it never comes to an end', async () => {
        const failing = rig({ close: () => Promise.reject(new Error('EBUSY')) });
        await failing.advance(RESTART_AFTER_MS);
        await failing.stop.restart();
        await failing.advance(ANSWER_FIRST_MS);
        expect(failing.did).toEqual([
            '[stop] Mabel restarts',
            '[stop] EBUSY',
            `end ${RESTART_STATUS}`,
        ]);
        const stuck = rig({ close: () => new Promise(() => {}) });
        stuck.stop.quit();
        await stuck.advance(STOP_LIMIT_MS - 1);
        expect(stuck.did).toEqual([]);
        await stuck.advance(1);
        expect(stuck.did).toEqual(['end 0']);
    });
});

describe('STEAMENTRY-29: what the page asks before Mabel is all up', () => {
    it('STEAMENTRY-29: the row is offered from the first answer, and a press that early is refused', async () => {
        let stop: MabelStop | null = null;
        const control = restartControl(true, () => stop);
        expect(control.offered).toBe(true);
        expect(await control.restart()).toBe('too-soon');
        const r = rig();
        stop = r.stop;
        await r.advance(RESTART_AFTER_MS);
        expect(await control.restart()).toBeNull();
        expect(await restartControl(false, () => null).restart()).toBe('not-offered');
    });
});

describe('STEAMENTRY-30: one stop at a time', () => {
    it('STEAMENTRY-30: a second restart is refused, the updater’s too, and Mabel stops once', async () => {
        const r = rig();
        await r.advance(RESTART_AFTER_MS);
        const [first, second] = await Promise.all([r.stop.restart(), r.stop.restart()]);
        expect([first, second]).toEqual([null, 'stopping']);
        await r.stop.restartForUpdate();
        await r.advance(STOP_LIMIT_MS);
        expect(r.did).toEqual(RESTARTED);
    });

    it('STEAMENTRY-30: a Quit wins over a restart under way, in every moment of it', async () => {
        const answered = rig();
        await answered.advance(RESTART_AFTER_MS);
        await answered.stop.restart();
        answered.stop.quit();
        await answered.advance(STOP_LIMIT_MS);
        expect(answered.did).toEqual(['[stop] Mabel restarts', 'close', 'end 0']);

        let closed: () => void = () => {};
        const closing = rig({ close: () => new Promise(resolve => (closed = resolve)) });
        await closing.advance(RESTART_AFTER_MS);
        await closing.stop.restart();
        await closing.advance(ANSWER_FIRST_MS);
        closing.stop.quit();
        closed();
        await closing.advance(0);
        expect(closing.did.at(-1)).toBe('end 0');

        const looking = rig();
        await looking.advance(RESTART_AFTER_MS);
        looking.on.look = true;
        const asked = looking.stop.restart();
        looking.stop.quit();
        await looking.advance(LOOK_WAIT_MS);
        expect(await asked).toBe('stopping');
        expect(looking.did).toEqual(['close', 'end 0']);
    });

    it('STEAMENTRY-30: a second Quit stops nothing twice, and a restart after a Quit is refused', async () => {
        const r = rig();
        await r.advance(RESTART_AFTER_MS);
        r.stop.quit();
        r.stop.quit();
        expect(await r.stop.restart()).toBe('stopping');
        await r.advance(STOP_LIMIT_MS);
        expect(r.did).toEqual(['close', 'end 0']);
    });

    it('STEAMENTRY-30: an uninstall begun after the yes keeps Mabel from starting again', async () => {
        const r = rig();
        await r.advance(RESTART_AFTER_MS);
        await r.stop.restart();
        r.on.uninstall = true;
        await r.advance(ANSWER_FIRST_MS);
        expect(r.did.at(-1)).toBe('end 0');
    });
});

describe('STEAMENTRY-31: when a restart is refused', () => {
    it('STEAMENTRY-31: in the first 30 seconds, to the last one', async () => {
        const r = rig();
        await r.advance(RESTART_AFTER_MS - 1);
        expect(await r.stop.restart()).toBe('too-soon');
        await r.advance(1);
        expect(await r.stop.restart()).toBeNull();
    });

    it('STEAMENTRY-31: during an uninstall, and in an update’s first start until it is confirmed', async () => {
        const r = rig();
        await r.advance(RESTART_AFTER_MS);
        r.on.uninstall = true;
        expect(await r.stop.restart()).toBe('uninstalling');
        r.on.uninstall = false;
        r.on.trial = true;
        expect(await r.stop.restart()).toBe('update-trial');
        r.on.trial = false;
        expect(await r.stop.restart()).toBeNull();
    });

    it('STEAMENTRY-31: on a disk look still held after a short wait, where a killed Mabel stays down', async () => {
        const r = rig();
        await r.advance(RESTART_AFTER_MS);
        r.on.look = true;
        const held = r.stop.restart();
        await r.advance(LOOK_WAIT_MS);
        expect(await held).toBe('disk-look');
        await r.advance(STOP_LIMIT_MS);
        expect(r.did).toEqual([]);
        /* an ordinary look is over in a moment, and so is no refusal */
        const ordinary = r.stop.restart();
        await r.advance(LOOK_WAIT_MS / 2);
        r.on.look = false;
        await r.advance(LOOK_WAIT_MS);
        expect(await ordinary).toBeNull();
        /* systemd starts a killed Mabel again */
        const unit = rig({ evenKilled: true, looks: { held: () => true } });
        await unit.advance(RESTART_AFTER_MS);
        expect(await unit.stop.restart()).toBeNull();
    });

    it('STEAMENTRY-31: what comes up during the wait for a look refuses it too', async () => {
        const r = rig();
        await r.advance(RESTART_AFTER_MS);
        r.on.look = true;
        const asked = r.stop.restart();
        r.on.uninstall = true;
        r.on.look = false;
        await r.advance(LOOK_WAIT_MS);
        expect(await asked).toBe('uninstalling');
    });

    it('STEAMENTRY-31: an update’s restart waits for what refuses it, and then goes', async () => {
        const r = rig({ offered: false });
        r.on.trial = true;
        /* the updater doesn't wait for it either */
        void r.stop.restartForUpdate();
        await r.advance(RESTART_AFTER_MS * 2);
        expect(r.did).toEqual([]);
        r.on.trial = false;
        await r.advance(STOP_LIMIT_MS);
        expect(r.did).toEqual(RESTARTED);
    });
});
