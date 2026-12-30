import { describe, expect, it } from 'vitest';
import type { PackData, SpoilerLevel } from '@mabelguide/sdk';
import type { ActorNotes } from '../notes/actorNotes.js';
import { ReferencePanel } from '../panels/ReferencePanel.js';
import { packData, state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* The moves, bestiary and obstacles pages. Every name and line is made up. */

const pack = (icons = false): PackData =>
    packData({
        items: [
            { id: 'lamp', label: 'The Lamp' },
            { id: 'key', label: 'The Key' },
        ],
        reference: [
            {
                id: 'spells',
                title: 'Spells',
                entries: [
                    {
                        id: 'spark',
                        title: 'Spark',
                        summary: 'A small flash.',
                        notes: ['Costs one heart.'],
                        sequence: ['down', 'down-forward', 'forward', 'A'],
                        rows: [{ label: 'Cost', detail: 'One heart.' }],
                        item: 'lamp',
                        ...(icons ? { icon: 'spark' } : {}),
                    },
                    {
                        id: 'gale',
                        title: 'Gale',
                        summary: 'Blows things away.',
                        sequence: ['up', 'c-left', 'back'],
                        area: 'The tower',
                        ...(icons ? { icon: 'gale' } : {}),
                        revealWhen: { flag: 'tower' },
                    },
                ],
            },
            {
                id: 'castle',
                title: 'Castle',
                entries: [
                    {
                        id: 'gate',
                        title: 'The Iron Gate',
                        summary: 'Barred from within.',
                        needs: ['key', 'lamp'],
                    },
                    {
                        id: 'mist',
                        title: 'The Mist',
                        summary: 'Thick as wool.',
                        needs: ['lamp'],
                        done: { flag: 'mist' },
                    },
                    { id: 'wall', title: 'The Cracked Wall', needsText: 'Something that bursts.' },
                    {
                        id: 'vault',
                        title: 'The Vault',
                        summary: 'Sealed.',
                        needs: ['key'],
                        area: 'The vault',
                        revealWhen: { flag: 'vault' },
                    },
                ],
            },
        ],
        actorNotes: { file: 'enemies.json', reference: { id: 'enemies', title: 'Enemies' } },
        manual: {
            sections: [
                { id: 'spells', title: 'Spells', kind: 'moves', ref: 'spells' },
                { id: 'enemies', title: 'Enemies', kind: 'bestiary', ref: 'enemies' },
                { id: 'castle', title: 'Castle', kind: 'obstacles', ref: 'castle' },
            ],
        },
    });

const NOTES: ActorNotes = {
    bat: { name: 'Bat', hp: 2, seenWhen: { flag: 'bat' }, picture: 'bat-art' },
    ghoul: { name: 'Ghoul', hp: 9, seenWhen: { flag: 'ghoul' }, picture: 'ghoul-art' },
};

function panel(
    level: SpoilerLevel,
    over: {
        flags?: Record<string, boolean>;
        has?: string[];
        icons?: boolean;
        notes?: ActorNotes;
    } = {},
    page?: string,
) {
    const gameState = state({ flags: over.flags ?? { tower: false }, inventory: over.has ?? [] });
    const r = render(
        underSpoilers(
            <ReferencePanel
                titleStrip={null}
                openPanelOptions={null}
                setOpenPanelOptions={() => undefined}
                pack={pack(over.icons)}
                packLoading={false}
                gameState={gameState}
                refOpen={{}}
                onToggleSection={() => undefined}
                guide={stubGuide({
                    ...(over.icons ? { iconFor: id => `/icons/${id}.png` } : {}),
                    iconSrc: id => `/icons/${id}.png`,
                    itemLabel: id => (id === 'key' ? 'Brass Key' : 'The Lamp'),
                })}
                actorNotes={over.notes ?? NOTES}
                actorPictureSrc={p => (p ? `/actors/${p}.png` : null)}
            />,
            scopeAt(level, { state: gameState }),
        ),
    );
    if (page) r.click(r.button(page));
    return r;
}

describe('the moves page (REFMAN-32)', () => {
    it('REFMAN-32: a card each with name, arrows, summary and notes', () => {
        const r = panel('all', { flags: { tower: true } });
        const cards = [...r.container.querySelectorAll('.move-card')];
        expect(cards).toHaveLength(2);
        expect(cards[0]?.textContent).toContain('Spark');
        expect(cards[0]?.textContent).toContain('A small flash.');
        expect(cards[0]?.textContent).toContain('Costs one heart.');
        expect(cards[0]?.textContent).toContain('One heart.');
        expect(cards[0]?.querySelector('[aria-label="sequence"]')).not.toBeNull();
        expect(cards[1]?.querySelector('[aria-label="sequence"]')).not.toBeNull();
    });

    it('PADREF-97: a step of c-left says C-Left, and up and down say Up and Down', () => {
        const r = panel('all', { flags: { tower: true } });
        const cards = [...r.container.querySelectorAll('.move-card')];
        const said = (i: number) =>
            [...(cards[i]?.querySelectorAll('.oca-note') ?? [])].map(n =>
                n.getAttribute('aria-label'),
            );
        expect(said(0)).toEqual(['Down', 'Down and forward', 'Forward', null]);
        expect(said(1)).toEqual(['Up', 'C-Left', 'Back']);
    });

    it('REFMAN-32: "Cast" is said once the spell is owned, not before', () => {
        expect(panel('all').container.querySelector('.move-card .is-done')).toBeNull();
        const r = panel('all', { has: ['lamp'] });
        expect(r.container.querySelector('.move-card .is-done')).not.toBeNull();
        expect(r.text()).toContain('Cast');
    });

    it('REFMAN-15 REFMAN-32: a held-back spell is "?" and its area, with no name, arrows or text', () => {
        const r = panel('left');
        const held = r.container.querySelector('.move-card.is-held');
        expect(held?.textContent).toContain('?');
        expect(held?.textContent).toContain('The tower');
        expect(held?.querySelector('[aria-label="sequence"]')).toBeNull();
        expect(r.text()).not.toContain('Gale');
        expect(r.text()).not.toContain('Blows things away.');
    });

    it('REFMAN-32: at the most hidden setting the held-back spell has no card', () => {
        const r = panel('found', { has: ['lamp'] });
        expect(r.container.querySelectorAll('.move-card')).toHaveLength(1);
        expect(r.text()).not.toContain('The tower');
    });
});

describe('the moves page with pictures (REFMAN-32)', () => {
    it('REFMAN-32: spells with pictures are the grid, their arrows in what a tap opens', () => {
        const r = panel('all', { flags: { tower: true }, icons: true });
        expect(r.container.querySelector('.move-card')).toBeNull();
        expect(r.container.querySelectorAll('.ref-page .actor-tile')).toHaveLength(2);
        expect(r.container.querySelector('.ref-page [aria-label="sequence"]')).toBeNull();
        r.click(r.button(/Spark/));
        const details = r.container.querySelector('.ref-page .actor-details');
        expect(details?.querySelector('[aria-label="sequence"]')).not.toBeNull();
        expect(details?.textContent).toContain('A small flash.');
        expect(details?.textContent).toContain('One heart.');
    });

    it('PADREF-97: a picture grid entry opens its C button as C-Left', () => {
        const r = panel('all', { flags: { tower: true }, icons: true });
        r.click(r.button(/Gale/));
        const note = r.container.querySelector('.ref-page .actor-details [aria-label="C-Left"]');
        expect(note).not.toBeNull();
    });
});

describe('the bestiary page (REFMAN-33)', () => {
    const flags = { tower: true, bat: true, ghoul: false };
    const open = (level: SpoilerLevel) => panel(level, { flags }, 'Enemies');

    it('REFMAN-33: is the enemy grid of the actor list, with no fold-out head of its own', () => {
        const r = open('all');
        const names = [...r.container.querySelectorAll('.ref-page .actor-tile-name')].map(
            e => e.textContent,
        );
        expect(names).toEqual(['Bat', 'Ghoul']);
        expect(r.container.querySelector('.ref-page .ref-acc-head')).toBeNull();
    });

    it('REFMAN-33: a tapped enemy opens its facts', () => {
        const r = open('all');
        r.click(r.button(/^Bat/));
        expect(r.container.querySelector('.ref-page .actor-facts')?.textContent).toContain('2');
    });

    it('REFMAN-15 REFMAN-33: an enemy not met is a "?" tile with no name or picture', () => {
        const r = open('left');
        expect(r.container.querySelectorAll('.ref-page .actor-tile-blank.is-unseen')).toHaveLength(
            1,
        );
        expect(r.text()).not.toContain('Ghoul');
        expect(r.container.querySelector('.ref-page img[src*="ghoul"]')).toBeNull();
    });

    it('REFMAN-52: over maps built before the list, the page says to build them again', () => {
        const r = panel('all', { flags, notes: { bat: { hp: 2 } } }, 'Enemies');
        expect(r.container.querySelector('.ref-page-heading')?.textContent).toBe('Enemies');
        expect(r.container.querySelector('.ref-page .empty-note')?.textContent).toMatch(
            /Build the maps again from the cog/,
        );
        expect(open('all').container.querySelector('.ref-page .empty-note')).toBeNull();
    });

    it('REFMAN-16: the bestiary has no search box', () => {
        const r = open('all');
        expect(
            r.container.querySelector('.ref-page input, .ref-page [role="searchbox"]'),
        ).toBeNull();
    });
});

describe('the obstacles page (REFMAN-34)', () => {
    const open = (level: SpoilerLevel, over: { flags?: Record<string, boolean>; has?: string[] }) =>
        panel(level, over, 'Castle');
    const card = (r: ReturnType<typeof open>, title: string) =>
        [...r.container.querySelectorAll('.obstacle-card')].find(c =>
            c.textContent?.includes(title),
        );

    it('REFMAN-34: a card each with what it is, what it needs, in words and in items', () => {
        const r = open('all', { flags: { vault: true } });
        expect(r.container.querySelectorAll('.obstacle-card')).toHaveLength(4);
        expect(card(r, 'The Iron Gate')?.textContent).toContain('Barred from within.');
        expect(card(r, 'The Iron Gate')?.textContent).toContain('Brass Key');
        expect(card(r, 'The Iron Gate')?.textContent).toContain('The Lamp');
        expect(card(r, 'The Cracked Wall')?.textContent).toContain('Something that bursts.');
    });

    it('REFMAN-11 REFMAN-34: "Open to you" once every item it needs is owned, not before', () => {
        const one = open('all', { has: ['key'] });
        expect(card(one, 'The Iron Gate')?.textContent).not.toContain('Open to you');
        const both = open('all', { has: ['key', 'lamp'] });
        expect(card(both, 'The Iron Gate')?.textContent).toContain('Open to you');
    });

    it('REFMAN-11 REFMAN-34: "Open to you" when its done holds, whatever it needs', () => {
        expect(card(open('all', {}), 'The Mist')?.textContent).not.toContain('Open to you');
        const r = open('all', { flags: { mist: true } });
        expect(card(r, 'The Mist')?.textContent).toContain('Open to you');
    });

    it('REFMAN-11 REFMAN-34: one with only words never says "Open to you" by itself', () => {
        const r = open('all', { has: ['key', 'lamp'], flags: { mist: true } });
        expect(card(r, 'The Cracked Wall')?.textContent).not.toContain('Open to you');
    });

    it('REFMAN-11 REFMAN-34: an item not found yet is named only as far as the setting allows', () => {
        const r = open('found', { has: ['key'] });
        const text = card(r, 'The Iron Gate')?.textContent ?? '';
        expect(text).toContain('Brass Key');
        expect(text).not.toContain('The Lamp');
        expect(text).toContain('?');
    });

    it('REFMAN-15 REFMAN-34: a held-back obstacle is "?" and its area, never its name or needs', () => {
        const r = open('left', {});
        const held = r.container.querySelector('.obstacle-card.is-held');
        expect(held?.textContent).toContain('The vault');
        expect(held?.textContent).toContain('?');
        expect(r.text()).not.toContain('The Vault');
        expect(held?.textContent).not.toContain('Brass Key');
    });

    it('REFMAN-34: at the most hidden setting the held-back obstacle has no card', () => {
        expect(open('found', {}).container.querySelectorAll('.obstacle-card.is-held')).toHaveLength(
            0,
        );
    });
});

describe('a page change (REFMAN-35)', () => {
    /* jsdom has no layout: the scrolling box keeps the position it is given */
    const scrolling = (r: ReturnType<typeof panel>) => {
        let top = 700;
        Object.defineProperty(r.container, 'scrollTop', {
            get: () => top,
            set: (v: number) => {
                top = v;
            },
        });
        r.container.style.overflowY = 'auto';
        return () => top;
    };

    it('REFMAN-35: opens the new page at its top, not where the last one was read to', () => {
        const r = panel('all', { flags: { tower: true } });
        const top = scrolling(r);
        r.click(r.button('Enemies'));
        expect(top()).toBe(0);
    });

    it('REFMAN-35: a tap inside a page does not move the scroll', () => {
        const r = panel('all', { flags: { tower: true } }, 'Enemies');
        const top = scrolling(r);
        r.click(r.button(/^Bat/));
        expect(top()).toBe(700);
    });
});
