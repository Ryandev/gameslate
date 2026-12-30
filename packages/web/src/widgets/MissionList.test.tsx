import type { SpoilerLevel } from '@mabelguide/sdk';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { describe, expect, it } from 'vitest';
import type { CatalogueMission } from '@mabelguide/sdk';
import { createEvaluationContext } from '@mabelguide/sdk';
import { render, spokenText } from '../testing/render.js';
import { packData, state } from '../testing/fixtures.js';
import type { GuideContext } from '../prompt/guide-context.js';
import { stubGuide } from '../testing/guide.js';
import { MissionList, TimelineList, sectionCount } from './MissionList.js';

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
            guide={stubGuide()}
        />,
    );
}

/* what the status says: a word, or a mark's spoken label (Done is a tick) */
const tag = (container: HTMLElement) => {
    const el = container.querySelector('.goal-item-right span');
    return el ? spokenText(el) : undefined;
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
            '[Done]',
        ],
        /* MISSIONS-09: an open mission has no word, its missing tick says it */
        [
            'MISSIONS-09: no tag when neither holds',
            { escort_done: false, escort_failed: false },
            undefined,
        ],
        /* MISSIONS-06, ITEMS-30: the unknown mark, never the words */
        ['Not tracked when failure is unread', { escort_done: false }, '[Not tracked]'],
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
            guide={stubGuide()}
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
            guide={stubGuide()}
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
            guide={stubGuide()}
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
                guide={stubGuide()}
            />,
        );
        const kicker = container.querySelector('.sec-kicker > span:last-child');
        return [
            kicker?.className,
            [...(kicker?.children ?? [])].map(c => [c.getAttribute('class') ?? '', spokenText(c)]),
            kicker ? spokenText(kicker) : undefined,
        ];
    };
    /* "N" and the unknown mark on its own line under the count, as a chapter's (MISSIONS-14),
     * never the words (MISSIONS-06) */
    expect(shown({ escort_done: true, escort_failed: false })).toEqual([
        'has-untracked',
        [
            ['count-figure', '1/1'],
            ['is-untracked', ', 1 [Not tracked]'],
        ],
        /* a screen reader hears a pause, not "1/11": the line break is only drawn */
        '1/1, 1 [Not tracked]',
    ]);
    expect(shown({})).toEqual(['unknown-mark is-untracked', [['', '']], '[Not tracked]']);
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

/* MISSIONS-21, SPOILERS-10: level 1 ("Only what I've found") keeps quests not reached back. Each
 * quest has one lasting sign, a step (<id>_s); a quest with none declared can't be known not
 * reached. */
