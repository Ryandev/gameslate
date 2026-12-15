import type { CollectibleEntry, CollectibleSet } from '@gameslate/sdk';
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
    hideNotFound: boolean,
    hideFound: boolean,
    askCompanion: () => Promise<void> = () => Promise.resolve(),
) {
    return (
        <CollectiblesSheet
            set={SET}
            entries={ENTRIES}
            gameState={state({ flags: { got: true, gone: false } })}
            manifest={null}
            locationTitle="Here"
            hintTier={1}
            chatEnabled={false}
            collectiblePin={() => null}
            onSetWaypoint={() => undefined}
            onShowChat={() => undefined}
            askCompanion={askCompanion}
            hideNotFound={hideNotFound}
            hideFound={hideFound}
            onClose={() => undefined}
            catalogue={packData().catalogue}
            guide={stubGuide()}
            iconUrl={() => null}
        />
    );
}

function sheet(hideNotFound: boolean, hideFound: boolean) {
    const r = render(sheetElement(hideNotFound, hideFound));
    return {
        names: [...r.container.querySelectorAll('.collect-name')].map(e => e.textContent),
        note: r.container.querySelector('.collect-hidden-note')?.textContent,
    };
}

describe('CollectiblesSheet', () => {
    it("ITEMS-21, ITEMS-22: hands Items' two hiding options to the checklist, each to its own", () => {
        expect(sheet(true, false)).toEqual({ names: ['Got it'], note: '1 more not found yet' });
        expect(sheet(false, true)).toEqual({ names: ['Not yet'], note: undefined });
    });
});

describe("a collectible's Ask in Chat", () => {
    /* CHAT-10: exactly these args, so no `asked: 'typed'`: the question names the pack's entry */
    it('CHAT-10: asks about the entry as a suggestion', () => {
        const askCompanion = vi.fn(() => Promise.resolve());
        const r = render(sheetElement(false, false, askCompanion));
        r.click(r.button('Not yet'));
        r.click(r.button('Ask in Chat'));
        expect(askCompanion).toHaveBeenCalledWith(expect.stringContaining('the jar "Not yet"'), {
            tier: 1,
            landmark: undefined,
            offMapTarget: true,
        });
    });
});
