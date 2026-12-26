import type { CollectibleEntry, CollectibleSet } from '@gameslate/sdk';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { ChecklistSheet } from './ChecklistSheet.js';
import { ChecklistStack } from './ChecklistStack.js';

const SETS: Record<string, { set: CollectibleSet; entries: CollectibleEntry[] }> = {
    hearts: {
        set: { id: 'hearts', title: 'Hearts', noun: 'heart' },
        entries: [
            { id: 'thirteen', name: 'Thirteen from Pieces', opens: { checklist: 'pieces' } },
            { id: 'plain', name: 'A plain heart', collectedBy: { flag: 'plain' } },
            { id: 'lost', name: 'Opens a list nobody loaded', opens: { checklist: 'unbuilt' } },
        ],
    },
    pieces: {
        set: { id: 'pieces', title: 'Pieces', noun: 'piece' },
        entries: [
            { id: 'p1', name: 'First piece', collectedBy: { flag: 'p1' } },
            { id: 'back', name: 'Back to hearts', opens: { checklist: 'hearts' } },
        ],
    },
};

function stack(root: string) {
    return render(
        underSpoilers(
            <ChecklistStack
                root={root}
                canOpen={id => id in SETS}
                renderSheet={(id, nav) => {
                    const one = SETS[id];
                    if (!one) return null;
                    return (
                        <ChecklistSheet
                            set={one.set}
                            entries={one.entries}
                            state={state({ flags: { plain: false, p1: false } })}
                            locationName={() => 'Here'}
                            currentLocationName={undefined}
                            findWayfind={() => null}
                            iconUrl={() => null}
                            needItems={() => null}
                            onShowCells={() => undefined}
                            guide={stubGuide()}
                            hideFound={false}
                            onAsk={() => undefined}
                            onClose={() => undefined}
                            onOpenList={nav.onOpenList}
                            canOpenList={nav.canOpenList}
                            {...(nav.onBack ? { onBack: nav.onBack } : {})}
                        />
                    );
                }}
            />,
            scopeAt('all'),
        ),
    );
}

/* the list in view: the sheet whose wrapper isn't hidden */
const inView = (r: ReturnType<typeof stack>) =>
    [...r.container.querySelectorAll<HTMLElement>(':scope > div')]
        .filter(d => !d.hidden)
        .map(d => d.querySelector('h2')?.textContent);
const sheets = (r: ReturnType<typeof stack>) => r.container.querySelectorAll('h2').length;

describe('ChecklistStack', () => {
    it('ITEMS-86: a row with opens shows an arrow and tapping it replaces the sheet with that list', () => {
        const r = stack('hearts');
        expect(r.container.querySelectorAll('[aria-label="Opens a list"]')).toHaveLength(1);
        r.click(r.button(/Thirteen from Pieces/));
        expect(inView(r)).toEqual(['Pieces']);
    });

    it('ITEMS-86: a row without opens, and one naming a list that is not loaded, open nothing new', () => {
        const r = stack('hearts');
        r.click(r.button(/A plain heart/));
        r.click(r.button(/Opens a list nobody loaded/));
        expect(inView(r)).toEqual(['Hearts']);
        expect(sheets(r)).toBe(1);
    });

    it('ITEMS-87: Back returns to the first list with its filter as it was; the first list has no Back', () => {
        const r = stack('hearts');
        expect(r.button('Back')).toBeUndefined();
        r.click(r.button('All'));
        expect(r.container.querySelector('.quickref-count-label')?.textContent).toBe('All 3');
        r.click(r.button(/Thirteen from Pieces/));
        r.click(r.button('Back'));
        expect(inView(r)).toEqual(['Hearts']);
        expect(sheets(r)).toBe(1);
        expect(r.container.querySelector('.quickref-count-label')?.textContent).toBe('All 3');
    });

    it('ITEMS-88: A opens B and B opens A goes back to A, and never stacks', () => {
        const r = stack('hearts');
        r.click(r.button(/Thirteen from Pieces/));
        r.click(r.button(/Back to hearts/));
        expect(inView(r)).toEqual(['Hearts']);
        expect(sheets(r)).toBe(1);
        act(() => undefined);
        expect(r.button('Back')).toBeUndefined();
    });
});