describe('SPOILERS-10: quests not reached yet', () => {
    const quest = (id: string, extra: Partial<CatalogueMission> = {}): CatalogueMission => ({
        id,
        title: `Quest ${id}`,
        group: 'main',
        section: 'Greece',
        done: { flag: id },
        steps: [{ id: 's', label: 'Step', done: { flag: `${id}_s` } }],
        ...extra,
    });
    const show = (
        missions: CatalogueMission[],
        flags: Record<string, boolean>,
        opts: { level?: SpoilerLevel; hideDone?: boolean; reveals?: string[] } = {},
    ) => {
        const s = state({ flags, locationId: 'athens' });
        const catalogue = packData({ missions }).catalogue;
        const { container } = render(
            underSpoilers(
                <MissionList
                    missions={catalogue.missions}
                    group="main"
                    state={s}
                    ctx={createEvaluationContext(catalogue, s)}
                    hideDone={opts.hideDone ?? false}
                    onAsk={noop}
                    guide={stubGuide()}
                />,
                scopeAt(opts.level ?? 'found', {
                    catalogue,
                    state: s,
                    reveals: opts.reveals ?? [],
                }),
            ),
        );
        return {
            rows: [
                ...container.querySelectorAll('.goal-item > .goal-item-main > span:first-child'),
            ].map(r => r.textContent),
            hidden: [...container.querySelectorAll('.goal-ahead-note')].map(n => n.textContent),
            /* the notes with each picture said by its name */
            notes: [...container.querySelectorAll('.goal-ahead-note')].map(spokenText),
            counts: [...container.querySelectorAll('.sec-kicker > span:nth-child(2)')].map(
                k => k.textContent,
            ),
            sections: container.querySelectorAll('.goal-section').length,
            unseen: [...container.querySelectorAll('[data-unseen]')].map(u =>
                u.getAttribute('data-unseen'),
            ),
            text: container.textContent ?? '',
        };
    };
    /* a done, b started, c not started, d locked (its open rule unmet), e failed */
    const greece = [
        quest('a'),
        quest('b'),
        quest('c'),
        quest('d', { availableWhen: { flag: 'open_d' } }),
        quest('e', { failed: { flag: 'e_failed' } }),
    ];
    const flags = {
        a: true,
        b: false,
        b_s: true,
        c: false,
        c_s: false,
        d: false,
        d_s: false,
        open_d: false,
        e: false,
        e_s: false,
        e_failed: true,
    };

    it('keeps the done, failed and reached quests, and counts the rest, locked ones too, unnamed', () => {
        const r = show([...greece, quest('f')], { ...flags, f: false, f_s: false });
        expect(r.rows).toEqual(['Quest a', 'Quest b', 'Quest e']);
        expect(r.hidden).toEqual(['3 more not reached yet']);
        expect(r.text).not.toContain('Quest c');
        expect(r.text).not.toContain('Quest d');
        expect(r.text).not.toContain('Quest f');
    });

    it('lists the open quests with the option off, and counts no locked one', () => {
        const off = { level: 'all' as const };
        expect(show(greece, { ...flags, open_d: true }, off).rows).toEqual([
            'Quest a',
            'Quest b',
            'Quest c',
            'Quest d',
            'Quest e',
        ]);
        const locked = show(greece, flags, off);
        expect(locked.rows).toEqual(['Quest a', 'Quest b', 'Quest c', 'Quest e']);
        expect(locked.hidden).toEqual([]);
    });

    it('says one quest in the singular', () => {
        expect(show(greece, { ...flags, open_d: true, d_s: true }).hidden).toEqual([
            '1 more not reached yet',
        ]);
    });

    it("never hides a quest whose state or reach isn't read, or that declares no sign", () => {
        /* c's step is unread, d's open rule is unread, g declares no sign */
        const r = show([...greece, quest('g', { steps: undefined })], {
            a: true,
            b: false,
            b_s: true,
            c: false,
            d: false,
            d_s: false,
            e: false,
            e_failed: true,
            g: false,
        });
        expect(r.rows).toEqual(['Quest a', 'Quest b', 'Quest c', 'Quest d', 'Quest e', 'Quest g']);
        expect(r.hidden).toEqual([]);
    });

    /* regression: a gated quest whose reach isn't read was counted as not reached */
    it("SPOILERS-22: counts a kept-back quest whose reach isn't read apart, by the unknown mark", () => {
        const gated = (id: string) => quest(id, { revealWhen: { flag: `${id}_seen` } });
        const unread = { a: true, b: false, b_s: true, c: false, c_s: false, g: false };
        const r = show([quest('a'), quest('b'), quest('c'), gated('g')], unread);
        expect(r.rows).toEqual(['Quest a', 'Quest b']);
        expect(r.text).not.toContain('Quest g');
        expect(r.notes).toEqual(['1 more not reached yet · 1 [Not tracked]']);
        /* none known not reached: the mark alone */
        expect(show([quest('a'), gated('g')], { a: true, g: false }).notes).toEqual([
            '1 [Not tracked]',
        ]);
    });

    /* mabelguide-gamecube 2318b9d: a shared counter read the Master Sword quest reached at one
     * pearl. Progress above nought is a sign of reach; the build skill's fix is the quest's real
     * start as its availableWhen, which this holds. */
    it('SPOILERS-23: a quest whose progress counter has begun is kept back while its availableWhen is unmet', () => {
        const sword = quest('m', {
            steps: undefined,
            progress: { counter: 'pearls', target: 3 },
            revealWhen: { flag: 'm_seen' },
        });
        const show2 = (available: boolean) => {
            const s = state({
                counters: { pearls: 1 },
                flags: { m: false, m_seen: false, open_m: available },
            });
            const missions = [{ ...sword, availableWhen: { flag: 'open_m' } }];
            const catalogue = packData({ missions }).catalogue;
            return render(
                underSpoilers(
                    <MissionList
                        missions={catalogue.missions}
                        group="main"
                        state={s}
                        ctx={createEvaluationContext(catalogue, s)}
                        hideDone={false}
                        onAsk={noop}
                        guide={stubGuide()}
                    />,
                    scopeAt('left', { catalogue, state: s }),
                ),
            ).text();
        };
        expect(show2(false)).not.toContain('Quest m');
        /* once it opens, progress counts as reached: drawn by name */
        expect(show2(true)).toContain('Quest m');
    });

    it('keeps the section, its count and the line when nothing in it is known to be reached', () => {
        const r = show([quest('c'), quest('h')], { c: false, c_s: false, h: false, h_s: false });
        expect(r.sections).toBe(1);
        expect(r.rows).toEqual([]);
        expect(r.counts).toEqual(['0/2']);
        expect(r.hidden).toEqual(['2 more not reached yet']);
    });

    it('keeps a section whose quests are all locked, as its line alone', () => {
        const r = show([quest('d', { availableWhen: { flag: 'open_d' } })], flags);
        expect(r.sections).toBe(1);
        expect(r.counts).toEqual([]);
        expect(r.hidden).toEqual(['1 more not reached yet']);
        expect(
            show([quest('d', { availableWhen: { flag: 'open_d' } })], flags, { level: 'all' })
                .sections,
        ).toBe(0);
    });

    it('counts the whole section, and hides finished quests as well when asked (MISSIONS-19)', () => {
        const r = show(greece, flags, { hideDone: true });
        expect(r.counts).toEqual(['1/4']);
        expect(r.rows).toEqual(['Quest b', 'Quest e']);
        expect(r.hidden).toEqual(['2 more not reached yet']);
        /* a section left with nothing reached nor hidden is gone */
        expect(show([quest('a')], { a: true }, { hideDone: true }).sections).toBe(0);
    });

    it('level 2 names a quest not reached when its title names nothing unseen, and a "?" when its pack\'s reveal doesn\'t hold', () => {
        const veiled = quest('f', { revealWhen: { flag: 'f_seen' } });
        const r = show(
            [...greece, veiled],
            { ...flags, f: false, f_s: false, f_seen: false },
            {
                level: 'left',
            },
        );
        expect(r.rows).toEqual(['Quest a', 'Quest b', 'Quest c', 'Quest e']);
        expect(r.unseen).toEqual(['mission:f']);
        expect(r.text).not.toContain('Quest f');
        /* SPOILERS-13: revealed, it's drawn */
        const shown = show(
            [...greece, veiled],
            { ...flags, f: false, f_s: false, f_seen: false },
            {
                level: 'left',
                reveals: ['mission:f'],
            },
        );
        expect(shown.rows).toContain('Quest f');
        expect(shown.unseen).toEqual([]);
    });
});

