import { afterEach, describe, expect, it } from 'vitest';
import { howProblems, probeTouch, tapProblems } from '../tools/missions-how-problems.mjs';

/*
 * The numbers are the ones each browser check sees. missions-taps.mjs draws a walkthrough of eight
 * steps (tools/missions-taps-entry.mjs): k1 is done, k2 is Next, so six steps come after it; the
 * pictures check (ui-check-missions-pictures.mjs) draws three after its Next one. Each caller
 * passes its own count.
 */
const TAPS_LATER = 6;
const PICTURES_LATER = 3;
const closedAt = (later: number) => ({ directions: 0, showHow: 1, unseen: later + 1 });
const openedAt = (later: number) => ({ directions: 1, showHow: 0, unseen: later });
const as = (later: number) => ({ closed: closedAt(later), opened: openedAt(later) });

describe('howProblems', () => {
    it('SPOILERS-77, SPOILERS-79: a card closed then opened as the app draws it is fine, for each check', () => {
        expect(howProblems({ ...as(TAPS_LATER), laterSteps: TAPS_LATER })).toEqual([]);
        expect(howProblems({ ...as(PICTURES_LATER), laterSteps: PICTURES_LATER })).toEqual([]);
    });

    it('SPOILERS-56: the taps check drawing six "?" is not held to the pictures check\'s three', () => {
        const problems = howProblems({ ...as(TAPS_LATER), laterSteps: PICTURES_LATER });
        expect(problems.join()).toContain('wanted 3');
        const fewer = howProblems({ ...as(PICTURES_LATER), laterSteps: TAPS_LATER });
        expect(fewer.join()).toContain('wanted 6');
    });

    it('SPOILERS-77: directions drawn before Show how are reported', () => {
        const base = as(TAPS_LATER);
        const problems = howProblems({
            closed: { ...base.closed, directions: 1 },
            opened: base.opened,
            laterSteps: TAPS_LATER,
        });
        expect(problems.join()).toContain('before Show how is tapped');
    });

    it('SPOILERS-77: a card with no Show how button is reported', () => {
        const base = as(TAPS_LATER);
        expect(
            howProblems({
                closed: { ...base.closed, showHow: 0 },
                opened: base.opened,
                laterSteps: TAPS_LATER,
            }),
        ).toHaveLength(1);
    });

    it('SPOILERS-79: the Next step own picture not a "?" before the tap is reported', () => {
        const base = as(TAPS_LATER);
        const problems = howProblems({
            closed: { ...base.closed, unseen: TAPS_LATER },
            opened: base.opened,
            laterSteps: TAPS_LATER,
        });
        expect(problems.join()).toContain('one more');
    });

    it('SPOILERS-77, SPOILERS-78: a tap that opens nothing, or leaves the button, is reported', () => {
        const base = as(TAPS_LATER);
        const at = (opened: object) =>
            howProblems({
                closed: base.closed,
                opened: { ...base.opened, ...opened },
                laterSteps: 6,
            });
        expect(at({ directions: 0 })).toHaveLength(1);
        expect(at({ showHow: 1 })).toHaveLength(1);
    });
});

/* the Show how button as the app draws it: 32 px of button, a 44 px touch area from its ::after */
const DRAWN = { left: 100, top: 200, width: 96, height: 32 };
const TOUCH = 44;

function pageWith(touchPx: number) {
    const button = {
        getBoundingClientRect: () => DRAWN,
        contains: (n: unknown) => n === button,
    };
    const other = { contains: () => false };
    const [cx, cy] = [DRAWN.left + DRAWN.width / 2, DRAWN.top + DRAWN.height / 2];
    Object.assign(globalThis, {
        document: {
            elementFromPoint: (x: number, y: number) =>
                Math.abs(x - cx) <= touchPx / 2 && Math.abs(y - cy) <= touchPx / 2 ? button : other,
        },
    });
    return button;
}

describe('probeTouch, tapProblems', () => {
    afterEach(() => {
        Reflect.deleteProperty(globalThis, 'document');
    });

    it('THEME-05: a 32 px button with a 44 px touch area answers all four probes', () => {
        const probe = probeTouch(pageWith(TOUCH));
        expect(probe).toEqual({ drawn: 32, missed: 0 });
        expect(tapProblems(probe)).toEqual([]);
    });

    it('THEME-05: a button whose touch area is only what is drawn is reported, by what a finger reaches', () => {
        const probe = probeTouch(pageWith(32));
        expect(probe.missed).toBeGreaterThan(0);
        expect(tapProblems(probe).join()).toContain('touch area under 44px');
    });

    it('THEME-05: the drawn height alone no longer fails a button the touch area covers', () => {
        expect(tapProblems({ drawn: 32, missed: 0 })).toEqual([]);
    });
});
