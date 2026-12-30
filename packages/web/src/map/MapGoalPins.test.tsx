import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextGoal } from '@mabelguide/sdk';
import { MapPanel } from './MapPanel.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { buildSpoilerSafeSystemPrompt } from '../prompt/system-prompt.js';
import { spotlightFocus } from './map-focus.js';
import { replyNamesKept } from '../ai/reply-filters.js';
import { pinSpoilerView } from '../spoilers/pinSpoilers.js';
import { EVERYTHING_SCOPE } from '../spoilers/spoiler-scope.js';
import { section } from '../testing/promptState.js';

/*
 * MAP-441, MAP-442: the Whole map of a made-up game (no real data): its goal pins stand for places
 * the walkthrough sends the player to, each drawn only while Next is its goal, and ringed then.
 */

const here = state({ position: null, locationId: 'whole' });
const landmarks = [
    pin('tower_mark', {
        label: 'Clock Tower',
        world: [40, 0, 40],
        goal: { locationId: 'tower', pinId: 'door' },
    }),
    pin('keep_mark', {
        label: 'Castle Keep',
        world: [70, 0, 30],
        goal: { locationId: 'keep', pinId: 'gate' },
    }),
    pin('save_mark', {
        label: 'Save Room',
        world: [20, 0, 70],
        goal: { locationId: 'keep', pinId: 'save', always: true },
    }),
    pin('plain', { label: 'Plain chest', world: [60, 0, 60] }),
];
const TOWER: NextGoal = { locationId: 'tower', pinId: 'door' };
const SAVE: NextGoal = { locationId: 'keep', pinId: 'save' };

function whole(
    next: NextGoal | null,
    spotlight?: { landmarkId: string; label: string },
    level: Parameters<typeof scopeAt>[0] = 'all',
) {
    return render(
        underSpoilers(
            <MapPanel
                {...props({
                    locationId: 'whole',
                    gameState: here,
                    mapConfig: oneLayerMap(landmarks),
                    getSpotHint: () => null,
                    spotlight: spotlight ? { target: spotlight, seq: 1 } : null,
                })}
            />,
            scopeAt(level, { state: here, nextGoal: next }),
        ),
    );
}
const buttons = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>('button.map-landmark')];
const names = (c: HTMLElement) =>
    buttons(c).map(b => b.querySelector('.landmark-tag')?.textContent);
const marked = (c: HTMLElement) =>
    buttons(c)
        .filter(b => b.classList.contains('is-next-pin'))
        .map(b => b.querySelector('.landmark-tag')?.textContent);

describe('the Whole map draws the goal pins', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    it('MAP-441: when NEXT shows nothing only the pins with no goal, and an always one, are drawn', () => {
        const r = whole(null);
        expect(names(r.container).sort()).toEqual(['Plain chest', 'Save Room']);
        expect(marked(r.container)).toEqual([]);
    });

    it('MAP-441, MAP-442: the pin of the goal NEXT names is drawn, ringed and labelled "Next: <name>"', () => {
        const r = whole(TOWER);
        expect(names(r.container).sort()).toEqual([
            'Next: Clock Tower',
            'Plain chest',
            'Save Room',
        ]);
        expect(marked(r.container)).toEqual(['Next: Clock Tower']);
    });

    it('MAP-441: a goal pin of another goal stays out while NEXT names this one', () => {
        expect(names(whole(TOWER).container)).not.toContain('Castle Keep');
    });

    it('MAP-442: an always pin is drawn plain while NEXT is elsewhere and ringed when it is its goal', () => {
        expect(marked(whole(TOWER).container)).not.toContain('Next: Save Room');
        const r = whole(SAVE);
        expect(marked(r.container)).toEqual(['Next: Save Room']);
        expect(names(r.container)).not.toContain('Clock Tower');
    });
});

describe('MAP-441: a goal that is not Next is left out of the chat too', () => {
    const manifest = {
        schemaVersion: 1,
        gameId: 'game',
        requiresStateSchema: 2,
        title: 'Game',
        capabilities: [],
        locations: { whole: { name: 'Whole', map: oneLayerMap(landmarks) } },
        items: {},
    } as const;
    const listed = (next: NextGoal | null) => {
        const prompt = buildSpoilerSafeSystemPrompt({
            manifest: { ...manifest, capabilities: [] },
            hintGraph: null,
            state: here,
            recentEvents: [],
            maxTier: 2,
            categoryShown: () => true,
            spoilers: { ...scopeAt('all', { state: here, nextGoal: next }) },
        });
        const pins = JSON.parse(section(prompt, 'MAP_LANDMARKS')) as { label: string }[];
        return pins.map(l => l.label);
    };

    it('lists the pin of the goal NEXT names, an always one and the plain ones, and no other', () => {
        expect(listed(null).sort()).toEqual(['Plain chest', 'Save Room']);
        expect(listed(TOWER).sort()).toEqual(['Clock Tower', 'Plain chest', 'Save Room']);
    });

    it('withholds a goal pin from the level’s view unless NEXT names it', () => {
        const c = {
            scope: scopeAt('all', { state: here, nextGoal: null }),
            state: here,
            pinRules: [],
            manualDoneForGame: undefined,
            pinCategories: undefined,
        };
        const [tower] = landmarks;
        expect(pinSpoilerView(tower!, 'whole', c)).toBe('withheld');
        expect(pinSpoilerView(tower!, 'whole', { ...c, scope: EVERYTHING_SCOPE })).toBe('withheld');
        expect(
            pinSpoilerView(tower!, 'whole', {
                ...c,
                scope: scopeAt('all', { state: here, nextGoal: TOWER }),
            }),
        ).toBe('shown');
    });
});