/* the maintainer, 2026-12-17 ("1, hide both until the pearls"): Wind Waker's "Tower of the Gods"
 * heading waits for the pearls, at levels 1 and 2 with nothing counted in its place */
describe('SPOILERS-29: a section kept back by its own reveal', () => {
    const quest = (id: string, section: string, extra: Partial<CatalogueMission> = {}) => ({
        id,
        title: `Quest ${id}`,
        group: 'main' as const,
        section,
        done: { flag: id },
        steps: [{ id: 's', label: 'Step', done: { flag: `${id}_s` } }],
        ...extra,
    });
    /* the tower's quest is reached and one ahead, so either would draw a row or a count */
    const missions = [
        quest('sword', 'Tower of the Gods'),
        quest('bell', 'Tower of the Gods'),
        quest('pearl', 'Pearls'),
    ];
    const show = (
        level: SpoilerLevel,
        pearls: boolean | undefined,
        /* null: the section gives no note */
        note: string | null = 'Ring the bell.',
    ) => {
        const s = state({
            flags: {
                sword: false,
                sword_s: true,
                bell: false,
                bell_s: false,
                pearl: false,
                pearl_s: true,
                ...(pearls === undefined ? {} : { pearls }),
            },
        });
        const sections = [
            {
                section: 'Tower of the Gods',
                ...(note === null ? {} : { note }),
                revealWhen: { flag: 'pearls' },
            },
        ];
        const catalogue = packData({ missions, missionSections: sections }).catalogue;
        const { container } = render(
            underSpoilers(
                <MissionList
                    missions={catalogue.missions}
                    group="main"
                    state={s}
                    ctx={createEvaluationContext(catalogue, s)}
                    hideDone={false}
                    onAsk={noop}
                    sections={catalogue.missionSections}
                    guide={stubGuide()}
                />,
                scopeAt(level, { catalogue, state: s }),
            ),
        );
        return {
            sections: [
                ...container.querySelectorAll('.goal-section .sec-kicker > span:first-child'),
            ].map(k => k.textContent),
            text: container.textContent ?? '',
            notes: container.querySelectorAll('.goal-section-note').length,
        };
    };

    it.each<[SpoilerLevel, boolean | undefined]>([
        ['found', false],
        ['left', false],
        /* not read is not "holds" */
        ['left', undefined],
    ])('level %s, pearls %s: no heading, note, quest or count of it', (level, pearls) => {
        const r = show(level, pearls);
        expect(r.sections).toEqual(['Pearls']);
        expect(r.text).not.toContain('Tower of the Gods');
        expect(r.text).not.toContain('Ring the bell');
        expect(r.text).not.toContain('Quest sword');
        /* the Pearls section's quest is reached: nothing is kept back there to count */
        expect(r.text).not.toContain('not reached yet');
    });

    it.each<SpoilerLevel>(['found', 'left'])('level %s, pearls held: drawn by its rules', level => {
        const r = show(level, true);
        expect(r.sections).toEqual(['Tower of the Gods', 'Pearls']);
        expect(r.text).toContain('Ring the bell.');
        expect(r.text).toContain('Quest sword');
    });

    it('a section with a reveal and no note draws no empty note once shown', () => {
        const r = show('left', true, null);
        expect(r.sections).toEqual(['Tower of the Gods', 'Pearls']);
        expect(r.notes).toBe(0);
    });

    it('level 3 draws it before the pearls', () => {
        const r = show('all', false);
        expect(r.sections).toEqual(['Tower of the Gods', 'Pearls']);
        expect(r.text).toContain('Quest bell');
    });
});

