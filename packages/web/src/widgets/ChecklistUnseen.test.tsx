import type { CollectibleEntry, GameManifest, SpoilerLevel } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { ChecklistSheet } from './ChecklistSheet.js';

/* ITEMS-90: a long block of "?" rows no place holds is one line with a count */
const manifest: GameManifest = {
    schemaVersion: 1,
    gameId: 'test',
    requiresStateSchema: 2,
    title: 'Test',
    capabilities: [],
    items: {},
    locations: { fire: { name: 'Fire Temple' }, ice: { name: 'Ice Cavern' } },
};

function sheetOf(
    iceCount: number,
    level: SpoilerLevel,
    opts: { reveal?: (k: string) => void; rows?: 'left'; fireMissing?: boolean } = {},
) {
    /* one key in the visited place, so the sheet is not all "?" rows */
    const entries: CollectibleEntry[] = [
        { id: 'f1', name: 'Fire Key', locationName: 'Fire Temple', collectedBy: { flag: 'f1' } },
        ...(opts.fireMissing
            ? [
                  {
                      id: 'f2',
                      name: 'Fire Gem',
                      locationName: 'Fire Temple',
                      collectedBy: { flag: 'f2' },
                  },
              ]
            : []),
        ...Array.from({ length: iceCount }, (_, n) => ({
            id: `i${n}`,
            name: `Ice Key ${n}`,
            locationName: 'Ice Cavern',
            collectedBy: { flag: `i${n}` },
        })),
    ];
    const flags: Record<string, boolean> = { f1: true, f2: false };
    for (let n = 0; n < iceCount; n += 1) flags[`i${n}`] = false;
    return underSpoilers(
        <ChecklistSheet
            set={{
                id: 'keys',
                title: 'Keys',
                noun: 'key',
                ...(opts.rows ? { rows: opts.rows } : {}),
            }}
            entries={entries}
            state={state({ flags })}
            locationName={e => e.locationName ?? e.name}
            currentLocationName="Fire Temple"
            findWayfind={() => null}
            iconUrl={() => null}
            needItems={() => null}
            onShowCells={() => undefined}
            guide={stubGuide()}
            hideFound={false}
            onAsk={() => undefined}
            onClose={() => undefined}
        />,
        scopeAt(level, { manifest, visited: ['fire'], here: 'fire' }),
        opts.reveal,
    );
}
const sheet = (...a: Parameters<typeof sheetOf>) => render(sheetOf(...a));

const rowCount = (r: ReturnType<typeof sheet>) =>
    r.container.querySelectorAll('[data-unseen]').length;

describe('ITEMS-90: a long block of "?" rows is one line with a count', () => {
    it('ITEMS-90: more than eight rows no place holds are one closed line with their count', () => {
        const r = sheet(9, 'left');
        expect(rowCount(r)).toBe(0);
        const line = [...r.container.querySelectorAll('.collect-group.is-unseen')].at(0);
        expect(line?.textContent).toContain('Not found yet');
        expect(line?.textContent).toContain('9');
        expect(r.button('Show')?.getAttribute('aria-expanded')).toBe('false');
        expect(r.text()).not.toContain('Ice');
    });
    it('ITEMS-90: eight rows are drawn as they were, with no Show', () => {
        const r = sheet(8, 'left');
        expect(rowCount(r)).toBe(8);
        expect(r.button('Show')).toBeUndefined();
    });
    it('ITEMS-90, SPOILERS-51: Show opens every row, each Reveal on its own key; Hide closes them', () => {
        const revealed: string[] = [];
        const r = sheet(9, 'left', { reveal: k => revealed.push(k) });
        r.click(r.button('Show'));
        expect(rowCount(r)).toBe(9);
        expect(r.button('Show')).toBeUndefined();
        r.container.querySelector<HTMLElement>('[data-unseen="row:keys/i3"] button')?.click();
        expect(revealed).toEqual(['row:keys/i3']);
        r.click(r.button('Hide'));
        expect(rowCount(r)).toBe(0);
    });
    it('ITEMS-90: the place the player is in keeps its own "?" rows, outside the line', () => {
        const r = sheet(9, 'left', { fireMissing: true });
        /* the Fire Temple's own missing row is drawn (a "?" row, data-unseen) while the Ice block is one line */
        const unseen = [...r.container.querySelectorAll('[data-unseen]')];
        expect(unseen.map(u => u.getAttribute('data-unseen'))).toEqual(['row:keys/f2']);
        expect(unseen.every(u => u.closest('.collect-group.is-unseen') === null)).toBe(true);
        expect(r.text()).not.toContain('Ice');
    });

    it('ITEMS-90: closed again when the rows fall to eight and come back to nine', () => {
        const r = sheet(9, 'left');
        r.click(r.button('Show'));
        expect(rowCount(r)).toBe(9);
        /* one revealed: eight left, drawn plainly with no Show */
        r.rerender(sheetOf(8, 'left'));
        expect(rowCount(r)).toBe(8);
        expect(r.button('Hide')).toBeUndefined();
        /* nine again: closed to begin with */
        r.rerender(sheetOf(9, 'left'));
        expect(rowCount(r)).toBe(0);
        expect(r.button('Show')?.getAttribute('aria-expanded')).toBe('false');
    });

    it('ITEMS-90: the toggle names its object, says it is open, and controls the rows', () => {
        const r = sheet(9, 'left');
        const closed = r.button('Show');
        expect(closed?.getAttribute('aria-label')).toBe('Show 9 rows not found yet');
        r.click(closed);
        const open = r.button('Hide');
        expect(open?.getAttribute('aria-expanded')).toBe('true');
        expect(open?.getAttribute('aria-label')).toBe('Hide 9 rows not found yet');
        const id = open?.getAttribute('aria-controls') ?? '';
        const rows = r.container.querySelector(`[id="${id}"]`);
        expect(id).not.toBe('');
        expect(rows?.querySelectorAll('[data-unseen]')).toHaveLength(9);
    });

    it('SPOILERS-09: at level 3 there are no "?" rows and no Show', () => {
        const r = sheet(9, 'all');
        expect(rowCount(r)).toBe(0);
        expect(r.button('Show')).toBeUndefined();
        expect(r.text()).toContain('Ice Key 3');
    });

    it('ITEMS-44, SPOILERS-22: a set that counts its left rows has a count and no Show', () => {
        const r = sheet(9, 'left', { rows: 'left' });
        expect(r.button('Show')).toBeUndefined();
        expect(rowCount(r)).toBe(0);
        expect(r.text()).toContain('Not found yet');
        expect(r.text()).toContain('9');
    });
});
