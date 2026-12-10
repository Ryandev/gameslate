import { describe, expect, it } from 'vitest';
import type { CatalogueMission } from '@gameslate/sdk';
import { createEvaluationContext } from '@gameslate/sdk';
import { render } from '../testing/render.js';
import { packData, state } from '../testing/fixtures.js';
import { MissionList } from './MissionList.js';

const noop = () => undefined;

const escort: CatalogueMission = {
    id: 'escort',
    title: 'Escort the convoy',
    group: 'main',
    section: 'Greece',
    done: { flag: 'escort_done' },
    failed: { flag: 'escort_failed' },
    ask: 'How do I escort the convoy?',
};

function renderMissions(flags: Record<string, boolean>, hideDone = false) {
    const s = state({ flags });
    const catalogue = packData({ missions: [escort] }).catalogue;
    return render(
        <MissionList
            missions={catalogue.missions}
            group="main"
            state={s}
            ctx={createEvaluationContext(catalogue, s)}
            hideDone={hideDone}
            onAsk={noop}
        />,
    );
}

/* what the status says: a word, or a mark's spoken label (Done is a tick) */
const tag = (container: HTMLElement) => {
    const el = container.querySelector('.goal-item-right span');
    return el?.getAttribute('aria-label') ?? el?.textContent;
};

describe('MissionList', () => {
    it.each([
        [
            'Failed when its failed condition holds',
            { escort_done: false, escort_failed: true },
            'Failed',
        ],
        [
            'Done (a tick) over failed when both hold',
            { escort_done: true, escort_failed: true },
            'Done',
        ],
        /* MISSIONS-09: an open mission has no word, its missing tick says it */
        [
            'MISSIONS-09: no tag when neither holds',
            { escort_done: false, escort_failed: false },
            undefined,
        ],
        ['Not tracked when failure is unread', { escort_done: false }, 'Not tracked'],
    ])('tags a mission %s', (_name, flags, expected) => {
        expect(tag(renderMissions(flags).container)).toBe(expected);
    });

    it('keeps a failed mission on the list when done ones are hidden, and out of the done count', () => {
        const r = renderMissions({ escort_done: false, escort_failed: true }, true);
        expect(r.text()).toContain('Escort the convoy');
        expect(r.text()).toContain('0/1');
        expect(r.button('Ask Guide')).toBeDefined();
    });

    it('MISSIONS-11: each section is one card, its title and its rows inside it', () => {
        const { container } = renderMissions({});
        const card = container.querySelector('.goal-section');
        expect(card?.querySelector('.sec-kicker')?.textContent).toMatch(/Greece/);
        expect(card?.querySelectorAll('.goal-item')).toHaveLength(1);
    });
});
