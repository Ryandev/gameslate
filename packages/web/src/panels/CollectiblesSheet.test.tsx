import type { CollectibleEntry, CollectibleSet, SpoilerLevel } from '@mabelguide/sdk';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { describe, expect, it, vi } from 'vitest';
import { packData, state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { CollectiblesSheet } from './CollectiblesSheet.js';

const SET: CollectibleSet = { id: 'jars', title: 'Jars', noun: 'jar' };
const ENTRIES: CollectibleEntry[] = [
    { id: 'got', name: 'Got it', collectedBy: { flag: 'got' } },
    { id: 'gone', name: 'Not yet', collectedBy: { flag: 'gone' } },
];

function sheetElement(
    level: SpoilerLevel,
    hideFound: boolean,
    askCompanion: () => Promise<void> = () => Promise.resolve(),
    entries: CollectibleEntry[] = ENTRIES,
) {
    return underSpoilers(
        <CollectiblesSheet
            nav={{ onOpenList: () => undefined, canOpenList: () => false, onBack: undefined }}
            set={SET}
            entries={entries}
            gameState={state({ flags: { got: true, gone: false } })}
            manifest={null}
            locationTitle="Here"
            hintTier={1}
            chatEnabled={false}
            collectiblePin={() => null}
            onSetWaypoint={() => undefined}
            onShowChat={() => undefined}
            askCompanion={askCompanion}
            hideFound={hideFound}
            onClose={() => undefined}
            catalogue={packData().catalogue}
            guide={stubGuide()}
            iconUrl={() => null}
            onShowCells={() => undefined}
        />,
        scopeAt(level),
    );
}

function sheet(level: SpoilerLevel, hideFound: boolean) {
    const r = render(sheetElement(level, hideFound));
    return {
        names: [...r.container.querySelectorAll('.collect-name')].map(e => e.textContent),
        note: r.container.querySelector('.collect-hidden-note')?.textContent,
    };
}

describe('CollectiblesSheet', () => {
    it("ITEMS-22, SPOILERS-09: hands the game's level and Items' hiding option to the checklist", () => {
        expect(sheet('found', false)).toEqual({ names: ['Got it'], note: 'More not found yet' });
        expect(sheet('all', true)).toEqual({ names: ['Not yet'], note: undefined });
    });

    it('ITEMS-101: a list whose rows have no place draws their names once, with no heading', () => {
        const r = render(sheetElement('all', false));
        expect(r.container.querySelectorAll('.collect-group .sec-kicker')).toHaveLength(0);
        /* the sheet's default Missing filter leaves the found row out */
        expect([...r.container.querySelectorAll('.collect-name')].map(e => e.textContent)).toEqual([
            'Not yet',
        ]);
    });
});

describe('ITEMS-32: a row’s needed items under the row’s own Needs label', () => {
    it('says Needs once, the items beside it with no second label', () => {
        const entries: CollectibleEntry[] = [
            { id: 'n', name: 'Needy', collectedBy: { flag: 'gone' }, needItems: ['bow'] },
        ];
        const r = render(sheetElement('all', false, undefined, entries));
        r.click(r.button('All'));
        r.click(r.button('Needy'));
        const facts = r.container.querySelector('.facts');
        expect(facts?.querySelectorAll('dt')).toHaveLength(1);
        expect(facts?.querySelector('dt')?.textContent).toBe('Needs');
        expect(facts?.querySelector('.guide-needs-lbl')).toBeNull();
        expect(facts?.querySelector('dd .guide-need')).not.toBeNull();
    });
});

describe("a collectible's Ask in Chat", () => {
    /* CHAT-10: exactly these args, so no `asked: 'typed'`: the question names the pack's entry */
    it('CHAT-10: asks about the entry as a suggestion', () => {
        const askCompanion = vi.fn(() => Promise.resolve());
        const r = render(sheetElement('all', false, askCompanion));
        r.click(r.button('Not yet'));
        r.click(r.button('Ask in Chat'));
        expect(askCompanion).toHaveBeenCalledWith(expect.stringContaining('the jar "Not yet"'), {
            tier: 1,
            landmark: undefined,
            offMapTarget: true,
        });
    });
});
