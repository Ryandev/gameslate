import type { CollectibleEntry, GameManifest, SpoilerLevel } from '@gameslate/sdk';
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

function sheet(iceCount: number, level: SpoilerLevel, reveal?: (k: string) => void) {
    /* one key in the visited place, so the sheet is not all "?" rows */
    const entries: CollectibleEntry[] = [
        { id: 'f1', name: 'Fire Key', locationName: 'Fire Temple', collectedBy: { flag: 'f1' } },
        ...Array.from({ length: iceCount }, (_, n) => ({
            id: `i${n}`,
            name: `Ice Key ${n}`,
            locationName: 'Ice Cavern',
            collectedBy: { flag: `i${n}` },
        })),
    ];
    const flags: Record<string, boolean> = { f1: true };
    for (let n = 0; n < iceCount; n += 1) flags[`i${n}`] = false;
    return render(
        underSpoilers(
            <ChecklistSheet
                set={{ id: 'keys', title: 'Keys', noun: 'key' }}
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
            reveal,
        ),
    );
}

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
        const r = sheet(9, 'left', k => revealed.push(k));
        r.click(r.button('Show'));
        expect(rowCount(r)).toBe(9);
        expect(r.button('Show')).toBeUndefined();
        r.container.querySelector<HTMLElement>('[data-unseen="row:keys/i3"] button')?.click();
        expect(revealed).toEqual(['row:keys/i3']);
        r.click(r.button('Hide'));
        expect(rowCount(r)).toBe(0);
    });
    it('ITEMS-90: the place the player is in keeps its own "?" rows, outside the line', () => {
        const r = sheet(9, 'left');
        expect(r.text()).toContain('Fire Temple');
    });
});
