import { describe, expect, it } from 'vitest';
import type { JobStatus, PackData, SpoilerLevel } from '@mabelguide/sdk';
import type { ActorNotes } from '../notes/actorNotes.js';
import { ReferencePanel } from '../panels/ReferencePanel.js';
import { packData, state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { actorsWaitOf, type ActorsWait } from './actorsWait.js';

/* REFMAN-53, REFMAN-54: an Enemies list read from the built maps, before they are built. Every
 * name and line is made up. */

const STORY = { id: 'story', title: 'Story', kind: 'story', ref: 'lore' } as const;
const ENEMIES = { id: 'enemies', title: 'Enemies', kind: 'bestiary', ref: 'enemies' } as const;

const pack = (withManual: boolean): PackData =>
    packData({
        items: [],
        reference: [
            {
                id: 'lore',
                title: 'Lore',
                entries: [{ id: 'a', title: 'The Gate', summary: 'Shut.' }],
            },
        ],
        actorNotes: { file: 'enemies.json', reference: { id: 'enemies', title: 'Enemies' } },
        ...(withManual ? { manual: { sections: [STORY, ENEMIES] } } : {}),
    });

const BUILD_SENTENCE = /Build the maps again from the cog/;

function panel(over: {
    manual: boolean;
    wait?: ActorsWait | null;
    notes?: ActorNotes | null;
    level?: SpoilerLevel;
}) {
    const gameState = state({ flags: {} });
    const view = render(
        underSpoilers(
            <ReferencePanel
                titleStrip={null}
                openPanelOptions={null}
                setOpenPanelOptions={() => undefined}
                pack={pack(over.manual)}
                packLoading={false}
                gameState={gameState}
                refOpen={{ [`${pack(over.manual).id}:enemies`]: true }}
                onToggleSection={() => undefined}
                guide={stubGuide({})}
                actorNotes={over.notes === undefined ? null : over.notes}
                actorPictureSrc={() => null}
                actorsWait={over.wait ?? null}
            />,
            scopeAt(over.level ?? 'all', { state: gameState }),
        ),
    );
    return view;
}

const running: JobStatus = {
    id: 1,
    gameId: 'g',
    folder: 'f',
    state: 'running',
    total: 40,
    done: 12,
    built: 12,
    upToDate: 0,
    failed: 0,
    notes: [],
    failures: [],
};

describe('an Enemies list awaiting the maps, in the manual (REFMAN-53)', () => {
    it('REFMAN-53: the page is offered with the build sentence while the maps are not built', () => {
        const view = panel({ manual: true, wait: { kind: 'not-built' } });
        view.click(view.button('Enemies'));
        expect(view.container.querySelector('.ref-page-heading')?.textContent).toBe('Enemies');
        expect(view.container.querySelector('.ref-page .empty-note')?.textContent).toMatch(
            BUILD_SENTENCE,
        );
    });

    it('REFMAN-53: with nothing awaited there is no Enemies page', () => {
        const view = panel({ manual: true, wait: null });
        expect(view.container.textContent).not.toContain('Enemies');
    });

    it('REFMAN-53: a built list with nobody to show yet is never given the build sentence', () => {
        const unmet = { bat: { name: 'Bat', seenWhen: { flag: 'bat' } } };
        const view = panel({ manual: false, wait: null, notes: unmet, level: 'found' });
        expect(view.text()).toContain('Enemies');
        expect(view.text()).not.toMatch(BUILD_SENTENCE);
    });
});

describe('an Enemies list awaiting the maps, in the old look (REFMAN-53)', () => {
    it('REFMAN-53: the sentence stands where the list will be', () => {
        const view = panel({ manual: false, wait: { kind: 'not-built' } });
        expect(view.container.querySelector('.ref-manual')).toBeNull();
        expect(view.text()).toContain('Enemies');
        expect(view.text()).toMatch(BUILD_SENTENCE);
    });

    it('REFMAN-53: nothing awaited, nothing drawn', () => {
        const view = panel({ manual: false, wait: null });
        expect(view.text()).not.toContain('Enemies');
    });
});

describe('an Enemies list while the maps build (REFMAN-54)', () => {
    const building = actorsWaitOf({
        pack: { ...pack(true), title: 'Dragon Game', buildsAssets: true },
        actorNotes: null,
        extraction: 'not-built',
        job: running,
    });

    it("REFMAN-54: the cog's own words, in both looks, and not the build sentence", () => {
        expect(building).not.toBeNull();
        for (const manual of [true, false]) {
            const view = panel({ manual, wait: building });
            if (manual) view.click(view.button('Enemies'));
            expect(view.text()).toContain('Building maps for Dragon Game');
            expect(view.text()).toContain('12 of 40');
            expect(view.text()).not.toMatch(BUILD_SENTENCE);
        }
    });
});

describe('what the list waits on (REFMAN-53, REFMAN-54)', () => {
    const base = {
        pack: { ...pack(true), title: 'Dragon Game', buildsAssets: true },
        actorNotes: null,
        extraction: 'not-built',
        job: null,
    } as const;

    it('REFMAN-53: not built, nothing running: the build sentence', () => {
        expect(actorsWaitOf(base)).toEqual({ kind: 'not-built' });
    });

    it('REFMAN-53: built or unknown is not "not built"', () => {
        expect(actorsWaitOf({ ...base, extraction: 'built' })).toBeNull();
        expect(actorsWaitOf({ ...base, extraction: 'unknown' })).toBeNull();
    });

    it('REFMAN-53: a file that is there, even with nobody in it, waits on nothing', () => {
        expect(actorsWaitOf({ ...base, actorNotes: {} })).toBeNull();
    });

    it('REFMAN-53: a pack with no such list, or whose maps the PC does not build, waits on nothing', () => {
        const { actorNotes: _dropped, ...without } = base.pack.catalogue;
        expect(actorsWaitOf({ ...base, pack: { ...base.pack, catalogue: without } })).toBeNull();
        expect(actorsWaitOf({ ...base, pack: { ...base.pack, buildsAssets: false } })).toBeNull();
    });

    it('REFMAN-54: a running build says so, a failed one falls back to the sentence', () => {
        expect(actorsWaitOf({ ...base, job: running })?.kind).toBe('building');
        expect(actorsWaitOf({ ...base, job: { ...running, state: 'failed' } })).toEqual({
            kind: 'not-built',
        });
    });
});
