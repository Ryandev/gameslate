import { describe, expect, it, vi } from 'vitest';
import type { GameManifest, SpoilerLevel, Walkthrough } from '@mabelguide/sdk';
import { resolveTrailFromReplyOrQuery } from './ai/reply-actions.js';
import { SpotPopover, type SpotPopoverProps } from './map/SpotPopover.js';
import { render } from './testing/render.js';
import { oneLayerMap, packData, pin, state } from './testing/fixtures.js';
import { scopeAt } from './testing/spoilers.js';

/* SPOILERS-71, 72 (#745): the chat chip and the pin card's waypoint button say a held pin as the
 * Map's banner does: Next's pin by its step's title, any other held pin "Wayfinding". */

const NAME = 'Ten Piedad';
const TITLE = 'Open the sealed door';
const here = state({ position: null, locationId: 'temple', flags: { seen: false } });
const boss = pin('boss_door', { label: NAME, world: [40, 0, 40], revealWhen: { flag: 'seen' } });
const lair = pin('lair', { label: 'Hidden Lair', world: [9, 0, 9], revealWhen: { flag: 'seen' } });
const map = oneLayerMap([boss, lair]);
const walkthrough: Walkthrough = {
    chapters: [
        {
            id: 'c1',
            title: 'Temple',
            steps: [
                {
                    id: 's1',
                    title: TITLE,
                    text: 'Go.',
                    done: { has: 'relic' },
                    pinId: 'boss_door',
                },
            ],
        },
    ],
};
const pack = packData({ walkthrough, items: [{ id: 'relic', label: 'Relic' }] });
const manifest: GameManifest = {
    schemaVersion: 1,
    gameId: 'game',
    requiresStateSchema: 2,
    title: 'Game',
    capabilities: [],
    locations: { temple: { name: 'Temple', map } },
    items: {},
};
const HELD: SpoilerLevel[] = ['found', 'left'];

const chipTo = (level: SpoilerLevel, target: typeof boss) =>
    resolveTrailFromReplyOrQuery({
        replyText: 'Head there.',
        userQuery: 'where?',
        manifest,
        state: here,
        maxTier: 2,
        categoryShown: () => true,
        pack,
        spoilers: scopeAt(level, { state: here, catalogue: pack.catalogue, manifest }),
        focusedLandmark: target,
    }).trailChip;

describe('SPOILERS-71: the chat chip', () => {
    it.each(HELD)('%s: Next\'s pin says the step\'s title, any other held pin "Wayfinding"', l => {
        expect(chipTo(l, boss)).toBe(`Wayfind: ${TITLE}`);
        expect(chipTo(l, lair)).toBe('Wayfinding');
    });
    it('Everything: the name, as before', () => {
        expect(chipTo('all', boss)).toBe(`Route to ${NAME}`);
    });
});

function cardWith(targetName: string, landmarkId: string, next?: { pinId: string; title: string }) {
    const props: SpotPopoverProps = {
        spotCard: {
            payload: { title: 'Pin', tier1: 'A pin.', landmark: boss },
            step2Open: false,
            aiLoading: false,
            aiReply: 'Go.',
            aiActions: [
                {
                    kind: 'waypoint',
                    id: 'wp',
                    label: 'Set waypoint',
                    targetName,
                    landmarkId,
                    world: [1, 0, 1],
                    layerId: 'f1',
                },
            ],
        },
        setSpotCard: vi.fn(),
        setNoteDraft: vi.fn(),
        noteTitleInputRef: { current: null },
        gameState: here,
        manualDoneForGame: undefined,
        pinRules: [],
        pinCategories: undefined,
        resolvePin: () => undefined,
        onOpenPin: vi.fn(),
        onAskAiAboutSpot: vi.fn(),
        onContinueNudgeInChat: vi.fn(),
        onDeleteCustomPin: vi.fn(),
        onPlotRouteToLandmark: vi.fn(),
        onTogglePinDone: vi.fn(),
        onTriggerWayfind: vi.fn(),
        ...(next ? { next } : {}),
    };
    return render(<SpotPopover {...props} />);
}

describe("SPOILERS-72: the pin card's waypoint button", () => {
    it("a held pin that is Next's says the step's title", () => {
        const m = cardWith('?', 'boss_door', { pinId: 'boss_door', title: TITLE });
        expect(m.text()).toContain(`Wayfind: ${TITLE}`);
        expect(m.text()).not.toContain('Wayfind: ?');
    });
    it('any other held pin says "Wayfinding"', () => {
        const m = cardWith('?', 'lair', { pinId: 'boss_door', title: TITLE });
        expect(m.text()).toContain('Wayfinding');
        expect(m.text()).not.toContain('Wayfind: ?');
        expect(cardWith('?', 'lair').text()).not.toContain('Wayfind: ?');
    });
    it('a pin the level names keeps "Wayfind: <name>"', () => {
        expect(cardWith(NAME, 'boss_door').text()).toContain(`Wayfind: ${NAME}`);
    });
});
