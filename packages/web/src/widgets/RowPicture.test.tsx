import type { CatalogueMission, RowPin, SpoilerLevel, TimelineView } from '@gameslate/sdk';
import { createEvaluationContext } from '@gameslate/sdk';
import { describe, expect, it, vi } from 'vitest';
import type { GuideContext } from '../prompt/guide-context.js';
import { packData, state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { MissionList, TimelineList } from './MissionList.js';

const noop = () => undefined;
const PIN: RowPin = { pinId: 'cook', locationId: 'inn' };
const quest = (id: string, over: Partial<CatalogueMission> = {}): CatalogueMission => ({
    id,
    title: `Quest ${id}`,
    group: 'side',
    done: { flag: `${id}_done` },
    ...over,
});

/* every picture asked for is recorded: a "?" row's must not even be */
function pictures(built = true) {
    const showPictures = vi.fn<NonNullable<GuideContext['showPictures']>>(shows =>
        built ? shows.map(s => `/pic/${Object.values(s)[0]}.png`) : [],
    );
    const pinPlace = vi.fn<NonNullable<GuideContext['pinPlace']>>(pin => ({
        url: `/map/${pin.locationId}-${pin.pinId}.png`,
        at: { fu: 0.5, fv: 0.5 },
    }));
    const labels: Record<string, string> = { lamp: 'Silver Lamp' };
    const guide = stubGuide({ showPictures, pinPlace, itemLabel: id => labels[id] ?? id });
    return { showPictures, pinPlace, guide };
}

const rowsOf = (c: HTMLElement) =>
    [...c.querySelectorAll('.goal-item')].map(row => {
        const pic = row.querySelector('.step-pic');
        if (!pic) return row.classList.contains('unseen-row') ? '?' : 'none';
        return pic.querySelector('img')?.getAttribute('src') ?? 'space';
    });

interface Setting {
    level?: SpoilerLevel;
    flags?: Record<string, boolean>;
    guide?: GuideContext;
    visited?: string[];
    reveals?: string[];
}
function list(missions: CatalogueMission[], p: Setting = {}) {
    const s = state({ flags: p.flags ?? {}, inventory: [], locationId: 'gate' });
    const { catalogue } = packData({
        missions,
        items: [{ id: 'lamp', label: 'Silver Lamp', category: 'gear' }],
    });
    return render(
        underSpoilers(
            <MissionList
                missions={catalogue.missions}
                group="side"
                state={s}
                ctx={createEvaluationContext(catalogue, s)}
                hideDone={false}
                onAsk={noop}
                guide={p.guide ?? pictures().guide}
            />,
            scopeAt(p.level ?? 'all', {
                state: s,
                catalogue,
                visited: p.visited ?? [],
                reveals: p.reveals ?? [],
            }),
        ),
    ).container;
}

describe('MISSIONS-59: a mission row has its picture', () => {
    it('MISSIONS-59: what it shows, done or not, before its title', () => {
        const missions = [
            quest('a', { shows: [{ actor: 'cook' }] }),
            quest('b', { shows: [{ icon: 'egg' }] }),
        ];
        const c = list(missions, { flags: { a_done: false, b_done: true } });
        expect(rowsOf(c)).toEqual(['/pic/cook.png', '/pic/egg.png']);
        expect(c.querySelector('.goal-item')?.firstElementChild?.className).toContain('is-mini');
    });

    it('MISSIONS-59: with none given, or none built, the map around the pin Show on map opens', () => {
        const pins = [{ ...PIN, pinId: 'king', when: { flag: 'egg' } }, PIN];
        const missions = [quest('a', { pins }), quest('b', { pins, shows: [{ actor: 'ghost' }] })];
        const flags = { a_done: false, b_done: false, egg: false };
        const guide = pictures(false).guide;
        expect(rowsOf(list(missions, { flags, guide }))).toEqual([
            '/map/inn-cook.png',
            '/map/inn-cook.png',
        ]);
        expect(rowsOf(list(missions, { flags: { ...flags, egg: true }, guide }))[0]).toBe(
            '/map/inn-king.png',
        );
    });

    it('MISSIONS-59: a done quest keeps the furthest of its pins, whatever its conditions read', () => {
        const pins = [{ ...PIN, pinId: 'king', when: { flag: 'egg' } }, PIN];
        const c = list([quest('a', { pins })], { flags: { a_done: true, egg: false } });
        expect(rowsOf(c)).toEqual(['/map/inn-king.png']);
    });

    it('MISSIONS-59: a failed or unread quest has no map piece, and one with neither no frame', () => {
        const missions = [
            quest('a', { pins: [PIN], failed: { flag: 'lost' } }),
            quest('b', { pins: [PIN] }),
            quest('c'),
        ];
        /* b_done isn't in the save's flags: not read */
        const c = list(missions, { flags: { a_done: false, lost: true, c_done: false } });
        expect(rowsOf(c)).toEqual(['none', 'none', 'none']);
        expect(c.querySelector('.has-pics')).toBeNull();
    });
});

describe('MISSIONS-60: the rows of a list line up', () => {
    it('MISSIONS-60: once one has a picture the others keep its space, section by section', () => {
        const missions = [
            quest('a', { section: 'One', shows: [{ icon: 'egg' }] }),
            quest('b', { section: 'One' }),
            quest('c', { section: 'Two' }),
        ];
        const c = list(missions, { flags: { a_done: false, b_done: false, c_done: false } });
        expect(rowsOf(c)).toEqual(['/pic/egg.png', 'space', 'none']);
        expect(c.querySelectorAll('.goal-list.has-pics').length).toBe(1);
    });
});

describe('MISSIONS-61: a picture shows no more than its row at that level', () => {
    /* one done, one the pack holds back */
    const missions = [
        quest('a', { shows: [{ icon: 'egg' }] }),
        quest('b', { shows: [{ actor: 'king' }], pins: [PIN], revealWhen: { flag: 'met' } }),
    ];
    const flags = { a_done: true, b_done: false, met: false };

    it.each([
        ['found', ['/pic/egg.png']],
        ['left', ['/pic/egg.png', '?']],
        ['all', ['/pic/egg.png', '/pic/king.png']],
    ] as const)(
        'MISSIONS-61: at "%s" a kept-back row’s picture is not asked for',
        (level, want) => {
            const { guide, showPictures, pinPlace } = pictures();
            expect(rowsOf(list(missions, { level, flags, guide }))).toEqual(want);
            const asked = showPictures.mock.calls.flatMap(([shows]) => shows);
            expect(asked.some(s => 'actor' in s)).toBe(level === 'all');
            expect(pinPlace).not.toHaveBeenCalled();
        },
    );

    it('MISSIONS-61: a Reveal draws it', () => {
        const c = list(missions, { level: 'left', flags, reveals: ['mission:b'] });
        expect(rowsOf(c)).toEqual(['/pic/egg.png', '/pic/king.png']);
    });

    it.each(['found', 'left', 'all'] as const)(
        'MISSIONS-61: at "%s" an unseen item needs the row’s own words, or the quest done',
        level => {
            const shows: CatalogueMission['shows'] = [{ item: 'lamp' }];
            const revealWhen = { flag: 'met' };
            const all = [
                quest('silent', { shows, revealWhen }),
                quest('worded', { shows, revealWhen, reward: 'The Silver Lamp' }),
                quest('stepped', {
                    shows,
                    revealWhen,
                    steps: [{ id: 's', label: 'Win the Silver Lamp', done: { flag: 'met' } }],
                }),
                quest('won', { shows, revealWhen }),
            ];
            const c = list(all, {
                level,
                flags: {
                    met: true,
                    silent_done: false,
                    worded_done: false,
                    stepped_done: false,
                    won_done: true,
                },
            });
            const lamp = '/pic/lamp.png';
            expect(rowsOf(c)).toEqual([level === 'all' ? lamp : 'space', lamp, lamp, lamp]);
        },
    );

    it.each([
        ['found', [], 'none'],
        ['found', ['inn'], '/map/inn-cook.png'],
        ['left', [], '/map/inn-cook.png'],
        ['all', [], '/map/inn-cook.png'],
    ] as const)(
        'MISSIONS-61: at "%s", having visited %j, the map piece is %s',
        (level, visited, want) => {
            const c = list([quest('a', { pins: [PIN], revealWhen: { flag: 'met' } })], {
                level,
                visited: [...visited],
                flags: { a_done: false, met: true },
            });
            expect(rowsOf(c)).toEqual([want]);
        },
    );
});

describe('MISSIONS-62: a timeline entry has the map piece of its pins', () => {
    const entry = (
        id: string,
        over: Partial<TimelineView['entries'][number]>,
    ): TimelineView['entries'][number] => ({
        id,
        title: id,
        when: 'Day 1',
        status: 'later',
        ...over,
    });
    const draw = (entries: TimelineView['entries']) =>
        rowsOf(
            render(
                <TimelineList
                    timeline={{ id: 't', title: 'Notebook', entries }}
                    onAsk={noop}
                    guide={pictures().guide}
                    state={state({ flags: { egg: false } })}
                    ctx={{}}
                />,
            ).container,
        );

    it('MISSIONS-62: with no picture of its own; one missed or with no time has only the space (MISSIONS-60)', () => {
        const king = { ...PIN, pinId: 'king', when: { flag: 'egg' } };
        expect(
            draw([
                entry('shown', { shows: [{ icon: 'egg' }], pins: [PIN] }),
                entry('open', { pins: [king, PIN] }),
                entry('done', { pins: [king, PIN], status: 'done' }),
                entry('missed', { pins: [PIN], status: 'missed' }),
                entry('untimed', { pins: [PIN], shows: [{ icon: 'egg' }], when: '' }),
            ]),
        ).toEqual(['/pic/egg.png', '/map/inn-cook.png', '/map/inn-king.png', 'space', 'space']);
        expect(draw([entry('plain', {})])).toEqual(['none']);
    });
});
