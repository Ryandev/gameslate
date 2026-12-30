import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
    ClientWsMessage,
    GameManifest,
    MapLandmark,
    MapTrail,
    SpoilerLevel,
} from '@mabelguide/sdk';
import { resolveTrailFromReplyOrQuery } from './ai/reply-actions.js';
import { MapPanel } from './map/MapPanel.js';
import { routeBanner } from './map/route-words.js';
import { trailThrough, wayfinding } from './map/wayfinding.js';
import { pinNameAtLevel, pinNameOnMap, type PinSpoilerContext } from './spoilers/pinSpoilers.js';
import { mapPanelProps as props } from './testing/mapPanelProps.js';
import { render } from './testing/render.js';
import { oneLayerMap, pin, state } from './testing/fixtures.js';
import { scopeAt, underSpoilers } from './testing/spoilers.js';

/* SPOILERS-63 to 65 (#745): the sender's own words are said at the sender's level, a pin a screen
 * does not know is named only by a sender whose level names it, and a spotlight, like a route,
 * is named by the screen showing it. */

const NAME = 'Ten Piedad';
const here = state({ position: null, locationId: 'temple', flags: { seen: false } });
const boss = pin('boss_door', { label: NAME, world: [40, 0, 40], revealWhen: { flag: 'seen' } });
const other = pin('other', { label: 'Other', world: [5, 0, 5] });
const map = oneLayerMap([boss]);
/* a map the boss is not on: the pin is unknown to this screen */
const mapWithout = oneLayerMap([other]);
const levels: SpoilerLevel[] = ['all', 'left'];

const ctxAt = (level: SpoilerLevel): PinSpoilerContext => ({
    scope: scopeAt(level, { state: here }),
    state: here,
    pinRules: [],
    manualDoneForGame: undefined,
    pinCategories: undefined,
});
const nameAt = (m: typeof map, level: SpoilerLevel) => (id: string) =>
    pinNameOnMap(id, m.layers, 'temple', ctxAt(level));

function senderAt(level: SpoilerLevel, m: typeof map, gameState: typeof here | null = here) {
    const trails: MapTrail[] = [];
    const sent: ClientWsMessage[] = [];
    const way = wayfinding({
        gameState,
        positionRef: { current: null },
        locMap: m,
        customPinsForLocation: [],
        pinName: nameAt(m, level),
        landmarkName: (lm: MapLandmark) =>
            gameState ? pinNameAtLevel(lm, 'temple', ctxAt(level)) : '?',
        next: null,
        send: p => sent.push(p),
        showSpotlight: () => undefined,
        broadcastTrail: t => {
            if (t) trails.push(t);
        },
        mapShown: true,
        activePanel: 'chat',
        setActivePanel: () => undefined,
        connectedClients: 2,
        flashToast: () => undefined,
        closeNudgeCard: () => undefined,
    });
    return { way, trails, sent };
}

const manifest: GameManifest = {
    schemaVersion: 1,
    gameId: 'game',
    requiresStateSchema: 2,
    title: 'Game',
    capabilities: [],
    locations: { temple: { name: 'Temple', map } },
    items: {},
};

describe('SPOILERS-63: the chat chip names a one-pin route at the sender level', () => {
    const chipAt = (level: SpoilerLevel) =>
        resolveTrailFromReplyOrQuery({
            replyText: 'Head there.',
            userQuery: 'where?',
            manifest,
            state: here,
            maxTier: 2,
            categoryShown: () => true,
            spoilers: scopeAt(level, { state: here }),
            focusedLandmark: boss,
        });
    it('Everything: "Route to <name>", while the message sent holds none', () => {
        const r = chipAt('all');
        expect(r.trailChip).toBe(`Route to ${NAME}`);
        expect(r.trail?.label).toBe('Wayfind');
        expect(JSON.stringify(r.trail)).not.toContain(NAME);
    });
    it('a held level: "?", never the name', () => {
        const r = chipAt('left');
        expect(r.trailChip).toBe('Wayfinding');
        expect(JSON.stringify(r.trail)).not.toContain(NAME);
    });
});

