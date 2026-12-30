import { describe, expect, it } from 'vitest';
import {
    BUDGET_BYTES,
    DROP_WITHIN_MS,
    SIZES,
    judgeCloseUp,
    mapCloseUpUnreached,
    roomOfPicture,
    type CloseUpRun,
} from '../tools/ui-check-map-closeup.mjs';

const good: CloseUpRun = {
    requests: ['close-hall-mid-s', 'close-hall-se-s'],
    requestsBeforeZoom: 0,
    drawnAtZoom: ['hall_mid'],
    drawnFar: ['hall_se'],
    neither: [],
    maxBytes: 300_000,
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
        ['a picture asked for before the zoom', { requestsBeforeZoom: 2 }, 'MAP-615'],
        ['a request for the room held back', { requests: ['close-hall-held-s'] }, 'MAP-615'],
        ['a request for the room not listed', { requests: ['close-hall-unbuilt-l'] }, 'MAP-615'],
        ['the held-back room drawn', { drawnFar: ['hall_se', 'hall_held'] }, 'MAP-615'],
        ['no picture of the middle room', { drawnAtZoom: ['hall_nw'] }, 'MAP-614'],
        ['no picture at the far side', { drawnFar: [] }, 'MAP-608'],
        ['a frame with a room with neither drawing', { neither: ['hall_mid'] }, 'MAP-614'],
        ['pictures over the budget', { maxBytes: BUDGET_BYTES + 1 }, 'MAP-610'],
        ['pictures never dropped', { droppedMs: null }, 'MAP-611'],
        ['pictures dropped late', { droppedMs: DROP_WITHIN_MS + 1 }, 'MAP-611'],
        ['Outline drawing one', { outline: { drawn: 1, requests: 0 } }, 'MAP-618'],
        ['Outline asking for one', { outline: { drawn: 0, requests: 1 } }, 'MAP-618'],
    ] as Array<[string, Partial<CloseUpRun>, string]>)('MAP-620: fails on %s', (_what, run, id) => {
        const out = said(run);
        expect(out).toHaveLength(1);
        expect(out[0]).toContain(id);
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
