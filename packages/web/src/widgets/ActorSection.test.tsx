import type { SpoilerLevel } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import type { ActorNotes } from '../actorNotes.js';
import { state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { ActorSection } from './ActorSection.js';

const NOTES: ActorNotes = {
    zombie: { name: 'Zombie', hp: 10, seenWhen: { flag: 'zombie' } },
    bat: { name: 'Bat', hp: 2, seenWhen: { flag: 'bat' } },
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
            />,
            scopeAt(level, { reveals }),
        ),
    );
}

const names = (r: ReturnType<typeof section>) =>
    [...r.container.querySelectorAll('.guide-entry-title')].map(e => e.textContent);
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

    it('QUEST-10: at level 2, names the met and the unread, and counts the unmet apart from the untracked', () => {
        const r = section('left', met);
        expect(names(r)).toEqual(['Zombie', 'Ghost']);
        const kept = [...r.container.querySelectorAll('.actor-kept')].map(e => e.textContent);
        /* the bat is unmet; the claw has no record, so it's never counted as not met */
        expect(kept).toEqual(['Not met yet: 1', 'Not tracked: 1']);
        expect(r.text()).not.toContain('Bat');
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
        expect(names(r)).toEqual(['Zombie', 'Ghost']);
        expect(r.text()).toContain('More not met yet');
        expect(r.container.querySelectorAll('.actor-kept')).toHaveLength(0);
        expect(r.container.querySelector('.ref-acc-badge')?.textContent).toBe('1');
    });

    it('QUEST-10: the unmet and the untracked wait for level 3', () => {
        expect(names(section('all', met))).toContain('Claw');
        expect(names(section('left', met))).not.toContain('Claw');
    });
});
