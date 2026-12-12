import { describe, expect, it } from 'vitest';
import type { CatalogueMission } from '@gameslate/sdk';
import { createEvaluationContext } from '@gameslate/sdk';
import { render } from '../testing/render.js';
import { packData, state } from '../testing/fixtures.js';
import { MissionList, sectionCount } from './MissionList.js';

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

/* MISSIONS-18 */
it("puts a mission's detail on its own row, not beside the status", () => {
    const s = state({ flags: {} });
    const catalogue = packData({ missions: [{ ...escort, detail: 'Through Greece.' }] }).catalogue;
    const { container } = render(
        <MissionList
            missions={catalogue.missions}
            group="main"
            state={s}
            ctx={createEvaluationContext(catalogue, s)}
            hideDone={false}
            onAsk={noop}
        />,
    );
    const detail = container.querySelector('.goal-item-detail');
    expect(detail?.textContent).toBe('Through Greece.');
    expect(detail?.parentElement?.classList.contains('goal-item')).toBe(true);
});

it('MISSIONS-20: says what a section shares once, under its title, and each mission its own', () => {
    const s = state({ flags: {} });
    const missions = [
        { ...escort, detail: 'Athens.' },
        { ...escort, id: 'scout', title: 'Scout', detail: 'Sparta.', failed: undefined },
        { ...escort, id: 'sail', title: 'Sail', section: 'Crete', failed: undefined },
    ];
    const sections = [{ section: 'Greece', note: 'Each leg ends at a port.' }];
    const catalogue = packData({ missions, missionSections: sections }).catalogue;
    const { container } = render(
        <MissionList
            missions={catalogue.missions}
            sections={catalogue.missionSections}
            group="main"
            state={s}
            ctx={createEvaluationContext(catalogue, s)}
            hideDone={false}
            onAsk={noop}
        />,
    );
    const [greece, crete] = [...container.querySelectorAll('.goal-section')];
    const note = greece?.querySelector('.goal-section-note');
    expect(note?.textContent).toBe('Each leg ends at a port.');
    expect(note?.previousElementSibling?.classList.contains('sec-kicker')).toBe(true);
    expect(
        [...(greece?.querySelectorAll('.goal-item-detail') ?? [])].map(d => d.textContent),
    ).toEqual(['Athens.', 'Sparta.']);
    expect(greece?.textContent?.match(/Each leg ends at a port\./g)).toHaveLength(1);
    expect(crete?.querySelector('.goal-section-note')).toBeNull();
});

/* MISSIONS-19 */
it('counts the whole section when finished missions are hidden', () => {
    const s = state({ flags: { escort_done: true, escort_failed: false, scout_done: false } });
    const missions = [
        escort,
        { ...escort, id: 'scout', title: 'Scout', done: { flag: 'scout_done' }, failed: undefined },
    ];
    const catalogue = packData({ missions }).catalogue;
    const { container } = render(
        <MissionList
            missions={catalogue.missions}
            group="main"
            state={s}
            ctx={createEvaluationContext(catalogue, s)}
            hideDone
            onAsk={noop}
        />,
    );
    expect(container.querySelector('.sec-kicker span:last-child')?.textContent).toBe('1/2');
    expect([...container.querySelectorAll('.goal-item')].map(r => r.textContent)).toEqual([
        expect.stringContaining('Scout'),
    ]);
});

/* MISSIONS-17 */
it("says what a section's count leaves out, quietly", () => {
    const shown = (flags: Record<string, boolean>) => {
        const s = state({ flags });
        const missions = [
            escort,
            { ...escort, id: 'scout', done: { flag: 'scout_done' }, failed: undefined },
        ];
        const catalogue = packData({ missions }).catalogue;
        const { container } = render(
            <MissionList
                missions={catalogue.missions}
                group="main"
                state={s}
                ctx={createEvaluationContext(catalogue, s)}
                hideDone={false}
                onAsk={noop}
            />,
        );
        const kicker = container.querySelector('.sec-kicker > span:last-child');
        return [
            kicker?.className,
            [...(kicker?.children ?? [])].map(c => [c.className, c.textContent]),
            kicker?.textContent,
        ];
    };
    /* "N not tracked" on its own line under the count, as a chapter's (MISSIONS-14) */
    expect(shown({ escort_done: true, escort_failed: false })).toEqual([
        'has-untracked',
        [
            ['count-figure', '1/1'],
            ['is-untracked', '1 not tracked'],
        ],
        '1/11 not tracked',
    ]);
    expect(shown({})).toEqual(['is-untracked', [], 'Not tracked']);
});

describe("a section's count", () => {
    it.each([
        [['done', 'active', 'done'], '2/3', 0],
        [['done', 'unknown', 'active'], '1/2', 1],
        [['unknown', 'unknown'], null, 2],
        [['failed', 'done'], '1/2', 0],
    ] as const)('%j counts %s, %i not tracked', (statuses, count, untracked) => {
        expect(sectionCount([...statuses])).toEqual({ count, untracked });
    });
});
