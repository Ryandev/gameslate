import type { GameState, SpoilerLevel } from '@mabelguide/sdk';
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
    level?: SpoilerLevel;
    phase?: GameState['phase'];
    pictures?: boolean;
}) {
    const { notes, flags = AT_BEACH, level = 'left', phase = 'in_stage', pictures = true } = p;
    const now = flags && { ...state({ flags }), phase };
    const drawn = pictures
        ? Object.fromEntries(Object.entries(notes).map(([k, n]) => [k, { ...n, picture: k }]))
        : notes;
    const r = render(
        underSpoilers(
            <ActorSection
                section={{ id: 'enemies', title: 'Enemies', filters: FILTERS }}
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