describe('MAP-441: a held-back goal pin is no spot the chat counts as kept back', () => {
    const goalPin = (n: number) =>
        pin(`goal_${n}`, {
            label: `Goal ${n}`,
            world: [10 + n, 0, 10],
            goal: { locationId: 'elsewhere', pinId: `p${n}` },
        });
    const notShown = (goals: number, next: NextGoal | null) => {
        const map = oneLayerMap([
            landmarks[3]!,
            ...Array.from({ length: goals }, (_, i) => goalPin(i)),
        ]);
        const prompt = buildSpoilerSafeSystemPrompt({
            manifest: {
                schemaVersion: 1,
                gameId: 'game',
                requiresStateSchema: 2,
                title: 'Game',
                capabilities: [],
                locations: { whole: { name: 'Whole', map } },
                items: {},
            },
            hintGraph: null,
            state: here,
            recentEvents: [],
            maxTier: 2,
            categoryShown: () => true,
            spoilers: scopeAt('left', { state: here, nextGoal: next }),
        });
        return prompt.split('\n').filter(l => /kept back by the player/.test(l));
    };

    it('says the same however many goal pins wait for NEXT', () => {
        expect(notShown(20, null)).toEqual(notShown(0, null));
        expect(notShown(20, { locationId: 'elsewhere', pinId: 'p3' })).toEqual(notShown(1, null));
    });
});

describe('MAP-441: a spotlight does not bring a goal pin NEXT has not named', () => {
    const aim = { landmarkId: 'tower_mark', label: 'Clock Tower' };

    it('draws no goal pin the spotlight points at while NEXT names another', () => {
        expect(names(whole(null, aim).container)).not.toContain('Clock Tower');
        expect(names(whole(SAVE, aim).container)).not.toContain('Clock Tower');
    });

    it('still draws it once NEXT names it', () => {
        expect(names(whole(TOWER, aim).container)).toContain('Next: Clock Tower');
    });

    it('centres the camera on no pin the map leaves out', () => {
        const layer = oneLayerMap(landmarks).layers[0]!;
        const target = { landmarkId: 'tower_mark' };
        expect(spotlightFocus(target, layer, [layer], { customPins: [] })?.world).toEqual([
            40, 0, 40,
        ]);
        expect(
            spotlightFocus(target, layer, [layer], { customPins: [], held: () => true }),
        ).toBeNull();
    });
});

describe('MAP-442: a goal pin still a "?" is ringed when Next names it', () => {
    const boss = pin('tower_mark', {
        label: 'Clock Tower',
        revealWhen: { flag: 'seen' },
        world: [40, 0, 40],
        goal: { locationId: 'tower', pinId: 'door' },
    });
    const unseen = state({ position: null, locationId: 'whole', flags: { seen: false } });
    const draw = (next: NextGoal | null) =>
        render(
            underSpoilers(
                <MapPanel
                    {...props({
                        locationId: 'whole',
                        gameState: unseen,
                        mapConfig: oneLayerMap([boss]),
                        getSpotHint: () => null,
                    })}
                />,
                scopeAt('left', { state: unseen, nextGoal: next }),
            ),
        );

    it('rings the "?" at the level that masks it, its label "Next" and no name', () => {
        const r = draw(TOWER);
        expect(names(r.container)).toEqual(['Next']);
        expect(marked(r.container)).toEqual(['Next']);
        expect(r.container.textContent).not.toMatch(/Clock Tower/);
    });

    it('draws no ring on the "?" of a goal NEXT does not name', () => {
        expect(marked(draw(SAVE).container)).toEqual([]);
    });
});

describe('MAP-441: a follow-up may name a goal pin that is not drawn', () => {
    const hidden = state({ position: null, locationId: 'whole', flags: { seen: false } });
    const secret = pin('secret', {
        label: 'Vault Door',
        world: [30, 0, 30],
        revealWhen: { flag: 'seen' },
    });
    const kept = (next: NextGoal | null) =>
        replyNamesKept(
            {
                spoilers: scopeAt('left', { state: hidden, nextGoal: next }),
                manifest: {
                    schemaVersion: 1,
                    gameId: 'game',
                    requiresStateSchema: 2,
                    title: 'Game',
                    capabilities: [],
                    locations: {
                        whole: { name: 'Whole', map: oneLayerMap([...landmarks, secret]) },
                    },
                    items: {},
                },
            },
            hidden,
        );

    it('keeps the name of a goal pin that is not Next, and still drops one really unseen', () => {
        const drops = kept(null);
        expect(drops('the nearest Save Room is close')).toBe(false);
        expect(drops('try the Clock Tower next')).toBe(false);
        expect(drops('the Vault Door hides it')).toBe(true);
    });
});
