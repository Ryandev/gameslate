import { describe, expect, it } from 'vitest';
import {
    ANSWER_FIRST_MS,
    LOOK_WAIT_MS,
    MabelStop,
    RESTART_AFTER_MS,
    RESTART_STATUS,
    STOP_LIMIT_MS,
    restartControl,
    UPDATE_RETRY_MS,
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
        looks: { held: () => on.look, stopLooking: () => void did.push('no more looks') },
        close: () => Promise.resolve(void did.push('close')),
        end: status => Promise.resolve(void did.push(`end ${status()}`)),
        log: line => did.push(line),
        now: () => at,
        sleep: ms => new Promise(done => waits.push({ until: at + ms, done })),
        ...over,
    });
    return { stop, did, on, advance };
}

const AGREED = ['no more looks', '[stop] Mabel restarts'];
const RESTARTED = [...AGREED, 'close', `end ${RESTART_STATUS}`];

describe('STEAMENTRY-29: a restart', () => {
    it('STEAMENTRY-29: says yes first, then closes, then ends with the status it is started again on', async () => {
        const r = rig();
        await r.advance(RESTART_AFTER_MS);
        expect(await r.stop.restart()).toBeNull();
        await r.advance(ANSWER_FIRST_MS - 1);
        expect(r.did).toEqual(AGREED);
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
        expect(failing.did).toEqual([...AGREED, '[stop] EBUSY', `end ${RESTART_STATUS}`]);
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
        await r.stop.restartForUpdate(() => 'go');
        await r.advance(STOP_LIMIT_MS);
        expect(r.did).toEqual(RESTARTED);
    });

    it('STEAMENTRY-30: a Quit wins over a restart under way, in every moment of it', async () => {
        const answered = rig();
        await answered.advance(RESTART_AFTER_MS);
        await answered.stop.restart();
        answered.stop.quit();
        await answered.advance(STOP_LIMIT_MS);
        expect(answered.did).toEqual([...AGREED, 'close', 'end 0']);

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
        const unit = rig({ evenKilled: true, looks: { held: () => true, stopLooking: () => {} } });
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

    it('STEAMENTRY-31: no look at the disk starts once a restart is agreed, and one refused stops none', async () => {
        const r = rig();
        expect(await r.stop.restart()).toBe('too-soon');
        expect(r.did).toEqual([]);
        await r.advance(RESTART_AFTER_MS);
        expect(await r.stop.restart()).toBeNull();
        expect(r.did[0]).toBe('no more looks');
    });
});

describe('STEAMENTRY-31: an update’s restart', () => {
    const WAITS = '[stop] an update waits for a moment to restart Mabel';

    it('STEAMENTRY-31: waits for what refuses it, says so once, and then goes', async () => {
        const r = rig({ offered: false });
        r.on.trial = true;
        /* the updater doesn't wait for it either */
        void r.stop.restartForUpdate(() => 'go');
        await r.advance(RESTART_AFTER_MS * 2);
        expect(r.did).toEqual([WAITS]);
        r.on.trial = false;
        await r.advance(STOP_LIMIT_MS);
        expect(r.did).toEqual([WAITS, ...RESTARTED]);
    });

    it('STEAMENTRY-31: goes on waiting when the player’s own restart is asked and refused', async () => {
        const r = rig();
        await r.advance(RESTART_AFTER_MS);
        r.on.look = true;
        const pressed = r.stop.restart();
        void r.stop.restartForUpdate(() => 'go');
        await r.advance(LOOK_WAIT_MS);
        expect(await pressed).toBe('disk-look');
        r.on.look = false;
        await r.advance(STOP_LIMIT_MS * 2);
        expect(r.did.filter(d => d !== WAITS)).toEqual(RESTARTED);
    });

    it('STEAMENTRY-31: while it waits, a press is told what holds Mabel, never that it is stopping', async () => {
        const r = rig();
        await r.advance(RESTART_AFTER_MS);
        r.on.look = true;
        void r.stop.restartForUpdate(() => 'go');
        await r.advance(LOOK_WAIT_MS / 2);
        const held = r.stop.restart();
        await r.advance(LOOK_WAIT_MS);
        expect(await held).toBe('disk-look');
    });

    it('STEAMENTRY-31: is asked again at each try: it waits for a game, and ends when no longer wanted', async () => {
        const r = rig();
        await r.advance(RESTART_AFTER_MS);
        let wish: 'go' | 'wait' | 'drop' = 'wait';
        const done = r.stop.restartForUpdate(() => wish);
        await r.advance(RESTART_AFTER_MS);
        expect(r.did).toEqual([WAITS]);
        wish = 'drop';
        await r.advance(STOP_LIMIT_MS);
        await done;
        wish = 'go';
        await r.advance(STOP_LIMIT_MS);
        expect(r.did).toEqual([WAITS]);
        /* and the next one starts a wait of its own */
        void r.stop.restartForUpdate(() => 'go');
        await r.advance(STOP_LIMIT_MS);
        expect(r.did).toEqual([WAITS, ...RESTARTED]);
    });

    it.each(['drop', 'wait'] as const)(
        'STEAMENTRY-31: told "%s" while it waits for a drive, it restarts nothing once the drive answers',
        async said => {
            const r = rig();
            await r.advance(RESTART_AFTER_MS);
            let wish: 'go' | 'wait' | 'drop' = 'go';
            r.on.look = true;
            void r.stop.restartForUpdate(() => wish);
            await r.advance(LOOK_WAIT_MS / 2);
            wish = said;
            r.on.look = false;
            await r.advance(STOP_LIMIT_MS);
            expect(r.did).toEqual(said === 'wait' ? [WAITS] : []);
        },
    );

    it('STEAMENTRY-31: a Quit while it waits for a drive ends Mabel for good', async () => {
        const r = rig();
        await r.advance(RESTART_AFTER_MS);
        r.on.look = true;
        void r.stop.restartForUpdate(() => 'go');
        await r.advance(LOOK_WAIT_MS / 2);
        r.stop.quit();
        r.on.look = false;
        await r.advance(STOP_LIMIT_MS);
        expect(r.did.filter(d => d !== WAITS)).toEqual(['close', 'end 0']);
    });

    it('STEAMENTRY-31: a second ask takes the first one’s place, with one wait and one line', async () => {
        const r = rig();
        await r.advance(RESTART_AFTER_MS);
        let asked = 0;
        void r.stop.restartForUpdate(() => {
            asked++;
            return 'wait';
        });
        await r.advance(RESTART_AFTER_MS);
        const before = asked;
        let second = 0;
        let wish: 'go' | 'wait' = 'wait';
        void r.stop.restartForUpdate(() => {
            second++;
            return wish;
        });
        await r.advance(UPDATE_RETRY_MS * 5);
        expect(asked).toBe(before);
        expect(second).toBe(5);
        expect(r.did).toEqual([WAITS]);
        wish = 'go';
        await r.advance(STOP_LIMIT_MS);
        expect(r.did).toEqual([WAITS, ...RESTARTED]);
    });

    it('STEAMENTRY-31: a Quit ends the wait', async () => {
        const r = rig();
        const done = r.stop.restartForUpdate(() => 'go');
        await r.advance(1);
        r.stop.quit();
        await r.advance(RESTART_AFTER_MS * 2);
        await done;
        expect(r.did).toEqual([WAITS, 'close', 'end 0']);
    });
});
