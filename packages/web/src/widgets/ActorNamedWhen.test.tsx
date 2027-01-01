import type { ActorFilter, GameState, SpoilerLevel } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import type { ActorNotes } from '../notes/actorNotes.js';
import { state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { ActorSection } from './ActorSection.js';

/* crab and wolf are opened by the story, slime by a meeting, moth by either, shade by nothing */
const CRAB = { name: 'Crab', where: ['The beach'], namedWhen: { flag: 'beach' } };
const WOLF = { name: 'Wolf', where: ['The forest'], namedWhen: { flag: 'forest' } };
const SLIME = { name: 'Slime', seenWhen: { flag: 'slime' } };
const MOTH = { name: 'Moth', seenWhen: { flag: 'moth' }, namedWhen: { flag: 'beach' } };
const SHADE = { name: 'Shade' };
const STORY_ONLY: ActorNotes = { crab: CRAB, wolf: WOLF };
const MIXED: ActorNotes = { crab: CRAB, wolf: WOLF, slime: SLIME, moth: MOTH };
const FILTERS = [
    { id: 'kind', label: 'Kind', choices: [{ id: 'boss', label: 'Bosses' }] },
    {
        id: 'place',
        label: 'Place',
        choices: [{ id: 'woods', label: 'The Woods', locationId: 'w' }],
    },
];
const AT_BEACH = { beach: true, forest: false, slime: false, moth: false };

function list(p: {
    notes: ActorNotes;
    flags?: Record<string, boolean> | null;
    filters?: ActorFilter[];
    at?: string;
    namesSafe?: boolean;
    level?: SpoilerLevel;
    phase?: GameState['phase'];
    pictures?: boolean;
}) {
    const { notes, flags = AT_BEACH, level = 'left', phase = 'in_stage', pictures = true } = p;
    const { filters = FILTERS, at = 'somewhere', namesSafe } = p;
    const now = flags && { ...state({ flags }), phase, locationId: at };
    const drawn = pictures
        ? Object.fromEntries(Object.entries(notes).map(([k, n]) => [k, { ...n, picture: k }]))
        : notes;
    const r = render(
        underSpoilers(
            <ActorSection
                section={{ id: 'enemies', title: 'Enemies', filters, namesSafe }}
                notes={drawn}
                state={now}
                open
                onToggle={() => undefined}
                pictureSrc={id => (id ? `/art/${id}.webp` : null)}
            />,
            scopeAt(level, now ? { state: now } : {}),
        ),
    );
    const all = (sel: string) => [...r.container.querySelectorAll(sel)];
    /* each named one with the mark said for it, and the class that greys its picture */
    const rows = () =>
        all('.actor-entry')
            .filter(e => e.querySelector('.actor-tile-name, .guide-entry-title'))
            .map(e => [
                e.querySelector('.actor-tile-name, .guide-entry-title')?.textContent,
                e.querySelector('[role="img"]')?.getAttribute('aria-label') ?? 'no mark',
                /is-(done|not_done|untracked|named)/.exec(e.className)?.[1],
            ]);
    const heldBack = () => all('.actor-tile-blank.is-unseen').length;
    const badge = () => r.container.querySelector('.ref-acc-badge')?.textContent ?? null;
    const head = () => all('.ref-acc-head [aria-label="Not tracked"]').length;
    const kept = () => all('.actor-kept, .empty-note').map(e => e.textContent);
    const text = () => r.container.textContent ?? '';
    return { r, rows, heldBack, badge, head, kept, text };
}

describe('QUEST-103: an actor the story opens is named with no mark', () => {
    it.each([true, false])('pictures built: %s', pictures => {
        const shown = list({ notes: STORY_ONLY, pictures });
        expect(shown.rows()).toEqual([['Crab', 'no mark', 'named']]);
        expect(shown.text()).not.toContain('Wolf');
    });

    it('its card says where it lives, and draws its picture in colour', () => {
        const { r } = list({ notes: STORY_ONLY });
        r.click(r.button(/^Crab/));
        expect(r.container.querySelector('.actor-facts')?.textContent).toContain('The beach');
        expect(r.container.querySelector('.actor-picture')?.className).toBe(
            'actor-picture is-named',
        );
    });

    it('at Everything one whose story has not come is named with no mark either', () => {
        expect(list({ notes: STORY_ONLY, level: 'all' }).rows()).toEqual([
            ['Crab', 'no mark', 'named'],
            ['Wolf', 'no mark', 'named'],
        ]);
    });
});

describe('QUEST-104: the tick and the count are of those that can be met', () => {
    it('a list with none has no count, and says nothing of "not tracked"', () => {
        const shown = list({ notes: STORY_ONLY, level: 'all' });
        expect([shown.badge(), shown.head()]).toEqual([null, 0]);
    });

    it('a mixed list, at each step of the story and of meeting', () => {
        const before = list({ notes: MIXED, flags: { ...AT_BEACH, beach: false } });
        expect([before.badge(), before.rows()]).toEqual(['0/2', []]);
        /* no picture to draw yet: the one-column list, with its count (QUEST-85) */
        expect(before.kept()).toEqual(['Not met yet: 2', 'Still to come: 2']);

        const beach = list({ notes: MIXED });
        expect([beach.badge(), beach.heldBack()]).toEqual(['0/2', 2]);
        expect(beach.rows()).toEqual([
            ['Crab', 'no mark', 'named'],
            ['Moth', 'no mark', 'named'],
        ]);

        const met = list({ notes: MIXED, flags: { ...AT_BEACH, slime: true, moth: true } });
        expect([met.badge(), met.heldBack()]).toEqual(['2/2', 1]);
        expect(met.rows()).toEqual([
            ['Crab', 'no mark', 'named'],
            ['Slime', 'Met', 'done'],
            ['Moth', 'Met', 'done'],
        ]);
    });

    it('at Everything one that can be met and was not keeps its ring', () => {
        const shown = list({ notes: MIXED, level: 'all', flags: { ...AT_BEACH, beach: false } });
        expect(shown.rows().slice(2)).toEqual([
            ['Slime', 'Not met yet', 'not_done'],
            ['Moth', 'Not met yet', 'not_done'],
        ]);
    });

    it('one with neither condition keeps its unknown mark beside them', () => {
        const shown = list({ notes: { crab: CRAB, shade: SHADE }, level: 'all' });
        expect(shown.head()).toBe(0);
        expect(shown.rows()).toEqual([
            ['Crab', 'no mark', 'named'],
            ['Shade', 'Not tracked', 'untracked'],
        ]);
    });
});

describe('QUEST-105: held back until the story comes to it', () => {
    it('says still to come, never not met or not tracked', () => {
        expect(list({ notes: STORY_ONLY, pictures: false }).kept()).toEqual(['Still to come: 1']);
        expect(list({ notes: STORY_ONLY, level: 'found' }).kept()).toEqual(['More still to come']);
        expect(list({ notes: MIXED, level: 'found' }).kept()).toEqual([
            'More not met yet',
            'More still to come',
        ]);
    });

    it('a mixed list without pictures says both groups, and neither once it is empty', () => {
        const kept = (flags: Record<string, boolean>) =>
            list({ notes: MIXED, pictures: false, flags }).kept();
        expect(kept(AT_BEACH)).toEqual(['Not met yet: 1', 'Still to come: 1']);
        expect(kept({ ...AT_BEACH, slime: true })).toEqual(['Still to come: 1']);
        expect(kept({ ...AT_BEACH, slime: true, forest: true })).toEqual([]);
    });

    it.each([
        ['boss', [WOLF], {}, 'Bosses: still to come.'],
        ['woods', [WOLF], {}, 'Enemies in The Woods: still to come.'],
        ['woods', [WOLF], { phase: 'title' }, 'Enemies in The Woods: still to come.'],
        ['woods', [WOLF], { flags: {} }, 'Enemies in The Woods: still to come.'],
        ['boss', [WOLF, SLIME], {}, 'No bosses met yet.'],
        ['boss', [SHADE], {}, 'No bosses met yet.'],
    ] as const)('the chip "%s" over %j, %j, says so', (choice, held, now, words) => {
        const filters = { kind: ['boss'], place: ['woods'] };
        const notes = Object.fromEntries(held.map(n => [n.name, { ...n, filters }]));
        const flags = { forest: false, slime: false };
        const { r, kept } = list({ notes, pictures: false, flags, ...now });
        r.click(r.button(choice === 'boss' ? /Bosses/ : /The Woods/));
        expect(kept()).toEqual([words]);
    });

    it.each([
        ['the title screen', { beach: true, forest: true, slime: true, moth: true }, 'title'],
        ['no state', null, 'in_stage'],
    ] as const)('%s names nothing below Everything', (_what, flags, phase) => {
        for (const level of ['found', 'left'] as const)
            expect(list({ notes: MIXED, flags, phase, level }).rows()).toEqual([]);
    });

    it('on the title screen a flag the last game left set is neither counted nor ticked', () => {
        const notes = { slime: SLIME, moth: { ...MOTH, namedWhen: undefined } };
        const flags = { slime: true, moth: false };
        const at = (phase: GameState['phase'], level: SpoilerLevel) => {
            const { badge, kept, rows } = list({ notes, flags, phase, level, pictures: false });
            return [badge(), kept(), rows().map(([name, mark]) => `${name}: ${mark}`)];
        };
        expect(at('in_stage', 'left')).toEqual(['1/2', ['Not met yet: 1'], ['Slime: Met']]);
        expect(at('title', 'left')).toEqual([null, ['Not tracked: 2'], []]);
        expect(at('title', 'all')).toEqual([null, [], ['Slime: Not tracked', 'Moth: Not tracked']]);
    });
});

describe('QUEST-108: one that is absent until it may be named', () => {
    const filters = { kind: ['boss'] };
    const OGRE = {
        name: 'Ogre',
        namedWhen: { flag: 'forest' },
        filters,
        absentUntilNamed: true as const,
    };
    const KING = {
        name: 'King',
        seenWhen: { flag: 'king' },
        filters,
        absentUntilNamed: true as const,
    };
    const notes = { ogre: OGRE, crab: CRAB, king: KING, slime: SLIME } as const;
    const flags = { beach: true, forest: false, king: false, slime: false };
    const seen = (p: Omit<Parameters<typeof list>[0], 'notes'>) => {
        const shown = list({ notes, flags, ...p });
        const names = shown.rows().map(([name]) => name);
        const chips = /Bosses/.test(shown.text());
        return [names, shown.heldBack(), shown.badge(), shown.kept(), chips];
    };

    it('has no tile, no count and no chip of its own', () => {
        expect(seen({})).toEqual([['Crab'], 1, '0/1', [], false]);
        expect(seen({ pictures: false })).toEqual([['Crab'], 0, '0/1', ['Not met yet: 1'], false]);
        expect(seen({ level: 'found' })).toEqual([['Crab'], 0, '0', ['More not met yet'], false]);
    });

    it('is in its own place once the story or a meeting names it, and is counted once met', () => {
        expect(seen({ flags: { ...flags, forest: true } })).toEqual([
            ['Ogre', 'Crab'],
            1,
            '0/1',
            [],
            true,
        ]);
        expect(seen({ flags: { ...flags, king: true } })).toEqual([
            ['Crab', 'King'],
            1,
            '1/2',
            [],
            true,
        ]);
    });

    it('a chip that others are in says nothing of it', () => {
        const others = { ...notes, ogre: { ...OGRE, absentUntilNamed: undefined } };
        const { r, kept } = list({ notes: others, flags });
        r.click(r.button(/Bosses/));
        expect(kept()).toEqual(['Bosses: still to come.']);
    });

    describe('its chips', () => {
        const place = (id: string, label: string) => ({ id, label, locationId: id });
        const chipsOf = [
            {
                id: 'place',
                label: 'Place',
                startsOnHere: true as const,
                choices: [place('beach', 'The Beach'), place('woods', 'The Woods')],
            },
            {
                id: 'kind',
                label: 'Kind',
                choices: [
                    { id: 'boss', label: 'Bosses' },
                    { id: 'beast', label: 'Beasts' },
                    { id: 'ghost', label: 'Ghosts' },
                ],
            },
        ];
        const held = {
            crab: { ...CRAB, filters: { place: ['beach'], kind: ['beast'] } },
            ogre: { ...OGRE, filters: { place: ['woods'], kind: ['boss'] } },
        };
        const inWoods = (p: Omit<Parameters<typeof list>[0], 'notes'>) => {
            const { r, rows, kept } = list({
                notes: held,
                flags,
                filters: chipsOf,
                at: 'woods',
                ...p,
            });
            const chips = [...r.container.querySelectorAll('.actor-chip')];
            const on = chips.filter(c => c.getAttribute('aria-pressed') === 'true');
            const texts = (of: Element[]) => of.map(c => c.textContent);
            return [texts(chips), texts(on), rows().map(([name]) => name), kept()];
        };
        const ALL = ['All', 'The Beach', 'The Woods', 'Bosses', 'Beasts', 'Ghosts'];

        it('only it has are not offered, nor held where the player stands', () => {
            const without = ['All', 'The Beach', 'Beasts', 'Ghosts'];
            expect(inWoods({})).toEqual([without, ['All'], ['Crab'], []]);
        });

        it.each([
            ['once it is named', { flags: { ...flags, forest: true } }],
            ['at Everything', { level: 'all' }],
        ] as const)('are there %s', (_when, p) => {
            expect(inWoods(p)).toEqual([ALL, ['The Woods'], ['Ogre'], []]);
        });
    });

    it('does nothing where the names are safe: everybody is named', () => {
        expect(list({ notes, flags, namesSafe: true }).rows().length).toBe(4);
    });

    it('shows at Everything, met or not', () => {
        const all = ['Ogre', 'Crab', 'King', 'Slime'];
        expect(seen({ level: 'all' })).toEqual([all, 0, '0/2', [], true]);
    });

    it.each([
        ['the title screen', { ...flags, forest: true, king: true }, 'title'],
        ['a story that is not read', { beach: true }, 'in_stage'],
        ['no state', null, 'in_stage'],
    ] as const)('stays absent on %s', (_what, now, phase) => {
        const only = { ogre: OGRE, king: KING } as const;
        const shown = list({ notes: only, flags: now, phase });
        expect([shown.rows(), shown.heldBack(), shown.badge(), shown.head()]).toEqual([
            [],
            0,
            null,
            0,
        ]);
        expect(shown.kept()).toEqual(['No enemies yet.']);
    });
});

describe('QUEST-12: the tick of a drop had', () => {
    it.each([
        ['in_stage', 1],
        ['title', 0],
    ] as const)('in phase %s: %i', (phase, ticks) => {
        const drops = [{ item: 'Shell', hadWhen: { flag: 'shell' } }];
        const flags = { beach: true, shell: true };
        const notes = { crab: { ...CRAB, drops } };
        const { r } = list({ notes, flags, phase, level: 'all' });
        r.click(r.button(/^Crab/));
        expect(r.container.querySelectorAll('.actor-drop [aria-label="Had"]').length).toBe(ticks);
    });
});
