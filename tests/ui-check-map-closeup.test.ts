import { describe, expect, it } from 'vitest';
import {
    BUDGET_BYTES,
    DROP_WITHIN_MS,
    SIZES,
    judgeCloseUp,
    judgeControl,
    mapCloseUpUnreached,
    roomOfPicture,
    type CloseUpRun,
} from '../tools/ui-check-map-closeup.mjs';
import {
    judgeAsks,
    judgeLostRequest,
    judgeNothingHeld,
} from '../tools/ui-check-map-closeup-judges.mjs';

const verdicts = (run: (expect: (ok: boolean, msg: string) => void) => void): string[] => {
    const out: string[] = [];
    run((ok, msg) => void (ok || out.push(msg)));
    return out;
};

describe('MAP-620: the asks, the holds after a drop and a lost request are judged', () => {
    const ask = (zoom: number, zooming = false) => ({ id: 'close-hall-mid-s', zoom, zooming });

    it('MAP-615: an ask is judged where it was made: under the layer from, or while zooming, fails', () => {
        expect(verdicts(e => judgeAsks('x', [ask(2), ask(3.2)], 2, e))).toEqual([]);
        expect(verdicts(e => judgeAsks('x', [ask(1.5)], 2, e))).toEqual([
            expect.stringContaining('MAP-615'),
        ]);
        expect(verdicts(e => judgeAsks('x', [ask(3.2, true)], 2, e))).toEqual([
            expect.stringContaining('MAP-612'),
        ]);
    });

    it('MAP-616: a made picture still holding its src after a zoom out or a floor change fails; none passes', () => {
        expect(verdicts(e => judgeNothingHeld('x', 'the zoom out', [], e))).toEqual([]);
        expect(
            verdicts(e => judgeNothingHeld('x', 'the zoom out', ['close-hall-mid-l'], e)),
        ).toEqual([expect.stringContaining('close-hall-mid-l')]);
        expect(
            verdicts(e => judgeNothingHeld('x', 'a change of floor', ['close-hall-se-s'], e)),
        ).toEqual([expect.stringContaining('a change of floor')]);
    });

    const lost = {
        aborted: 1,
        urls: ['/maps/close-hall-mid-s.webp', '/maps/close-hall-mid-s.webp?again=1'],
        picture: 'close-hall-mid-s',
        drawn: true,
        neither: [] as string[],
    };

    it('MAP-617: a lost request followed by a retry, the room drawn and no frame bare passes', () => {
        expect(verdicts(e => judgeLostRequest('x', lost, e))).toEqual([]);
    });

    it.each([
        ['a request that was never lost', { aborted: 0 }, 'MAP-620'],
        ['no retry under its own address', { urls: lost.urls.slice(0, 1) }, 'MAP-617'],
        ['the room never drawn', { drawn: false }, 'MAP-617'],
        ['a frame with neither drawing', { neither: ['hall_mid'] }, 'MAP-617'],
    ])('MAP-617: fails on %s', (_what, over, id) => {
        const out = verdicts(e => judgeLostRequest('x', { ...lost, ...over }, e));
        expect(out).toHaveLength(1);
        expect(out[0]).toContain(id);
    });
});

const good: CloseUpRun = {
    requests: ['close-hall-mid-s', 'close-hall-se-s'],
    drawnAtZoom: ['hall_mid'],
    drawnFar: ['hall_se'],
    neither: [],
    maxBytes: 300_000,
    ringed: ['hall_mid', 'hall_unbuilt'],
    ringBytesMax: BUDGET_BYTES + 1,
    droppedMs: 200,
    outline: { drawn: 0, requests: 0 },
};
const said = (run: Partial<CloseUpRun>) => {
    const out: string[] = [];
    judgeCloseUp('x', { ...good, ...run }, (ok, msg) => void (ok || out.push(msg)));
    return out;
};

describe('MAP-620: the close-picture check judges what the Map did', () => {
    it('MAP-620: a good run passes', () => {
        expect(said({})).toEqual([]);
        expect(SIZES.map(s => s[0])).toEqual(['iPad', 'phone']);
    });

    it('MAP-620: a run that met no close picture fails, and says nothing was measured', () => {
        expect(said({ drawnAtZoom: [] })).toEqual([
            expect.stringContaining('drew no close picture, so nothing was measured'),
        ]);
    });

    it.each([
        ['a request for the room held back', { requests: ['close-hall-held-s'] }, 'MAP-615'],
        ['a request for the room not listed', { requests: ['close-hall-unbuilt-l'] }, 'MAP-615'],
        ['the held-back room drawn', { drawnFar: ['hall_se', 'hall_held'] }, 'MAP-615'],
        ['no picture of the middle room', { drawnAtZoom: ['hall_nw'] }, 'MAP-614'],
        ['no picture at the far side', { drawnFar: [] }, 'MAP-608'],
        ['a frame with a room with neither drawing', { neither: ['hall_mid'] }, 'MAP-614'],
        ['pictures over the budget', { maxBytes: BUDGET_BYTES + 1 }, 'MAP-610'],
        ['an unlisted room never inside the ring', { ringed: ['hall_mid'] }, 'MAP-615'],
        ['a budget that never had to act', { ringBytesMax: BUDGET_BYTES }, 'MAP-610'],
        ['pictures never dropped', { droppedMs: null }, 'MAP-611'],
        ['pictures dropped late', { droppedMs: DROP_WITHIN_MS + 1 }, 'MAP-611'],
        ['Outline drawing one', { outline: { drawn: 1, requests: 0 } }, 'MAP-618'],
        ['Outline asking for one', { outline: { drawn: 0, requests: 1 } }, 'MAP-618'],
    ] as Array<[string, Partial<CloseUpRun>, string]>)('MAP-620: fails on %s', (_what, run, id) => {
        const out = said(run);
        expect(out).toHaveLength(1);
        expect(out[0]).toContain(id);
    });

    it('MAP-620: the control run fails when the held-back room is never asked for at the level that shows it', () => {
        const said = (requests: string[]) => {
            const out: string[] = [];
            judgeControl('x', requests, (ok, msg) => void (ok || out.push(msg)));
            return out;
        };
        expect(said(['close-hall-mid-s', 'close-hall-held-s'])).toEqual([]);
        expect(said(['close-hall-mid-s'])).toEqual([expect.stringContaining('MAP-615')]);
        expect(said(['close-hall-held-s', 'close-hall-unbuilt-s'])).toEqual([
            expect.stringContaining('MAP-615'),
        ]);
    });

    it('MAP-620: a picture file is named for its room', () => {
        expect(roomOfPicture('close-hall-nw-s')).toBe('hall_nw');
        expect(roomOfPicture('close-hall-held-l')).toBe('hall_held');
    });

    it('MAP-620: a full run in which an engine at a size met no picture fails; a run over some games is excused', () => {
        expect(mapCloseUpUnreached(undefined, new Set())).toHaveLength(4);
        const all = new Set(['chrome, iPad', 'chrome, phone', 'webkit, iPad', 'webkit, phone']);
        expect(mapCloseUpUnreached(undefined, all)).toEqual([]);
        expect(mapCloseUpUnreached('doom', new Set())).toEqual([]);
    });
});