describe('MISSIONS-34: hiding the done entries of a timeline', () => {
    const entry = (id: string, status: 'done' | 'partial' | 'missed' | 'now') => ({
        id,
        title: `Level ${id}`,
        when: 'w',
        status,
    });
    const draw = (statuses: Array<'done' | 'partial' | 'missed' | 'now'>, hideDone: boolean) =>
        render(
            <TimelineList
                timeline={{
                    id: 't',
                    title: 'Levels',
                    entries: statuses.map((s, i) => entry(String(i), s)),
                }}
                onAsk={noop}
                hideDone={hideDone}
            />,
        ).container;
    const titles = (c: HTMLElement) =>
        [...c.querySelectorAll('.goal-item-main > span:first-child')].map(n => n.textContent);

    it('keeps every entry while the option is off', () => {
        expect(titles(draw(['done', 'partial'], false))).toEqual(['Level 0', 'Level 1']);
    });

    it('leaves out done entries only: more to get, missed and open ones stay', () => {
        expect(titles(draw(['done', 'partial', 'missed', 'now', 'done'], true))).toEqual([
            'Level 1',
            'Level 2',
            'Level 3',
        ]);
    });

    it('draws nothing, heading included, for a timeline that had no entry to start with', () => {
        const c = draw([], true);
        expect(c.textContent).toBe('');
        expect(c.querySelector('.sec-kicker')).toBeNull();
        expect(draw([], false).querySelector('.sec-kicker')).not.toBeNull();
    });

    it('draws nothing, heading included, when no entry is left', () => {
        const c = draw(['done', 'done'], true);
        expect(c.textContent).toBe('');
        expect(c.querySelector('.sec-kicker')).toBeNull();
    });
});

describe('MISSIONS-31: a timeline entry finished with more to get', () => {
    const draw = (status: 'partial' | 'done') =>
        render(
            <TimelineList
                timeline={{
                    id: 't',
                    title: 'Levels',
                    entries: [
                        {
                            id: 'e',
                            title: 'MAP07',
                            when: 'Best 20/30 kills',
                            status,
                            ask: 'What is left on MAP07?',
                        },
                    ],
                }}
                onAsk={noop}
            />,
        ).container;

    it('reads "More to get" in the open pill style, never the muted missed one', () => {
        const badge = draw('partial').querySelector('.bomber-badge');
        expect(badge?.textContent).toBe('More to get');
        expect(badge?.classList.contains('is-soon-pill')).toBe(true);
        expect(badge?.classList.contains('is-muted-pill')).toBe(false);
    });

    it('keeps Ask Guide, which only a done entry loses', () => {
        expect(draw('partial').querySelector('.bomber-ask-btn')).not.toBeNull();
        expect(draw('done').querySelector('.bomber-ask-btn')).toBeNull();
    });
});

