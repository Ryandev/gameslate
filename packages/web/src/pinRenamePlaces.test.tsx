import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
    namePins,
    type GameManifest,
    type GameState,
    type MapLandmark,
    type PackData,
    type PinRule,
} from '@gameslate/sdk';
import { buildContextualChatPrompts } from './ai/chat-chips.js';
import { resolveTrailFromReplyOrQuery } from './ai/reply-actions.js';
import { nudgeTrail } from './chat/nudge.js';
import { useNamedManifest } from './hooks/useNamedManifest.js';
import { MapPinButton, pinLabel } from './map/MapPins.js';
import { pinTokenUrl } from './map/MapMarkers.js';
import { buildSpotHint, spotQuestion } from './map/spotHint.js';
import { trailThrough } from './map/wayfinding.js';
import { buildSpoilerSafeSystemPrompt } from './prompt/system-prompt.js';
import { EVERYTHING_SCOPE } from './spoilers/spoiler-scope.js';
import { oneLayerMap, pin, state as baseState } from './testing/fixtures.js';
import { renderHook } from './testing/renderHook.js';

/*
 * MAP-435: a pin a pack's rule renames is called by the rule's name on every screen, not only
 * where the name is drawn. Each place below is given the manifest as the app reads it (`namePins`)
 * and must not say the plain game's name for the pin, nor what its context named.
 */

const PLAIN = 'Boss Key Chest';
const SHOWN = 'Chest';
const CONTEXT = 'It holds the Boss Key.';
const HOLDS = 'A Hookshot lies inside.';
const rules: PinRule[] = [
    {
        id: 'rando',
        match: { labelContains: 'Chest' },
        label: SHOWN,
        labelWhen: { flag: 'randomizer' },
        dropContext: true,
    },
];
const live: GameState = baseState({ flags: { randomizer: true } });
const plain: GameState = baseState({ flags: { randomizer: false } });
const chest = (): MapLandmark =>
    pin('boss_key_chest', {
        label: PLAIN,
        kind: 'poi',
        context: CONTEXT,
        holds: HOLDS,
        category: 'chests',
        world: [10, 0, 10],
    });
const manifestOf = (): GameManifest => ({
    schemaVersion: 1,
    gameId: 'game',
    requiresStateSchema: 2,
    title: 'Game',
    capabilities: [],
    items: {},
    locations: { temple: { name: 'Temple', map: oneLayerMap([chest()]) } },
});
const named = (state: GameState | null = live) => namePins(manifestOf(), rules, state);
const namedPin = (m: GameManifest = named()): MapLandmark => {
    const found = m.locations.temple?.map?.layers[0]?.landmarks.find(
        l => l.id === 'boss_key_chest',
    );
    if (!found) throw new Error('no pin');
    return found;
};
const everything = (...texts: unknown[]) => JSON.stringify(texts);

