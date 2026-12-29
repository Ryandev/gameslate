import { describe, expect, it } from 'vitest';
import {
    judgeCard,
    judgeForm,
    judgePhrases,
    type Box,
    type CardMeasure,
    type FormMeasure,
} from '../tools/ui-check-unpaired-layout.mjs';

/* PAIRING-131, 134, 135: the judging of tools/ui-check-unpaired.mjs, on made-up numbers (the
 * browser is the demo's) */

const box = (left: number, top: number, width: number, height: number): Box => ({
    left,
    top,
    right: left + width,
    bottom: top + height,
});

const card: CardMeasure = {
    width: 400,
    height: 800,
    page: box(0, 0, 400, 800),
    card: box(20, 200, 360, 400),
    centred: [box(100, 300, 200, 48)],
    left: 20,
    right: 380,
    scrollsSideways: false,
    taller: false,
    topAtStart: 200,
    bottomAtEnd: 600,
};
const tall = { taller: true, card: box(20, 20, 360, 900), topAtStart: 20, bottomAtEnd: 780 };
/* 38 px boxes, 6 px apart, 14 px between the fours: 20 to 380 with the last a little wider */
const boxes = [20, 64, 108, 152, 208, 252, 296, 340].map(left => box(left, 300, 38, 48));
const form: FormMeasure = {
    hint: box(80, 264, 240, 22),
    boxes,
    shown: '',
    marked: [0],
    field: box(20, 300, 358, 48),
    fieldTextPx: 20,
    fieldOpacity: 1,
    go: box(20, 362, 358, 48),
    goInk: 'rgb(22, 12, 10)',
    goGround: 'rgb(200, 162, 74)',
    help: box(20, 452, 358, 148),
};

function said(judge: (say: (label: string, ok: boolean, message: string) => void) => void) {
    const found: string[] = [];
    judge((_label, ok, message) => {
        if (!ok) found.push(message);
    });
    return found.join(' ');
}
const cardFaults = (change: Partial<CardMeasure>) =>
    said(say => judgeCard('x', { ...card, ...change }, say));
const formFaults = (change: Partial<FormMeasure>) =>
    said(say => judgeForm('x', { ...form, ...change }, say));

describe('judgeCard (PAIRING-135)', () => {
    it('passes a page in the middle, and a taller one that scrolls from its top to its end', () => {
        expect(cardFaults({})).toBe('');
        expect(cardFaults(tall)).toBe('');
    });
    it.each<[string, Partial<CardMeasure>, string]>([
        ['it sits at the top', { card: box(20, 20, 360, 400) }, 'off the middle, down'],
        ['it sits at the left', { card: box(0, 200, 360, 400) }, 'off the middle, across'],
        ['its form sits at the left', { centred: [box(20, 0, 200, 48)] }, 'off the middle, across'],
        ['its words stick out', { right: 390 }, 'runs from'],
        ['it is wider than the screen', { card: box(-20, 200, 440, 400) }, 'off the 400px screen'],
        ['it scrolls sideways', { scrollsSideways: true }, 'runs from'],
        ['its page is not the screen', { page: box(0, 0, 400, 500) }, 'not the whole'],
        ['its top is cut off', { ...tall, topAtStart: -60 }, 'top is cut off'],
        ['its end is cut off', { ...tall, bottomAtEnd: 860 }, 'end is cut off'],
    ])('says so when %s', (_why, change, word) => {
        expect(cardFaults(change)).toContain(word);
    });
});

describe('judgeForm (PAIRING-131)', () => {
    it('passes eight boxes with Pair under them at their width', () => {
        expect(formFaults({})).toBe('');
    });
    const even = boxes.map((_, i) => box(20 + i * 45.7, 300, 38, 48));
    it.each<[string, Partial<FormMeasure>, string]>([
        ['a box is missing', { boxes: boxes.slice(0, 7) }, "aren't eight"],
        ['the boxes wrap', { boxes: [...boxes.slice(0, 7), box(20, 354, 38, 48)] }, "aren't eight"],
        ['the fours are not apart', { boxes: even }, 'no gap after the fourth'],
        ['the boxes are narrower than the help', { help: box(0, 452, 400, 148) }, 'boxes run from'],
        ['the boxes are low', { boxes: boxes.map(b => ({ ...b, bottom: 340 })) }, 'a box is under'],
        ['a tap on the last box misses', { field: box(20, 300, 172, 48) }, "doesn't cover"],
        ['Pair is beside them', { go: box(390, 300, 74, 48) }, 'not under the boxes'],
        ['Pair is narrower', { go: box(120, 362, 120, 48) }, 'not under the boxes'],
        ['Pair is low', { go: box(20, 362, 358, 34) }, 'Pair is under 44'],
        ['the dimmed Pair can not be read', { goGround: 'rgb(98, 80, 42)' }, 'Pair reads at'],
        ['iOS would not paste', { fieldOpacity: 0 }, "field's opacity"],
        ['iOS would zoom in', { fieldTextPx: 15 }, "field's text"],
        ['the hint is in the boxes', { hint: box(80, 310, 240, 22) }, 'the hint ends'],
        ['the help is close under Pair', { help: box(20, 424, 358, 148) }, 'the help is 14px'],
    ])('says so when %s', (_why, change, word) => {
        expect(formFaults(change)).toContain(word);
    });
});

describe('judgePhrases (PAIRING-134)', () => {
    const phrases = ['Settings→Share'];
    it('passes a phrase that is there and whole', () => {
        expect(said(say => judgePhrases('x', phrases, { held: phrases, broken: [] }, say))).toBe(
            '',
        );
    });
    it('says so when it breaks, and when it is not there to measure', () => {
        expect(
            said(say => judgePhrases('x', phrases, { held: phrases, broken: phrases }, say)),
        ).toContain('breaks over a line');
        expect(said(say => judgePhrases('x', phrases, { held: [], broken: [] }, say))).toContain(
            'the answer holds',
        );
    });
});