describe('MISSIONS-40: a mission of many steps counts its steps and marks the next', () => {
    const trade: CatalogueMission = {
        id: 'trade',
        title: 'Biggoron trade',
        group: 'side',
        done: { flag: 'trade_done' },
        steps: ['a', 'b', 'c', 'd'].map(id => ({
            id,
            label: `Step ${id}`,
            done: { flag: `trade_${id}` },
        })),
    };
    const own = { ...trade, progress: { counter: 'trade', target: 15 } };
    /* every flag is read: a step missing from `flags` is one the game can't answer */
    const FLAGS = {
        trade_done: false,
        trade_a: false,
        trade_b: false,
        trade_c: false,
        trade_d: false,
    };
    const draw = (
        mission: CatalogueMission,
        flags: Record<string, boolean>,
        over: { section?: string; guide?: GuideContext } = {},
    ) => {
        const s = state({ flags: { ...FLAGS, ...flags }, counters: { trade: 7 } });
        const m = over.section ? { ...mission, section: over.section } : mission;
        const catalogue = packData({ missions: [m] }).catalogue;
        return render(
            <MissionList
                missions={catalogue.missions}
                group="side"
                state={s}
                ctx={createEvaluationContext(catalogue, s)}
                hideDone={false}
                onAsk={noop}
                guide={over.guide ?? stubGuide()}
            />,
        );
    };
    const pill = (c: HTMLElement) => c.querySelector('.goal-prog-pill')?.textContent;

    it('reads the steps done over the steps listed where the mission has no counter of its own', () => {
        expect(pill(draw(trade, { trade_a: true, trade_b: true }).container)).toBe('2/4');
    });

    it("keeps the mission's own progress counter where it has one, whatever its steps say", () => {
        expect(pill(draw(own, { trade_a: true, trade_b: true }).container)).toBe('7/15');
    });

    it('marks the first step not done as Next, and only it, once one step is done', () => {
        const { container } = draw(trade, { trade_a: true, trade_b: true });
        const marked = container.querySelectorAll('.mission-steps li[aria-current="step"]');
        expect([...marked].map(li => li.textContent)).toEqual(['Step cNext']);
    });

    it('marks no step as Next while nothing is done yet (the page has one Next of its own)', () => {
        const { container } = draw(trade, {});
        expect(container.querySelector('[aria-current="step"]')).toBeNull();
        expect(container.querySelector('.mission-step-next')).toBeNull();
    });

    it('a step the game cannot answer: no steps count, and no Next at or after it', () => {
        /* step c is unread: b is done, d is not, and neither is a Next */
        const s = state({
            flags: { trade_done: false, trade_a: true, trade_b: true, trade_d: false },
        });
        const catalogue = packData({ missions: [trade] }).catalogue;
        const { container } = render(
            <MissionList
                missions={catalogue.missions}
                group="side"
                state={s}
                ctx={createEvaluationContext(catalogue, s)}
                hideDone={false}
                onAsk={noop}
                guide={stubGuide()}
            />,
        );
        expect(pill(container)).toBeUndefined();
        expect(container.querySelector('.mission-step-next')).toBeNull();
        expect(container.querySelectorAll('.mission-steps li.is-done')).toHaveLength(2);
    });

    it('a Next before the first unread step is kept, but the count is not drawn', () => {
        const s = state({ flags: { trade_done: false, trade_a: true, trade_b: false } });
        const catalogue = packData({ missions: [trade] }).catalogue;
        const { container } = render(
            <MissionList
                missions={catalogue.missions}
                group="side"
                state={s}
                ctx={createEvaluationContext(catalogue, s)}
                hideDone={false}
                onAsk={noop}
                guide={stubGuide()}
            />,
        );
        const marked = container.querySelectorAll('.mission-steps li[aria-current="step"]');
        expect([...marked].map(li => li.textContent)).toEqual(['Step bNext']);
        expect(pill(container)).toBeUndefined();
    });

    it('marks no step when every step is done, and none can be a Next', () => {
        const all = draw(trade, { trade_a: true, trade_b: true, trade_c: true, trade_d: true });
        expect(all.container.querySelector('[aria-current="step"]')).toBeNull();
    });

    it('MISSIONS-65: a failed mission marks no step Next, keeps its done steps struck, and has no Show on map', () => {
        const failing: CatalogueMission = {
            ...trade,
            failed: { flag: 'trade_failed' },
            pins: [{ pinId: 'trade-pin', locationId: 'inn' }],
        };
        const guide = stubGuide({ otherArea: () => () => undefined });
        /* the control: the same pin on a mission not failed does draw the button */
        const live = draw(failing, { trade_a: true, trade_failed: false }, { guide });
        expect(live.container.textContent).toContain('Show on map');
        const { container } = draw(
            failing,
            { trade_a: true, trade_b: true, trade_failed: true },
            { guide },
        );
        expect(container.textContent).toContain('Failed');
        expect(container.querySelectorAll('.mission-steps li')).toHaveLength(4);
        expect(container.querySelector('[aria-current="step"]')).toBeNull();
        expect(container.querySelector('.mission-step-next')).toBeNull();
        expect(container.textContent).not.toContain('Next');
        expect(container.querySelectorAll('.mission-steps li.is-done')).toHaveLength(2);
        expect(container.textContent).not.toContain('Show on map');
    });

    it('MISSIONS-65: the same mission, not failed, still marks its Next step', () => {
        const live = { ...trade, failed: { flag: 'trade_failed' } };
        const { container } = draw(live, { trade_a: true, trade_b: true, trade_failed: false });
        const marked = container.querySelectorAll('.mission-steps li[aria-current="step"]');
        expect([...marked].map(li => li.textContent)).toEqual(['Step cNext']);
    });

    it('a section of several quests still draws its count', () => {
        const s = state({ flags: FLAGS });
        const two = [
            { ...trade, section: 'Quests' },
            { ...trade, id: 'other', title: 'Other', section: 'Quests' },
        ];
        const catalogue = packData({ missions: two }).catalogue;
        const { container } = render(
            <MissionList
                missions={catalogue.missions}
                group="side"
                state={s}
                ctx={createEvaluationContext(catalogue, s)}
                hideDone={false}
                onAsk={noop}
                guide={stubGuide()}
            />,
        );
        expect(container.querySelector('.sec-kicker')?.textContent).toContain('0/2');
    });
});

