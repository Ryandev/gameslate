import { spoilerKey, type SpoilerLevel } from '@mabelguide/sdk';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { makeActorPictureSrc, type ActorNotes } from '../notes/actorNotes.js';
import { state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { ActorSection } from './ActorSection.js';

const NOTES: ActorNotes = {
    zombie: {
        name: 'Zombie',
        hp: 10,
        seenWhen: { flag: 'zombie' },
        picture: 'zombie-art',
        /* QUEST-12: the game's record of the rare one had; the common one has none */
        drops: [{ item: 'Bandage' }, { item: 'Ring', hadWhen: { flag: 'zombie_ring' } }],
    },
    bat: { name: 'Bat', hp: 2, seenWhen: { flag: 'bat' }, picture: 'bat-art' },
    ghost: { name: 'Ghost', hp: 5, seenWhen: { flag: 'ghost' } },
    /* the game keeps no record of meeting it */
    boss_part: { name: 'Claw', hp: 99 },
    /* no name: a pin's card only */
    unnamed: { hp: 1 },
};

function section(
    level: SpoilerLevel,
    flags: Record<string, boolean> | null,
    reveals: string[] = [],
) {
    return render(
        underSpoilers(
            <ActorSection
                section={{ id: 'enemies', title: 'Enemies', intro: 'From your game.' }}
                notes={NOTES}
                state={flags ? state({ flags }) : null}
                open
                onToggle={() => undefined}
                pictureSrc={makeActorPictureSrc('g', BUILT, 'webp', undefined)}
            />,
            scopeAt(level, { reveals }),
        ),
    );
}

/* the ghost names no picture; the bat's is built, the zombie's isn't built yet */
const BUILT = new Set(['bat-art', 'ghost-art']);

const names = (r: ReturnType<typeof section>) =>
    [...r.container.querySelectorAll('.guide-entry-title, .actor-tile-name')].map(
        e => e.textContent,
    );
const met = { zombie: true, bat: false };

describe('ActorSection (QUEST-09, QUEST-10)', () => {
    it("QUEST-09: at level 3 lists every named actor in the file's order, the met ticked", () => {
        const r = section('all', met);
        expect(names(r)).toEqual(['Zombie', 'Bat', 'Ghost', 'Claw']);
        /* met the tick, not met the ring, no record read the unknown mark: never a ring */
        expect(r.container.querySelectorAll('[aria-label="Met"]')).toHaveLength(1);
        expect(r.container.querySelectorAll('[aria-label="Not met yet"]')).toHaveLength(1);
        expect(r.container.querySelectorAll('[aria-label="Not tracked"]')).toHaveLength(2);
        /* met over those whose record is read: the ghost's flag isn't, the claw has none */
        expect(r.container.querySelector('.ref-acc-badge')?.textContent).toBe('1/2');
    });

    it('QUEST-09: a tapped actor opens its facts', () => {
        const r = section('all', met);
        r.click(r.button(/^Zombie/));
        expect(r.container.querySelector('.actor-facts')?.textContent).toContain('10');
    });

    it.each<[string, Record<string, boolean> | null, number]>([
        ['had', { ...met, zombie_ring: true }, 1],
        ['not had', { ...met, zombie_ring: false }, 0],
        /* unread is never "not had", and never a tick */
        ['its record unread', met, 0],
        ['before the game state arrives', null, 0],
    ])(
        'QUEST-12: a drop the game records had is ticked on the card Ref opens: %s',
        (_name, flags, ticks) => {
            const r = section('all', flags);
            r.click(r.button(/^Zombie/));
            const drops = [...r.container.querySelectorAll('.actor-drop')];
            expect(drops.map(d => d.textContent?.replace('✓', ''))).toEqual(['Bandage', 'Ring']);
            expect(r.container.querySelectorAll('.actor-drop [aria-label="Had"]')).toHaveLength(
                ticks,
            );
            if (ticks) expect(drops[1]?.querySelector('[aria-label="Had"]')).not.toBeNull();
        },
    );

    it('QUEST-10: at level 2, names only the met, and counts the unmet apart from the untracked (the unread with the unrecorded)', () => {
        const r = section('left', met);
        expect(names(r)).toEqual(['Zombie']);
        const kept = [...r.container.querySelectorAll('.actor-kept')].map(e => e.textContent);
        /* the bat is unmet; the ghost's record isn't read and the claw has none: never "not met" */
        expect(kept).toEqual(['Not met yet: 1', 'Not tracked: 2']);
        expect(r.text()).not.toContain('Bat');
        expect(r.text()).not.toContain('Ghost');
        expect(r.text()).not.toContain('Claw');
        expect(r.container.querySelector('.ref-acc-badge')?.textContent).toBe('1/2');
    });

    it('QUEST-10: before the game state arrives, names none of them and counts none as not met', () => {
        const r = section('left', null);
        expect(names(r)).toEqual([]);
        const kept = [...r.container.querySelectorAll('.actor-kept')].map(e => e.textContent);
        expect(kept).toEqual(['Not tracked: 4']);
        expect(r.container.querySelector('.ref-acc-badge')).toBeNull();
    });

    it('QUEST-10: at level 1, names the met and says there are more, with no number', () => {
        const r = section('found', met);
        expect(names(r)).toEqual(['Zombie']);
        expect(r.text()).toContain('More not met yet');
        expect(r.container.querySelectorAll('.actor-kept')).toHaveLength(0);
        expect(r.container.querySelector('.ref-acc-badge')?.textContent).toBe('1');
    });

    it('QUEST-10: a record that is not read waits for level 3 like one with no record, named there and counted Not tracked below it', () => {
        /* the ghost's flag is absent from the state: its record is not read */
        expect(names(section('all', met))).toContain('Ghost');
        for (const level of ['left', 'found'] as const) {
            const r = section(level, met);
            expect(names(r)).not.toContain('Ghost');
        }
        const kept = [...section('left', met).container.querySelectorAll('.actor-kept')].map(
            e => e.textContent,
        );
        expect(kept).not.toContain('Not met yet: 2');
    });

    it('QUEST-10: the unmet and the untracked wait for level 3', () => {
        expect(names(section('all', met))).toContain('Claw');
        expect(names(section('left', met))).not.toContain('Claw');
    });
});

describe("QUEST-11: an actor's picture", () => {
    const thumbs = (r: ReturnType<typeof section>) =>
        [...r.container.querySelectorAll<HTMLImageElement>('.actor-thumb')].map(i =>
            i.getAttribute('src'),
        );

    it('shows a built picture small before its name, and none for one not built or named', () => {
        const r = section('all', met);
        expect(thumbs(r)).toEqual(['/local-assets/g/actors/bat-art.webp']);
    });

    it('draws it on the card the row opens, and a card without one draws none', () => {
        const r = section('all', met);
        r.click(r.button(/^Bat/));
        const card = r.container.querySelector('.actor-picture');
        expect(card?.getAttribute('src')).toBe('/local-assets/g/actors/bat-art.webp');
        /* the grid's tile keeps its picture while the card shows it large (QUEST-80) */
        expect(thumbs(r)).toEqual(['/local-assets/g/actors/bat-art.webp']);
        r.click(r.button(/^Bat/));
        r.click(r.button(/^Zombie/));
        expect(r.container.querySelector('.actor-picture')).toBeNull();
    });

    it('shows no picture for an actor the list keeps back below level 3', () => {
        /* the bat is unmet at level 2: counted, never drawn */
        const r = section('left', met);
        expect(thumbs(r)).toEqual([]);
        expect(r.container.innerHTML).not.toContain('bat-art');
    });

    it('greys the picture of one not met, as an item not held', () => {
        const r = section('all', met);
        const bat = r.container.querySelector('.actor-entry:has(.actor-thumb)');
        expect(bat?.classList.contains('is-not_done')).toBe(true);
    });

    it('shows the picture of one revealed', () => {
        const r = section('left', met, [spoilerKey.actor('bat')]);
        expect(thumbs(r)).toEqual(['/local-assets/g/actors/bat-art.webp']);
    });
});

/* #143: what Doom's Ref monsters needed of the core */
const DOOM: ActorNotes = {
    imp: {
        name: 'Imp',
        hp: 60,
        picture: 'bat-art',
        where: ['Skills 1-2: E1M1-E1M7', 'Skill 3: E1M1-E1M9'],
        stats: [
            { label: 'Speed', value: 'Usual' },
            { label: 'Speed', value: 'Fast on Nightmare' },
        ],
        drops: [{ item: 'Clip' }],
        tip: 'Stay back and strafe: it throws fireballs but claws when close, and it flinches.',
    },
    demon: { name: 'Demon', hp: 150 },
};

function doom(
    level: SpoilerLevel,
    over: { namesSafe?: boolean; notes?: ActorNotes; flags?: Record<string, boolean> } = {},
) {
    return render(
        underSpoilers(
            <ActorSection
                section={{ id: 'monsters', title: 'Monsters', namesSafe: over.namesSafe }}
                notes={over.notes ?? DOOM}
                state={state({ flags: over.flags ?? {} })}
                open
                onToggle={() => undefined}
                pictureSrc={makeActorPictureSrc('g', BUILT, 'webp', undefined)}
            />,
            scopeAt(level),
        ),
    );
}

describe('QUEST-13: where it is met and how to fight it', () => {
    const lines = (r: ReturnType<typeof doom>) =>
        [...r.container.querySelectorAll('.actor-facts > dt')].map(e => e.textContent);

    it('draws Where first and Tip last, around the labelled lines, repeating a label safely', () => {
        const r = doom('all');
        r.click(r.button(/^Imp/));
        expect(lines(r)).toEqual(['Where', 'HP', 'Speed', 'Speed', 'Drops', 'Tip']);
        const dd = [...r.container.querySelectorAll('.actor-facts > dd')].map(e => e.textContent);
        expect(dd[0]).toBe('Skills 1-2: E1M1-E1M7Skill 3: E1M1-E1M9');
        expect(dd.at(-1)).toContain('Stay back and strafe');
    });

    it('leaves out a Where or Tip the pack gave nothing for', () => {
        const r = doom('all');
        r.click(r.button(/^Demon/));
        expect(lines(r)).toEqual(['HP']);
    });

    it('below level 3 the places are a "?" with a Reveal until revealed, but the tip stays', () => {
        const r = doom('left', { namesSafe: true });
        r.click(r.button(/^Imp/));
        expect(r.container.querySelector('.actor-where.is-unseen')).not.toBeNull();
        expect(r.text()).not.toContain('E1M1');
        expect(r.text()).toContain('Stay back');
    });

    it('shows the places once revealed', () => {
        const r = render(
            underSpoilers(
                <ActorSection
                    section={{ id: 'monsters', title: 'Monsters', namesSafe: true }}
                    notes={DOOM}
                    state={state({ flags: {} })}
                    open
                    onToggle={() => undefined}
                    pictureSrc={makeActorPictureSrc('g', BUILT, 'webp', undefined)}
                />,
                scopeAt('left', { reveals: [spoilerKey.actorWhere('imp')] }),
            ),
        );
        r.click(r.button(/^Imp/));
        expect(r.text()).toContain('E1M1-E1M7');
    });
});

describe('QUEST-14: the names are safe', () => {
    it.each<SpoilerLevel>(['found', 'left'])(
        'names every actor at level %s, with no count kept back',
        level => {
            const r = doom(level, { namesSafe: true });
            expect(names(r)).toEqual(['Imp', 'Demon']);
            expect(r.container.querySelectorAll('.actor-kept')).toHaveLength(0);
            expect(r.text()).not.toContain('More not met yet');
        },
    );

    it('without it the names wait, as QUEST-10 says', () => {
        const r = doom('left');
        expect(names(r)).toEqual([]);
        expect(r.container.querySelector('.actor-kept')?.textContent).toBe('Not tracked: 2');
    });
});

describe('QUEST-15: not tracked is said once, with its mark', () => {
    it('the count carries the unknown mark', () => {
        const r = doom('left');
        expect(r.container.querySelector('.actor-kept [aria-label="Not tracked"]')).not.toBeNull();
    });

    it('no entry with a record: one mark by the title, none on the rows', () => {
        const r = doom('all');
        expect(
            r.container.querySelectorAll('.ref-acc-head [aria-label="Not tracked"]'),
        ).toHaveLength(1);
        expect(r.container.querySelectorAll('.guide-entry-head [aria-label]')).toHaveLength(0);
    });

    it('an entry with a record keeps each row its own mark and the title none', () => {
        const r = section('all', met);
        expect(
            r.container.querySelectorAll('.ref-acc-head [aria-label="Not tracked"]'),
        ).toHaveLength(0);
        expect(r.container.querySelectorAll('.actor-tile-btn [aria-label]').length).toBe(4);
    });
});

describe('QUEST-16: not tracked is not dimmed like not met', () => {
    it('the card of a row draws its picture in the row’s state', () => {
        const noted: ActorNotes = {
            ...NOTES,
            bat: { ...NOTES.bat, name: 'Bat', picture: 'bat-art' },
            wraith: { name: 'Wraith', picture: 'ghost-art' },
        };
        const r = doom('all', { notes: noted, flags: { zombie: true, bat: false } });
        const states = (btn: RegExp) => {
            r.click(r.button(btn));
            const cls = r.container.querySelector('.actor-picture')?.className;
            r.click(r.button(btn));
            return cls;
        };
        expect(states(/^Bat/)).toContain('is-not_done');
        expect(states(/^Wraith/)).toContain('is-untracked');
        expect(states(/^Wraith/)).not.toContain('is-not_done');
    });

    it('the stylesheet dims only not met, and frames the untracked with a dashed border', () => {
        const css = readFileSync(path.resolve(__dirname, '../styles.css'), 'utf8');
        const rule = (sel: string) =>
            css.split('}').find(b => b.includes(sel) && !b.includes(',\n.actor-entry.is-not_done'));
        expect(rule('.actor-entry.is-untracked .actor-thumb')).toContain('dashed');
        expect(rule('.actor-entry.is-untracked .actor-thumb')).not.toContain('opacity');
        expect(rule('.actor-picture.is-not_done')).toContain('opacity');
    });
});

describe('QUEST-17: one open at a time, brought into view', () => {
    it('opening one closes the other and scrolls it into view', () => {
        const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
        const r = doom('all');
        r.click(r.button(/^Imp/));
        expect(scroll).toHaveBeenCalledTimes(1);
        r.click(r.button(/^Demon/));
        expect(scroll).toHaveBeenCalledTimes(2);
        expect(r.container.querySelectorAll('.actor-entry.is-open')).toHaveLength(1);
        expect(r.container.querySelector('.actor-entry.is-open')?.textContent).toContain('Demon');
        scroll.mockRestore();
    });
});
