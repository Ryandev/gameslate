import type { CollectibleEntry, CollectibleSet } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { CollectiblesSheet } from './CollectiblesSheet.js';

const SET: CollectibleSet = { id: 'jars', title: 'Jars', noun: 'jar' };
const ENTRIES: CollectibleEntry[] = [
    { id: 'got', name: 'Got it', collectedBy: { flag: 'got' } },
    { id: 'gone', name: 'Not yet', collectedBy: { flag: 'gone' } },
];

function sheet(hideNotFound: boolean, hideFound: boolean) {
    const r = render(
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
            askCompanion={() => Promise.resolve()}
            hideNotFound={hideNotFound}
            hideFound={hideFound}
            onClose={() => undefined}
        />,
    );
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