describe('MISSIONS-51: Clear times has a small picture beside each time', () => {
    const entries = [
        {
            id: 'a',
            title: 'Dracula',
            when: '1:02',
            status: 'done' as const,
            shows: [{ actor: 'drac' }],
        },
        {
            id: 'b',
            title: 'Slogra',
            when: '',
            status: 'later' as const,
            shows: [{ actor: 'slog' }],
        },
        { id: 'c', title: 'Gaibon', when: '2:10', status: 'done' as const },
    ];
    const draw = (guide: Partial<GuideContext> | undefined) =>
        render(
            <TimelineList
                timeline={{ id: 't', title: 'Clear times', entries }}
                onAsk={noop}
                guide={guide && stubGuide(guide)}
            />,
        ).container;
    const pictures = (c: HTMLElement) =>
        [...c.querySelectorAll('.goal-item')].map(
            e => e.querySelector('.step-pic.is-time img')?.getAttribute('src') ?? null,
        );

    it('MISSIONS-51: an entry with a time and a `shows` has its picture, one without either has none', () => {
        const c = draw({
            showPictures: shows => shows.map(s => `/pic/${Object.values(s)[0]}.png`),
        });
        expect(pictures(c)).toEqual(['/pic/drac.png', null, null]);
    });

    it('MISSIONS-51: with no picture built, or a guide that draws none, the row is as before', () => {
        expect(pictures(draw({ showPictures: () => [] }))).toEqual([null, null, null]);
        expect(pictures(draw(undefined))).toEqual([null, null, null]);
    });
});

describe('SPOILERS-84: Missions on the title, where no save is read', () => {
    const missions: CatalogueMission[] = ['a', 'b'].map(id => ({
        id,
        title: `Quest ${id}`,
        group: 'main',
        done: { flag: id },
    }));
    const on = (phase: 'title' | 'in_stage', level: SpoilerLevel) => {
        const s = state({ phase, flags: {} });
        const catalogue = packData({ missions }).catalogue;
        return render(
            underSpoilers(
                <MissionList
                    missions={catalogue.missions}
                    group="main"
                    state={s}
                    ctx={createEvaluationContext(catalogue, s)}
                    hideDone={false}
                    onAsk={noop}
                    guide={stubGuide()}
                />,
                scopeAt(level, { catalogue, state: s }),
            ),
        );
    };
    it('names no quest at level 2 or 1 and says none is missing', () => {
        for (const level of ['left', 'found'] as const) {
            const r = on('title', level);
            expect(r.text()).not.toContain('Quest a');
            expect(r.text()).not.toMatch(/not reached yet/);
        }
        expect(on('title', 'left').container.querySelectorAll('[data-unseen]')).toHaveLength(2);
    });
    it('names them at Everything, and in play where they are unread', () => {
        expect(on('title', 'all').text()).toContain('Quest a');
        expect(on('in_stage', 'left').text()).toContain('Quest a');
    });
});