describe('SPOILERS-64: a pin the receiving screen does not know', () => {
    const cases = [
        { sender: 'all', receiver: 'all', text: `Wayfind: ${NAME}` },
        { sender: 'all', receiver: 'left', text: `Wayfind: ${NAME}` },
        { sender: 'left', receiver: 'all', text: 'Wayfinding' },
        { sender: 'left', receiver: 'left', text: 'Wayfinding' },
    ] as const;
    it.each(cases)('sender at $sender, receiver at $receiver unknown: $text', c => {
        const s = senderAt(c.sender, mapWithout);
        s.way.plotRouteToLandmark(boss);
        const trail = s.trails[0];
        expect(trail).toBeDefined();
        if (!trail) return;
        expect(routeBanner(trail, nameAt(mapWithout, c.receiver), null)).toBe(c.text);
        expect(JSON.stringify(trail).includes(NAME)).toBe(c.sender === 'all');
    });
    it.each(levels)('a screen that knows the pin names it at its own level (%s)', receiver => {
        const s = senderAt('all', mapWithout);
        s.way.plotRouteToLandmark(boss);
        const trail = s.trails[0];
        if (!trail) throw new Error('no trail');
        expect(routeBanner(trail, nameAt(map, receiver), null)).toBe(
            receiver === 'all' ? `Wayfind: ${NAME}` : 'Wayfinding',
        );
    });
});

describe('SPOILERS-65: a spotlight and "Route all" send what the level names', () => {
    it('a spotlight of a pin held back sends its id and no label', () => {
        const s = senderAt('left', map);
        s.way.sendSpotlight({ landmarkId: 'boss_door', label: NAME });
        expect(JSON.stringify(s.sent)).not.toContain(NAME);
        expect(JSON.stringify(s.sent)).toContain('boss_door');
    });
    it('a spotlight of an objective keeps its own words', () => {
        const s = senderAt('left', map);
        s.way.sendSpotlight({ objectiveId: 'o1', label: 'Find the key' });
        expect(JSON.stringify(s.sent)).toContain('Find the key');
    });
    it('"Route all" sends ids and no pin label', () => {
        const t = trailThrough([boss, other], 'Route all', null, map);
        expect(JSON.stringify(t)).not.toContain(NAME);
        expect(t.waypoints.map(w => w.landmarkId)).toEqual(['boss_door', 'other']);
    });
});

describe('SPOILERS-65: the Map shows a spotlight and a mixed route as its level names them', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });
    const mapWith = (level: SpoilerLevel, over: Parameters<typeof props>[0]) =>
        render(
            underSpoilers(
                <MapPanel {...props({ gameState: here, mapConfig: map, ...over })} />,
                scopeAt(level, { state: here }),
            ),
        );
    it('a spotlit pin held back reads "?" in the banner, and the label shows at Everything', () => {
        const spotlight = { target: { landmarkId: 'boss_door', label: NAME }, seq: 1 };
        expect(mapWith('left', { spotlight }).container.textContent).not.toContain(NAME);
        expect(mapWith('all', { spotlight }).container.textContent).toContain(NAME);
    });
    it('a route with a held stop and a note stop: "Route", the "?" pin stays routed and tappable', () => {
        const trail: MapTrail = {
            label: `Route to ${NAME}`,
            waypoints: [
                { landmarkId: 'boss_door', world: boss.world, layerId: 'f1' },
                { landmarkId: 'note1', world: [9, 0, 9], layerId: 'f1', label: 'my note' },
            ],
        };
        const m = mapWith('left', { activeTrail: { seq: 1, trail } });
        expect(m.container.textContent).not.toContain(NAME);
        const spot = m.container.querySelector<HTMLButtonElement>('.map-landmark.is-spotlight');
        expect(spot).not.toBeNull();
        expect(spot?.disabled).toBe(false);
    });
});
