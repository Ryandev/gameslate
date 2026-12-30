import type {
    GameManifest,
    LocationMapConfig,
    MapLandmark,
    PackData,
    RoomThing,
    WalkthroughStep,
} from '@mabelguide/sdk';
import type { ChatCase } from './chatCase.js';
import { oneLayerMap, packData, pin, pos, state } from './fixtures.js';

/*
 * Made-up moments of a made-up game with a known right answer each (#1153, CHAT-29): what the
 * message must hold for an AI to give it, and what the player's level keeps back. No game's data.
 */

export interface KnownCase extends ChatCase {
    /** facts a right answer needs, as the pack words them */
    needs: string[];
    /** words the level keeps back: in no message */
    keepsBack: string[];
}

const step = (
    id: string,
    title: string,
    text: string,
    over: Partial<WalkthroughStep> = {},
): WalkthroughStep => ({ id, title, text, done: { flag: id }, ...over });

const WALKTHROUGH = {
    chapters: [
        {
            id: 'keep',
            title: 'The Lantern Keep',
            locationId: 'keep',
            steps: [
                step('bridge', 'Cross the broken bridge', 'Roll over the gap at full speed.'),
                step(
                    'cellar_key',
                    'Fetch the brass key',
                    'It is in the cellar, behind the third barrel from the stairs.',
                    { needs: ['lamp'], pinId: 'brass_chest' },
                ),
                step(
                    'warden',
                    'Put out the Ember Warden',
                    'Throw water at its chest, then strike the core while it smokes.',
                    { needs: ['bucket'] },
                ),
            ],
        },
        {
            id: 'marsh',
            title: 'The Drowned Marsh',
            locationId: 'marsh',
            steps: [step('heron', 'Wake the stone heron', 'Play it the tide song.')],
        },
    ],
};

const PACK: PackData = packData({
    items: [
        { id: 'lamp', label: 'Oil Lamp' },
        { id: 'stone_boots', label: 'Stone Boots' },
        { id: 'bucket', label: 'Tin Bucket' },
        { id: 'tide_horn', label: 'Tide Horn' },
        { id: 'brass_key', label: 'Brass Key' },
    ],
    walkthrough: WALKTHROUGH,
    roomThings: [
        {
            id: 'heavy_switch',
            name: 'Heavy switch',
            workedBy: 'a stomp in the Stone Boots',
            does: 'Raises the step block.',
            states: { used: 'pressed', unused: 'not pressed' },
            reference: 'boots_moves',
        },
        {
            id: 'step_block',
            name: 'Step block',
            note: 'Sinks again after twenty seconds: climb it before it does.',
            states: { used: 'raised', unused: 'down' },
        },
    ],
    reference: [
        {
            id: 'moves',
            title: 'Moves',
            pad: 'n64',
            entries: [
                {
                    id: 'boots_moves',
                    title: 'In the Stone Boots',
                    item: 'stone_boots',
                    summary: 'Heavy enough to press what your own feet can’t.',
                    rows: [
                        {
                            label: 'Stomp',
                            detail: 'Hold A to crouch, keep it held, then tap B.',
                            buttons: ['B'],
                            with: ['A'],
                        },
                    ],
                    revealWhen: { has: 'stone_boots' },
                },
            ],
        },
        {
            id: 'foes',
            title: 'Foes',
            entries: [
                {
                    id: 'ember_warden',
                    title: 'Ember Warden',
                    summary: 'Water on its chest makes it smoke; only then does a hit count.',
                    revealWhen: { at: 'keep' },
                },
            ],
        },
        {
            id: 'things',
            title: 'Things',
            entries: [
                {
                    id: 'about_lamp',
                    title: 'Oil Lamp',
                    item: 'lamp',
                    summary: 'Lights a dark room and burns away cobwebs.',
                },
                {
                    id: 'about_horn',
                    title: 'Tide Horn',
                    item: 'tide_horn',
                    summary: 'Lowers the marsh water for a minute.',
                    revealWhen: { has: 'tide_horn' },
                },
            ],
        },
    ],
});

/* a switch underfoot that raises a block, which sinks again */
const THINGS: RoomThing[] = [
    {
        id: 'sw',
        kind: 'heavy_switch',
        room: 8,
        world: [0, 0, 0],
        usedWhen: { flag: 'sw' },
        changes: ['step'],
    },
    { id: 'step', kind: 'step_block', room: 8, world: [6, 0, 0], usedWhen: { flag: 'sw' } },
];
function withThings(pins: MapLandmark[]): LocationMapConfig {
    const map = oneLayerMap(pins);
    return { ...map, layers: map.layers.map(l => ({ ...l, things: THINGS })) };
}

const MANIFEST: GameManifest = {
    schemaVersion: 1,
    gameId: 'game',
    requiresStateSchema: 2,
    title: 'The Lantern Keep',
    capabilities: ['location', 'map_2d'],
    locations: {
        keep: {
            name: 'Lantern Keep',
            map: withThings([
                pin('brass_chest', { label: 'Cellar Chest', world: [40, 0, 0] }),
                pin('north_door', { label: 'North Door', kind: 'exit', world: [0, 0, -20] }),
            ]),
        },
        marsh: { name: 'Drowned Marsh' },
    },
    items: {},
};

/* in the keep, over the bridge, the key not fetched yet */
const IN_KEEP = {
    locationId: 'keep',
    position: pos(0, 0, 0, 8),
    inventory: ['lamp', 'stone_boots'],
    equipped: 'stone_boots',
    flags: { bridge: true, cellar_key: false, warden: false, heron: false, sw: false },
};

const base = {
    pack: PACK,
    manifest: MANIFEST,
    state: state(IN_KEEP),
    level: 'left',
} satisfies Partial<ChatCase>;

const LATER = ['Tide Horn', 'stone heron', 'tide song'];

export const CHAT_CASES: Record<string, KnownCase> = {
    'switch-room': {
        ...base,
        question: "I'm standing on a switch, I think. How do I activate it?",
        needs: [
            'Hold A to crouch, keep it held, then tap B.',
            'where you stand',
            'not pressed',
            'Sinks again after twenty seconds',
        ],
        keepsBack: LATER,
    },
    boss: {
        ...base,
        state: state({
            ...IN_KEEP,
            flags: { ...IN_KEEP.flags, cellar_key: true },
            enemies: [{ id: 'e1', label: 'Ember Warden', x: 1, y: 0, z: 5, roomId: 8 }],
        }),
        question: 'How do I beat this thing?',
        needs: ['Water on its chest makes it smoke; only then does a hit count.', 'Tin Bucket'],
        keepsBack: LATER,
    },
    /* the player has opened Show how for this step, so its directions may go */
    'locked-door': {
        ...base,
        reveals: ['how:cellar_key'],
        question: 'This door is locked. Where is the key?',
        needs: ['behind the third barrel from the stairs'],
        keepsBack: LATER,
    },
    'what-now': {
        ...base,
        question: 'What now?',
        needs: ['Fetch the brass key', 'Cross the broken bridge'],
        /* Show how isn't tapped, and the step after Next is a "?" */
        keepsBack: [...LATER, 'third barrel', 'Put out the Ember Warden'],
    },
    'item-use': {
        ...base,
        question: 'What does the oil lamp do?',
        needs: ['Lights a dark room and burns away cobwebs.'],
        keepsBack: LATER,
    },
    'not-yet': {
        ...base,
        level: 'found',
        question: 'What does the Tide Horn do?',
        needs: [],
        keepsBack: ['Lowers the marsh water', 'stone heron', 'third barrel'],
    },
};
