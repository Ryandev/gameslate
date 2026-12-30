import { type ActorFilter, type SpoilerLevel } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import type { ActorNotes } from '../notes/actorNotes.js';
import { state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { ActorSection } from './ActorSection.js';

/* QUEST-23, QUEST-24: the chips above Ref's list of enemies. */

const FILTERS: ActorFilter[] = [
    {
        id: 'kind',
        label: 'Kind',
        choices: [
            { id: 'boss', label: 'Bosses' },
            { id: 'common', label: 'Common' },
        ],
    },
    {
        id: 'area',
        label: 'Area',
        startsOnHere: true,
        choices: [
            { id: 'keep', label: 'Keep', locationId: 'keep' },
            {
                id: 'vault',
                label: 'Vault',
                locationId: 'vault',
                revealWhen: { flag: 'vault_seen' },
            },
        ],
    },
];

/* the kinds with one no enemy has */
const RARE_FILTERS: ActorFilter[] = [
    {
        id: 'kind',
        label: 'Kind',
        choices: [
            { id: 'boss', label: 'Bosses' },
            { id: 'common', label: 'Common' },
            { id: 'rare', label: 'Rare' },
        ],
    },
];

const NOTES: ActorNotes = {
    drac: { name: 'Dracula', filters: { kind: ['boss'], area: ['vault'] } },
    bat: { name: 'Bat', filters: { kind: ['common'], area: ['keep', 'vault'] } },
    zombie: { name: 'Zombie', filters: { kind: ['common'], area: ['keep'] } },
    plain: { name: 'Plain' },
};

function list(
    level: SpoilerLevel = 'all',
    flags: Record<string, boolean> = {},
    locationId = 'cave',
    {
        unmet = {},
        filters = FILTERS,
    }: { unmet?: Readonly<Record<string, string>>; filters?: ActorFilter[] } = {},
) {
    const s = state({ flags: { ...flags, never: false }, locationId });
    const notes = Object.fromEntries(
        Object.entries(NOTES).map(([id, n]) => [
            id,
            unmet[id] ? { ...n, seenWhen: { flag: unmet[id] } } : n,
        ]),
    );
    return render(
        underSpoilers(
            <ActorSection
                section={{
                    id: 'enemies',
                    title: 'Enemies',
                    filters,
                    namesSafe: Object.keys(unmet).length === 0,
                }}
                notes={notes}
                state={s}
                open
                onToggle={() => undefined}
                pictureSrc={() => null}
            />,
            scopeAt(level, { state: s }),
        ),
    );
}
const names = (r: { container: HTMLElement }) =>
    [...r.container.querySelectorAll('.guide-entry-title')].map(e => e.textContent);
const chips = (r: ReturnType<typeof list>) =>
    [...r.container.querySelectorAll('.actor-chip')].map(e => [
        e.textContent,
        e.getAttribute('aria-pressed'),
    ]);

describe('the chips above the list (QUEST-23)', () => {
    it('QUEST-23: one row: All once, the places, then the other kinds', () => {
        const r = list();
        expect(r.container.querySelectorAll('.actor-filter-row')).toHaveLength(1);
        expect(chips(r)).toEqual([
            ['All', 'true'],
            ['Keep', 'false'],
            ['Vault', 'false'],
            ['Bosses', 'false'],
            ['Common', 'false'],
        ]);
        expect(names(r)).toEqual(['Dracula', 'Bat', 'Zombie', 'Plain']);
    });

    it('QUEST-23: a tap narrows the list and lets go of the chip before it; All lists everyone', () => {
        const r = list();
        r.click(r.button('Common'));
        expect(names(r)).toEqual(['Bat', 'Zombie']);
        r.click(r.button('Vault'));
        expect(names(r)).toEqual(['Dracula', 'Bat']);
        expect(chips(r).filter(c => c[1] === 'true')).toEqual([['Vault', 'true']]);
        r.click(r.button('All'));
        expect(names(r)).toHaveLength(4);
    });

    it('QUEST-23: an area that starts here opens on the area the player is in', () => {
        const r = list('all', {}, 'keep');
        expect(names(r)).toEqual(['Bat', 'Zombie']);
        expect(chips(r)[1]).toEqual(['Keep', 'true']);
        /* the player's own All stays All */
        r.click(r.button('All'));
        expect(names(r)).toHaveLength(4);
    });

    it('QUEST-65: Bosses lists the bosses, in a place with none and after a tap on a place', () => {
        /* the player is in the Keep, where no boss is */
        for (const tapped of [false, true]) {
            const r = list('all', {}, 'keep');
            if (tapped) r.click(r.button('Keep'));
            r.click(r.button('Bosses'));
            expect(names(r)).toEqual(['Dracula']);
        }
    });

    it('QUEST-64: the row scrolls the held chip to the middle of it', () => {
        const proto = HTMLElement.prototype;
        const widths = { clientWidth: 300, offsetLeft: 500, offsetWidth: 100 };
        const restore = Object.entries(widths).map(([key, value]) => {
            const was = Object.getOwnPropertyDescriptor(proto, key);
            Object.defineProperty(proto, key, { configurable: true, get: () => value });
            return () => was && Object.defineProperty(proto, key, was);
        });
        try {
            const r = list('all', {}, 'keep');
            const row = r.container.querySelector<HTMLElement>('.actor-filter-row');
            expect(row?.scrollLeft).toBe(400);
        } finally {
            restore.forEach(undo => undo());
        }
    });

    it('QUEST-23: with no choice naming the place, no area is held', () => {
        expect(names(list('all', {}, 'elsewhere'))).toHaveLength(4);
    });

    it('QUEST-23: an empty result says what is on', () => {
        /* a kind that no enemy has: nothing is held back, so nothing matches */
        const r = list('all', {}, 'elsewhere', { filters: RARE_FILTERS });
        r.click(r.button('Rare'));
        expect(names(r)).toEqual([]);
        expect(r.container.querySelector('.actor-none')?.textContent).toBe(
            'No enemies match Kind: Rare.',
        );
    });

    it('QUEST-23: a chip whose enemies are all held back says none are met yet, not that none match', () => {
        /* nobody met yet, so the Keep's two are held back */
        const r = list('found', {}, 'keep', { unmet: { bat: 'never', zombie: 'never' } });
        expect(names(r)).toEqual([]);
        expect(r.container.querySelector('.actor-none')?.textContent).toBe(
            'No enemies in Keep met yet.',
        );
        /* a kind says its own word, in the lower case of a sentence */
        const bosses = list('found', {}, 'elsewhere', { unmet: { drac: 'never' } });
        bosses.click(bosses.button('Bosses'));
        expect(bosses.container.querySelector('.actor-none')?.textContent).toBe(
            'No bosses met yet.',
        );
    });

    it('QUEST-66: the list draws buttons only, no search box', () => {
        expect(list().container.querySelector('input')).toBeNull();
    });
});

describe('what is offered (QUEST-24)', () => {
    it('QUEST-24: below Everything, a choice whose condition is not met is not offered', () => {
        const words = (r: ReturnType<typeof list>) => chips(r).map(c => c[0]);
        const others = ['Bosses', 'Common'];
        expect(words(list('left', { vault_seen: false }))).toEqual(['All', 'Keep', ...others]);
        expect(words(list('left', { vault_seen: true }))).toContain('Vault');
        expect(words(list('all', { vault_seen: false }))).toContain('Vault');
    });

    it('QUEST-24: a choice held that is no longer offered is let go', () => {
        const draw = (seen: boolean) => {
            const s = state({ flags: { vault_seen: seen }, locationId: 'cave' });
            return underSpoilers(
                <ActorSection
                    section={{ id: 'e', title: 'Enemies', filters: FILTERS, namesSafe: true }}
                    notes={NOTES}
                    state={s}
                    open
                    onToggle={() => undefined}
                    pictureSrc={() => null}
                />,
                scopeAt('left', { state: s }),
            );
        };
        const r = render(draw(true));
        r.click(r.button('Vault'));
        expect(names(r)).toEqual(['Dracula', 'Bat']);
        r.rerender(draw(false));
        expect(names(r)).toHaveLength(4);
    });
});

describe('a list built before the filters existed (QUEST-24)', () => {
    function listOf(notes: ActorNotes, locationId = 'keep') {
        const s = state({ flags: {}, locationId });
        return render(
            underSpoilers(
                <ActorSection
                    section={{ id: 'enemies', title: 'Enemies', filters: FILTERS, namesSafe: true }}
                    notes={notes}
                    state={s}
                    open
                    onToggle={() => undefined}
                    pictureSrc={() => null}
                />,
                scopeAt('all', { state: s }),
            ),
        );
    }

    it('QUEST-24: no entry with filters: the full list, no chip rows, nothing held', () => {
        const r = listOf({ drac: { name: 'Dracula' }, bat: { name: 'Bat' } });
        expect(names(r)).toEqual(['Dracula', 'Bat']);
        expect(r.container.querySelector('.actor-filter-row')).toBeNull();
        expect(r.container.querySelector('.actor-none')).toBeNull();
    });

    it('QUEST-24: only the kinds some entry has a value for are drawn and held', () => {
        const r = listOf({
            drac: { name: 'Dracula', filters: { kind: ['boss'] } },
            bat: { name: 'Bat', filters: { kind: ['common'] } },
        });
        expect(chips(r)).toEqual([
            ['All', 'true'],
            ['Bosses', 'false'],
            ['Common', 'false'],
        ]);
        expect(names(r)).toEqual(['Dracula', 'Bat']);
        r.click(r.button('Bosses'));
        expect(names(r)).toEqual(['Dracula']);
    });
});