describe('MAP-435: every place says the rule name', () => {
    it('MAP-435: the app reads one manifest in which the pin is named, and keeps the plain name with the condition unknown', () => {
        const hook = renderHook(() => useNamedManifest(manifestOf(), rules, live));
        expect(namedPin(hook.result.current ?? undefined).label).toBe(SHOWN);
        const off = renderHook(() => useNamedManifest(manifestOf(), rules, null));
        expect(namedPin(off.result.current ?? undefined).label).toBe(PLAIN);
        expect(namedPin(named(plain)).label).toBe(PLAIN);
    });

    it('MAP-435: the same manifest comes back while no name changes, so state ticks redraw nothing', () => {
        const source = manifestOf();
        let state = live;
        const hook = renderHook(() => useNamedManifest(source, rules, state));
        const first = hook.result.current;
        state = baseState({ flags: { randomizer: true }, counters: { x: 1 } });
        hook.rerender();
        expect(hook.result.current).toBe(first);
        state = plain;
        hook.rerender();
        expect(hook.result.current).toBe(source);
    });

    it('MAP-435: the Map labels it with the rule name (and its title and tap hint)', () => {
        const lm = namedPin();
        expect(pinLabel(lm, [])).toBe(SHOWN);
        const html = renderToStaticMarkup(
            <MapPinButton
                lm={lm}
                label={pinLabel(lm, [])}
                kind="poi"
                left="0%"
                top="0%"
                tokenUrl={null}
                isSpotlighted={false}
                done={{ done: false, auto: false, manual: false }}
                doneWord="Opened"
                onOpen={() => undefined}
            />,
        );
        expect(html).toContain(SHOWN);
        expect(html).not.toContain(PLAIN);
    });

    it('MAP-436: its picture gives way to the glyph: no actor render or pack icon is drawn for it', () => {
        const art = {
            gameId: 'game',
            actors: new Set(['boss-key-chest', 'chest']),
            icons: new Set(['chest_icon']),
            imageExt: 'webp' as const,
            gameState: live,
            pinRules: [{ id: 'pic', match: { label: PLAIN }, icon: 'chest_icon' }],
            activeObjectives: [],
        };
        const tokenOf = (lm: MapLandmark) =>
            pinTokenUrl(art, { id: lm.id, kind: 'poi', label: lm.label, ownLabel: lm.ownLabel });
        expect(tokenOf(chest())).not.toBeNull();
        expect(tokenOf(namedPin())).toBeNull();
    });

    it('MAP-435: its card says the rule name, and what the AI is asked and its context follow', () => {
        const lm = namedPin();
        const hint = buildSpotHint(
            {
                gameState: live,
                hintGraph: null,
                diffRanks: undefined,
                objectives: new Map(),
                shuffled: false,
                manualDoneForGame: new Set(),
                pinRules: rules,
                pinCategories: [],
                checkNotes: { temple: { boss_key_chest: { name: PLAIN, needs: [] } } },
                locName: 'Temple',
                activeObjectives: [],
            },
            lm,
        );
        expect(hint.title).toBe(SHOWN);
        const question = spotQuestion({
            title: hint.title,
            lm,
            customPin: undefined,
            locationTitle: 'Temple',
            note: null,
        });
        expect(question).toContain(SHOWN);
        const said = everything(hint.title, hint.tier1, hint.tier2, question);
        expect(said).not.toContain(PLAIN);
        expect(said).not.toContain('Boss Key');
        expect(said).not.toContain('Hookshot');
    });

    it("MAP-435: the chat's list of pins and the focused pin say the rule name, with no context", () => {
        const m = named();
        const prompt = buildSpoilerSafeSystemPrompt({
            manifest: m,
            hintGraph: null,
            state: live,
            recentEvents: [],
            maxTier: 2,
            categoryShown: () => true,
            spoilers: EVERYTHING_SCOPE,
            focusedLandmark: namedPin(m),
        });
        expect(prompt).toContain(`"label":"${SHOWN}"`);
        expect(prompt).not.toContain(PLAIN);
        expect(prompt).not.toContain(CONTEXT);
        expect(prompt).not.toContain('Hookshot');
        /* the plain game's pin is as it was */
        const plainPrompt = buildSpoilerSafeSystemPrompt({
            manifest: manifestOf(),
            hintGraph: null,
            state: live,
            recentEvents: [],
            maxTier: 2,
            categoryShown: () => true,
            spoilers: EVERYTHING_SCOPE,
        });
        expect(plainPrompt).toContain(PLAIN);
        expect(plainPrompt).toContain(HOLDS);
    });

    it('MAP-435: a chip about it says the rule name, and a rule on the plain name still counts it', () => {
        const pack: PackData = {
            id: 'test',
            title: 'Test',
            world: { unitsPerMeter: 1 },
            catalogue: {
                items: [],
                counters: [],
                flagSets: [],
                inventoryLayouts: [],
                missions: [],
                collectibles: [],
                reference: [],
                chips: [],
                pinRules: rules,
            },
        };
        const chips = buildContextualChatPrompts({
            pack,
            manifest: named(),
            state: live,
            chatCount: 0,
            currentTier: 1,
            categoryShown: () => true,
            spoilers: EVERYTHING_SCOPE,
        });
        const chip = chips.find(c => c.id === 'poi-boss_key_chest');
        expect(chip?.prompt).toContain(`reach ${SHOWN} in`);
        expect(everything(chips.map(c => [c.label, c.prompt]))).not.toContain(PLAIN);
    });

    it('MAP-435: the chat can offer a waypoint to it, named by the rule', () => {
        const r = resolveTrailFromReplyOrQuery({
            replyText: 'Head there. [[WAYPOINT:boss_key_chest|Set waypoint to it]]',
            userQuery: 'where',
            manifest: named(),
            state: live,
            maxTier: 2,
            categoryShown: () => true,
            spoilers: EVERYTHING_SCOPE,
        });
        const targets = r.actions.flatMap(a => (a.kind === 'waypoint' ? [a.targetName] : []));
        expect(targets).toEqual([SHOWN]);
    });

    it('MAP-435: a nudge and a route to it carry the rule name', () => {
        const m = named();
        const lm = namedPin(m);
        const trail = nudgeTrail({ lm, layerId: 'f1' });
        expect(trail.waypoints.map(w => w.label)).toEqual([SHOWN]);
        const route = trailThrough([lm], 'Route', null, m.locations.temple?.map);
        expect(route.waypoints.map(w => w.label)).toEqual([SHOWN]);
    });
});
