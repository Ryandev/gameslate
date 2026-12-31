import { describe, expect, it } from 'vitest';
import { LOOK_LIMIT_MS as APP_LIMIT_MS } from '../packages/web/src/banners/hostSwitch.js';
import {
    LOOK_LIMIT_MS,
    judgeBar,
    judgeMet,
    judgeOffer,
    type BarMeasure,
    type OfferButton,
} from '../tools/ui-check-host-switch-layout.mjs';

/* SHELL-21, PAIRING-100, THEME-09: the judging of tools/ui-check-host-switch.mjs, on made-up
 * numbers (the browser is the demo's) */

const open: OfferButton = {
    words: 'Open pc.local',
    top: 100,
    bottom: 148,
    width: 300,
    height: 48,
    wordsInside: true,
    ground: 'rgb(200, 162, 74)',
    ink: 'rgb(22, 12, 10)',
};
const stay: OfferButton = {
    ...open,
    words: 'Stay here and pair',
    top: 158,
    bottom: 206,
    ground: 'rgba(0, 0, 0, 0)',
    ink: 'rgb(240, 240, 240)',
};
const good = {
    name: 'pc.local',
    afterHead: true,
    headBottom: 60,
    offerTop: 72,
    offerBottom: 220,
    offerLeft: 12,
    offerRight: 348,
    fieldTop: 240,
    viewportWidth: 360,
    ground: 'rgb(30, 30, 40)',
    ink: 'rgb(240, 240, 240)',
    surface: '#1e1e28',
    accent: '#c8a24a',
    buttons: [open, stay],
};

function failures(n: typeof good): string[] {
    const found: string[] = [];
    judgeOffer('x', n, (_l, ok, message) => {
        if (!ok) found.push(message);
    });
    return found;
}

it('holds the look open by the app’s own limit', () => {
    expect(LOOK_LIMIT_MS).toBe(APP_LIMIT_MS);
});

describe('judgeOffer', () => {
    it('finds nothing wrong with an offer at the top of the unpaired page', () => {
        expect(failures(good)).toEqual([]);
    });

    it.each<[string, Record<string, unknown>, string]>([
        ['it is under the code field', { offerTop: 250, offerBottom: 400 }, 'under the code field'],
        ['there is no code field', { fieldTop: null }, 'under the code field'],
        ['something is between it and the head', { afterHead: false }, "directly under the page's"],
        ['it starts inside the head', { offerTop: 30 }, "over the page's head"],
        ['it runs off the screen', { offerRight: 400 }, 'screen'],
        ['its colours are not the theme’s', { surface: '#ffffff' }, "not the theme's surface"],
        ['its text is hard to read', { ink: 'rgb(40, 40, 60)' }, 'its text is'],
        ['a button is missing', { buttons: [open] }, 'its buttons are Open'],
        ['it names another PC', { name: 'other.local' }, 'its buttons are Open'],
        [
            'staying comes first',
            { buttons: [{ ...open, top: 210, bottom: 258 }, stay] },
            'not above staying',
        ],
        [
            'opening is not the main button',
            { buttons: [{ ...open, ground: 'rgb(9, 9, 9)' }, stay] },
            'not the accent',
        ],
        [
            'staying looks like the main one',
            { buttons: [open, { ...stay, ground: open.ground }] },
            'staying looks like',
        ],
        [
            'a button’s word is hard to read',
            { buttons: [{ ...open, ink: 'rgb(180, 150, 70)' }, stay] },
            'Open is',
        ],
        ['a button is small', { buttons: [{ ...open, height: 30 }, stay] }, '×30px'],
        [
            'a long name runs out of its button',
            { buttons: [{ ...open, wordsInside: false }, stay] },
            'runs out',
        ],
    ])('says so when %s', (_why, change, word) => {
        expect(failures({ ...good, ...change }).join(' ')).toContain(word);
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
