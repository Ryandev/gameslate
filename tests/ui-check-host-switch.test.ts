import { describe, expect, it } from 'vitest';
import {
    judgeBar,
    judgeMet,
    judgeOffer,
    type BarMeasure,
    type OfferMeasure,
} from '../tools/ui-check-host-switch-layout.mjs';

/* SHELL-21, PAIRING-100, THEME-09: the judging of tools/ui-check-host-switch.mjs, on made-up
 * numbers (the browser is the demo's) */

const good: OfferMeasure = {
    inline: true,
    afterHead: true,
    headBottom: 60,
    offerTop: 72,
    offerBottom: 160,
    offerLeft: 12,
    offerRight: 348,
    fieldTop: 172,
    viewportWidth: 360,
    bars: 0,
    hasClose: true,
    closeOnScreen: true,
    closeReached: true,
    ground: 'rgb(30, 30, 40)',
    ink: 'rgb(240, 240, 240)',
    surface: '#1e1e28',
    buttons: [
        [60, 44],
        [44, 44],
    ],
};

function failures(n: OfferMeasure): string[] {
    const found: string[] = [];
    judgeOffer('x', n, (_l, ok, message) => {
        if (!ok) found.push(message);
    });
    return found;
}

describe('judgeOffer', () => {
    it('finds nothing wrong with an offer at the top of the unpaired page', () => {
        expect(failures(good)).toEqual([]);
    });

    it.each([
        ['it is not drawn in the page', { inline: false }, 'is-inline'],
        ['it is under the code field', { offerTop: 200, offerBottom: 260 }, 'under the code field'],
        [
            'it is over the head',
            { afterHead: false, offerTop: 10, offerBottom: 40 },
            "directly under the page's head",
        ],
        ['it starts inside the head', { offerTop: 30 }, "over the page's head"],
        [
            'there is no head',
            { afterHead: false, headBottom: null },
            "directly under the page's head",
        ],
        ['a bar is there', { bars: 1 }, 'has a bar'],
        ['it runs off the screen', { offerRight: 400 }, 'screen'],
        ['its × is off the screen', { closeOnScreen: false }, '× is off'],
        ['its × is covered', { closeReached: false }, 'reaches something else'],
        [
            'its buttons are small',
            {
                buttons: [
                    [60, 30],
                    [44, 44],
                ],
            },
            'buttons are',
        ],
        ['its colours are not the theme’s', { surface: '#ffffff' }, "not the theme's surface"],
        ['its text is hard to read', { ink: 'rgb(40, 40, 60)' }, ':1 on its ground'],
    ] as const)('says so when %s', (_why, change, word) => {
        const found = failures({ ...good, ...change } as OfferMeasure);
        expect(found.join(' ')).toContain(word);
    });
});

describe('judgeMet', () => {
    it('fails a check that never met the offer, and says so', () => {
        const said: Array<[boolean, string]> = [];
        const met = judgeMet('x', null, (_l, ok, message) => said.push([ok, message]));
        expect(met).toBe(false);
        expect(said).toEqual([[false, expect.stringContaining('never appeared')]]);
    });
    it('goes on when the offer was there', () => {
        expect(judgeMet('x', good, () => {})).toBe(true);
    });
});

describe('judgeBar (THEME-09)', () => {
    const judge = (n: BarMeasure) => {
        let ok = true;
        judgeBar('x', n, (_l, v) => (ok &&= v));
        return ok;
    };
    it('passes a bar that is the page’s background, in any notation', () => {
        expect(judge({ barColour: '#1e1e28', appBg: 'rgb(30, 30, 40)' })).toBe(true);
    });
    it('fails a bar of another colour, or none', () => {
        expect(judge({ barColour: '#ffffff', appBg: '#1e1e28' })).toBe(false);
        expect(judge({ barColour: 'none', appBg: '#1e1e28' })).toBe(false);
    });
});
