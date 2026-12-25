import { guardNotNull, type ActorFilter, type SpoilerLevel } from '@gameslate/sdk';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import type { ActorNotes } from '../notes/actorNotes.js';
import { state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { ActorSection } from './ActorSection.js';

/* QUEST-23, QUEST-24: the chips and the search above Ref's list of enemies. */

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
) {
    const s = state({ flags, locationId });
    return render(
        underSpoilers(
            <ActorSection
                section={{ id: 'enemies', title: 'Enemies', filters: FILTERS, namesSafe: true }}
                notes={NOTES}
                state={s}
                open
                onToggle={() => undefined}
                pictureSrc={() => null}
            />,
            scopeAt(level, { state: s }),
        ),
    );
}
/* sets the search box's value the way typing does */
function typeInto(container: HTMLElement, value: string) {
    const input = container.querySelector<HTMLInputElement>('input[type="search"]');
    guardNotNull(input, 'the list has a search box');
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    act(() => {
        descriptor?.set?.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
}
const names = (r: { container: HTMLElement }) =>
    [...r.container.querySelectorAll('.guide-entry-title')].map(e => e.textContent);
const chips = (r: ReturnType<typeof list>, row: string) =>
    [...r.container.querySelectorAll(`[aria-label="${row}"] .actor-chip`)].map(e => [
        e.textContent,
        e.getAttribute('aria-pressed'),
    ]);

describe('the chips above the list (QUEST-23)', () => {
    it('QUEST-23: offers All and each choice a row a kind, all held to begin with', () => {
        const r = list();
        expect(chips(r, 'Kind')).toEqual([
            ['All', 'true'],
            ['Bosses', 'false'],
            ['Common', 'false'],
        ]);
        expect(names(r)).toEqual(['Dracula', 'Bat', 'Zombie', 'Plain']);
    });

    it('QUEST-23: a choice narrows the list, kinds combine, All clears the row', () => {
        const r = list();
        r.click(r.button('Common'));
        expect(names(r)).toEqual(['Bat', 'Zombie']);
        r.click(r.button('Keep'));
        expect(names(r)).toEqual(['Bat', 'Zombie']);
        r.click(r.button('Vault'));
        expect(names(r)).toEqual(['Bat']);
        const kindAll = r.container.querySelector<HTMLElement>('[aria-label="Kind"] .actor-chip');
        r.click(kindAll ?? undefined);
        expect(names(r)).toEqual(['Dracula', 'Bat']);
    });

    it('QUEST-23: an area that starts here opens on the area the player is in', () => {
        const r = list('all', {}, 'keep');
        expect(names(r)).toEqual(['Bat', 'Zombie']);
        expect(chips(r, 'Area')[1]).toEqual(['Keep', 'true']);
        /* the player's own All stays All */
        r.click(
            r.container.querySelector<HTMLElement>('[aria-label="Area"] .actor-chip') ?? undefined,
        );
        expect(names(r)).toHaveLength(4);
    });

    it('QUEST-65: Bosses lets go of the place held on its own; a tapped place stays', () => {
        /* the player is in the Keep, where no boss is */
        const auto = list('all', {}, 'keep');
        auto.click(auto.button('Bosses'));
        expect(names(auto)).toEqual(['Dracula']);
        expect(chips(auto, 'Area')[0]).toEqual(['All', 'true']);
        const tapped = list('all', {}, 'keep');
        tapped.click(tapped.button('Keep'));
        tapped.click(tapped.button('Bosses'));
        expect(names(tapped)).toEqual([]);
        expect(chips(tapped, 'Area')[1]).toEqual(['Keep', 'true']);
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
            const row = r.container.querySelector<HTMLElement>('[aria-label="Area"]');
            expect(row?.scrollLeft).toBe(400);
        } finally {
            restore.forEach(undo => undo());
        }
    });

    it('QUEST-23: with no choice naming the place, no area is held', () => {
        expect(names(list('all', {}, 'elsewhere'))).toHaveLength(4);
    });

    it('QUEST-23: a search narrows by name, and an empty result says what is on', () => {
        const r = list();
        typeInto(r.container, 'zom');
        expect(names(r)).toEqual(['Zombie']);
        r.click(r.button('Bosses'));
        expect(names(r)).toEqual([]);
        expect(r.container.querySelector('.actor-none')?.textContent).toBe(
            'No enemies match Kind: Bosses, "zom".',
        );
    });
});

describe('what is offered (QUEST-24)', () => {
    it('QUEST-24: below Everything, a choice whose condition is not met is not offered', () => {
        const r = list('left', { vault_seen: false });
        expect(chips(r, 'Area').map(c => c[0])).toEqual(['All', 'Keep']);
        expect(chips(list('left', { vault_seen: true }), 'Area').map(c => c[0])).toEqual([
            'All',
            'Keep',
            'Vault',
        ]);
        expect(chips(list('all', { vault_seen: false }), 'Area').map(c => c[0])).toContain('Vault');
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

    it('QUEST-24: a search never matches a name the list keeps back', () => {
        const s = state({ flags: { met_drac: false } });
        const notes: ActorNotes = {
            drac: { name: 'Dracula', seenWhen: { flag: 'met_drac' }, filters: { kind: ['boss'] } },
        };
        const r = render(
            underSpoilers(
                <ActorSection
                    section={{ id: 'e', title: 'Enemies', filters: FILTERS }}
                    notes={notes}
                    state={s}
                    open
                    onToggle={() => undefined}
                    pictureSrc={() => null}
                />,
                scopeAt('left', { state: s }),
            ),
        );
        typeInto(r.container, 'drac');
        expect(names(r)).toEqual([]);
        expect(r.container.textContent).not.toContain('Dracula');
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
        expect(chips(r, 'Kind')[0]).toEqual(['All', 'true']);
        expect(chips(r, 'Area')).toEqual([]);
        expect(names(r)).toEqual(['Dracula', 'Bat']);
        r.click(r.button('Bosses'));
        expect(names(r)).toEqual(['Dracula']);
    });
});
