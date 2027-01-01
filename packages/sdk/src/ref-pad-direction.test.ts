import { describe, expect, it } from 'vitest';
import { ReferenceEntrySchema, ReferenceSectionSchema } from './guide-schema.js';
import { padProblems, padUses } from './ref-pad.js';

const entry = (rows: object[]) => ReferenceEntrySchema.parse({ id: 'e', title: 'T', rows });
const row = (extra: object) => ({ label: 'Hop', detail: 'd', short: 'Hop', ...extra });
const problems = (pad: string, rows: object[]) =>
    padProblems([
        ReferenceSectionSchema.parse({ id: 's', title: 'S', pad, entries: [entry(rows)] }),
    ]);
const shown = () => 'shown' as const;
const held = (withDirection: string) => row({ buttons: ['Cross'], with: ['dpad'], withDirection });
const NEEDS_DPAD = 'reference s/e row 1: `withDirection` needs the D-pad in `buttons` or `with`';
const byItself = (withDirection: string) => row({ buttons: ['dpad'], withDirection });

describe('PADREF-53: withDirection names the way a held D-pad is held', () => {
    it('takes the directions, any case', () => {
        const words = ['up', 'Down', 'left', 'right', 'forward', 'back', 'up-forward', 'DOWN-BACK'];
        for (const w of words) expect(() => entry([held(w)])).not.toThrow();
    });

    it('refuses other words, and a as a step', () => {
        for (const w of ['a', 'sideways', '']) expect(() => entry([held(w)])).toThrow();
    });

    it('a held D-pad with no direction stays valid', () => {
        expect(problems('ps', [row({ buttons: ['Cross'], with: ['dpad'] })])).toEqual([]);
    });
});

describe('PADREF-54: the pack check keeps withDirection to a held D-pad', () => {
    it('allows it on a held D-pad', () => {
        expect(problems('ps', [held('down')])).toEqual([]);
    });

    it('refuses it on another held button, and on a row with no with', () => {
        const other = row({ buttons: ['Cross'], with: ['Square'], withDirection: 'down' });
        expect(problems('ps', [other])).toEqual([NEEDS_DPAD]);
        const none = row({ buttons: ['Cross'], withDirection: 'down' });
        expect(problems('ps', [none])).toEqual([NEEDS_DPAD]);
    });
});

describe('PADREF-66: withDirection goes on a row that presses the D-pad by itself', () => {
    it('allows it with the D-pad in buttons, as Duck (down) and Save and Warp (up) press it', () => {
        expect(problems('ps', [byItself('down')])).toEqual([]);
        expect(problems('ps', [row({ buttons: ['dpad', 'Square'], withDirection: 'up' })])).toEqual(
            [],
        );
    });

    it('still takes it in with, and still refuses a word that is no direction', () => {
        expect(problems('ps', [held('down')])).toEqual([]);
        expect(() => entry([byItself('a')])).toThrow();
    });
});

describe('PADREF-67: a D-pad row carries its direction; neither field holding it is refused', () => {
    it('carries the lowercased direction beside the D-pad press', () => {
        const { uses } = padUses('ps', [entry([byItself('Down')])], shown);
        expect(uses[0]?.withDirection).toBe('down');
        expect(uses[0]?.buttons).toEqual(['dpad']);
    });

    it('refuses a direction when neither buttons nor with holds the D-pad', () => {
        const other = row({ buttons: ['Cross'], withDirection: 'down' });
        expect(problems('ps', [other])).toEqual([NEEDS_DPAD]);
    });
});

describe('PADREF-55: a PadUse carries withDirection', () => {
    it('lowercases it, and leaves it out when the row has none', () => {
        const plain = row({ label: 'Plain', short: 'Plain', buttons: ['Cross'], with: ['dpad'] });
        const { uses } = padUses('ps', [entry([held('Down'), plain])], shown);
        expect(uses[0]?.withDirection).toBe('down');
        expect(uses[1]).not.toHaveProperty('withDirection');
    });
});
