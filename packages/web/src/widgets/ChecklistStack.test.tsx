import {
    CollectibleEntrySchema,
    type CollectibleEntry,
    type CollectibleSet,
    type SpoilerLevel,
} from '@mabelguide/sdk';
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { packData, state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { ChecklistSheet } from './ChecklistSheet.js';
import { ChecklistStack } from './ChecklistStack.js';
import { checklistSetOpenable } from './inventory-spoilers.js';

type Sets = Record<string, { set: CollectibleSet; entries: CollectibleEntry[] }>;

const SETS: Sets = {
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

interface Over {
    sets?: Sets;
    level?: SpoilerLevel;
    flags?: Record<string, boolean>;
    onShowCells?: (cells: readonly string[]) => void;
}

function stack(root: string, over: Over = {}) {
    const sets = over.sets ?? SETS;
    const st = state({ flags: { plain: false, p1: false, ...over.flags } });
    const catalogue = packData({ collectibles: Object.values(sets).map(s => s.set) }).catalogue;
    const scope = scopeAt(over.level ?? 'all', { catalogue, state: st });
    return render(
        underSpoilers(
            <ChecklistStack
                root={root}
                canOpen={id => id in sets && checklistSetOpenable(scope, catalogue, st, id)}
                renderSheet={(id, nav) => {
                    const one = sets[id];
                    if (!one) return null;
                    return (
                        <ChecklistSheet
                            set={one.set}
                            entries={one.entries}
                            state={st}
                            locationName={() => 'Here'}
                            currentLocationName={undefined}
                            findWayfind={() => null}
                            iconUrl={() => null}
                            needItems={() => null}
                            onShowCells={over.onShowCells ?? (() => undefined)}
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
            scope,
        ),
    );
}

/* the list in view: the sheet whose wrapper isn't hidden */
const inView = (r: ReturnType<typeof stack>) =>
    [...r.container.querySelectorAll<HTMLElement>(':scope > div')]
        .filter(d => !d.hidden)
        .map(d => d.querySelector('h2')?.textContent);
const sheets = (r: ReturnType<typeof stack>) => r.container.querySelectorAll('h2').length;
const arrows = (r: ReturnType<typeof stack>) =>
    r.container.querySelectorAll('[aria-label="Opens a list"]').length;

describe('ChecklistStack', () => {
    it('ITEMS-86: a row with opens shows an arrow and tapping it replaces the sheet with that list', () => {
        const r = stack('hearts');
        expect(arrows(r)).toBe(1);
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

    it('ITEMS-86: an opens in an extractor-file entry naming no loaded list is a plain row', () => {
        const fromFile = CollectibleEntrySchema.parse({
            id: 'ext',
            name: 'From the file',
            opens: { checklist: 'never-built' },
        });
        const r = stack('hearts', {
            sets: { hearts: { set: SETS['hearts']!.set, entries: [fromFile] } },
        });
        expect(arrows(r)).toBe(0);
        r.click(r.button(/From the file/));
        expect(inView(r)).toEqual(['Hearts']);
        expect(sheets(r)).toBe(1);
    });

    it('ITEMS-86: a row that opens a list and is a map place keeps its map action', () => {
        const onShowCells = vi.fn();
        const sets: Sets = {
            ...SETS,
            hearts: {
                set: SETS['hearts']!.set,
                entries: [
                    {
                        id: 'both',
                        name: 'Both ways',
                        opens: { checklist: 'pieces' },
                        mapCell: 'A1',
                    },
                ],
            },
        };
        const r = stack('hearts', { sets, onShowCells });
        expect(arrows(r)).toBe(1);
        r.click(r.container.querySelector<HTMLElement>('[aria-label="Show on map"]') ?? undefined);
        expect(onShowCells).toHaveBeenCalledWith(['A1']);
        expect(inView(r)).toEqual(['Hearts']);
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

    it('ITEMS-87: Back puts the first list back where it was scrolled', () => {
        const r = stack('hearts');
        const sheet = r.container.querySelector<HTMLElement>('.settings-modal')!;
        sheet.scrollTop = 120;
        act(() => {
            sheet.dispatchEvent(new Event('scroll'));
        });
        r.click(r.button(/Thirteen from Pieces/));
        /* a browser drops the position of a scroller it hides */
        sheet.scrollTop = 0;
        r.click(r.button('Back'));
        expect(sheet.scrollTop).toBe(120);
    });

    it('ITEMS-88: A opens B and B opens A goes back to A, and never stacks', () => {
        const r = stack('hearts');
        r.click(r.button(/Thirteen from Pieces/));
        r.click(r.button(/Back to hearts/));
        expect(inView(r)).toEqual(['Hearts']);
        expect(sheets(r)).toBe(1);
        expect(r.button('Back')).toBeUndefined();
    });
});

describe('a row opening a set the pack gates', () => {
    const gated: Sets = {
        hearts: {
            set: SETS['hearts']!.set,
            entries: [{ id: 'thirteen', name: 'Thirteen', opens: { checklist: 'pieces' } }],
        },
        pieces: {
            set: { ...SETS['pieces']!.set, revealWhen: { flag: 'x' } },
            entries: SETS['pieces']!.entries,
        },
    };

    it("ITEMS-89: shows no arrow, and opens nothing, while the set's revealWhen is unmet below level 3", () => {
        const r = stack('hearts', { sets: gated, level: 'left', flags: { x: false } });
        expect(arrows(r)).toBe(0);
        r.click(r.button(/Thirteen/));
        expect(inView(r)).toEqual(['Hearts']);
        expect(r.container.textContent).not.toContain('Pieces');
    });

    it('ITEMS-89: opens it once the revealWhen holds, and at level 3 whatever it says', () => {
        const met = stack('hearts', { sets: gated, level: 'left', flags: { x: true } });
        expect(arrows(met)).toBe(1);
        const all = stack('hearts', { sets: gated, level: 'all', flags: { x: false } });
        expect(arrows(all)).toBe(1);
    });
});
