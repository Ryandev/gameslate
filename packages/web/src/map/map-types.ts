import type {
    Catalogue,
    CustomMapPin,
    GameState,
    LocationMapConfig,
    MapLandmark,
    ObjectiveStatus,
    PinCategory,
    PinRule,
    Position3D,
} from '@mabelguide/sdk';
import type { PinSpotlight } from './map-focus.js';
import type { CameFrom } from './exitTap.js';
import type { LocalAssets } from '../session/registryData.js';
import type { TrailState } from '../session/sentTrails.js';
import type { ReplyAction } from '../ai/llm.js';
import type { ActorNotes } from '../notes/actorNotes.js';
import type { Place } from '../app-props.js';
import type { MapMode } from './map-mode.js';

/* The map panel's props and the shapes its parts share. */

export interface MapOptions {
    /** the Map's mode (MAP-211); absent: Render */
    mapMode?: MapMode;
    /** the mode picked on maps that open in Outline (`opensAs`, MAP-592); absent: none picked there */
    outlineFirstMode?: MapMode;
    /** written beside `mapMode` (true but for Outline) so a device still on an older app shows what was picked; read only to follow that app's own pick (MAP-212) */
    preferRenderedMaps?: boolean;
    enable3dGestures?: boolean;
    showUncollected: boolean;
    showSecrets: boolean;
    showCustomNotes?: boolean;
    showNpcs?: boolean;
    showEnemies?: boolean;
    showEntryExits: boolean;
    hideCompleted?: boolean;
    showWalkedTrail: boolean;
    /** the bars under a hurt enemy and the boss bars (MAP-194; absent: on) */
    showHealthBars?: boolean;
    /** the Map's level bar (MAP-195, MAP-360; absent: off) */
    showLevelBar?: boolean;
    /** the player turned the level bar on or off themselves, so a saved `showLevelBar` is a choice, not a default saved beside another switch (MAP-361) */
    levelBarChosen?: boolean;
    /** the tags at each way to another floor (MAP-312, MAP-316; absent: on) */
    showFloorExits?: boolean;
    /** the layer's place names drawn over the map (MAP-31, MAP-33; absent: on) */
    showPlaceNames?: boolean;
    /** the second ring and "Next: <name>" label on the pin NEXT names (MAP-388, MAP-394; absent: on) */
    showNextMark?: boolean;
    /** Pins group into count bubbles below this zoom (1: never). */
    groupPinsBelowZoom: number;
    /** The player's choice per pin category, keyed `<gameId>:<categoryId>` (absent: the pack's default). */
    pinCategories?: Record<string, boolean>;
    /** Map Options' "Areas not explored" switches, one a list of map cells, keyed `<gameId>:<setId>` (MAP-29; absent: off) */
    cellsLeft?: Record<string, boolean>;
}

/** A checklist whose rows are map cells: a Map Options switch named for it (MAP-29). */
export interface CellList {
    id: string;
    title: string;
    /** the set's `namesSafe` (ITEMS-64, ITEMS-74): the map names its rows as the sheet does */
    namesSafe?: boolean;
}

/** The cells a tap on such a list opened the map on (MAP-30): centred on once, then outlined. */
export interface CellFocus {
    cells: readonly string[];
    seq: number;
    /** the map has centred on them (or found no floor that draws them) */
    applied: boolean;
}

export const cellListKey = (gameId: string | null | undefined, setId: string) =>
    `${gameId ?? ''}:${setId}`;

export interface SpotHintPayload {
    title: string;
    tier1: string;
    tier2?: string;
    landmark?: MapLandmark;
    customPin?: CustomMapPin;
}

export interface NudgeCardState {
    title: string;
    text: string;
    loading: boolean;
    tier: 1 | 2;
    actions?: ReplyAction[];
    /** what the answer says of itself, such as a note left out (CHAT-30) */
    metaNote?: string;
}

export interface MapPanelProps {
    registryBaseUrl: string;
    gameId?: string | null;
    localMapLayers?: Set<string>;
    localMeshes?: Set<string>;
    /** map floors with a navigation graph, for walkable routes */
    localNavs?: Set<string>;
    /** Local-assets revision (changes on every re-extraction) — appended to render URLs */
    localAssetsRev?: string;
    /** the game's image format, from its asset index: every built picture's (ITEMS-47) */
    localImageExt: LocalAssets['imageExt'];
    localActors?: Set<string>;
    localIcons?: Set<string>;
    /** what each kind of enemy or actor is, for its card (MAP-20); null until built */
    actorNotes?: ActorNotes | null;
    /** that other asset code than the installed plugin's built this game's maps, or that the PC
     * can't say which did (MAP-17); null when they're current or none are built */
    mapsBuild: string | null;
    locationId: string;
    mapConfig: LocationMapConfig;
    positionRef: { current: Position3D | null };
    trailRef: { current: Position3D[] };
    roomId?: number;
    yCoord?: number;
    gameState: GameState | null;
    /** whether the game's enemies carry health, learned from every state (MAP-344, MAP-376) */
    givesHealth: boolean;
    /** the pack's catalogue, to resolve a floor's `revealWhen` as a counter's is (SPOILERS-40) */
    catalogue?: Catalogue;
    /** the pin Missions' NEXT names on the place shown (`nextPinId`, MAP-388); none: nothing to mark */
    nextPinId?: string | null;
    /** that step's title, which a route to the pin says while the level holds the pin back (SPOILERS-66) */
    nextStepTitle?: string | null;
    /** the place of that step: a pin is Next's only in its place (SPOILERS-75) */
    nextPlaceId?: string | null;
    /** the place's own canvas where the shown floor has one of its own: `mapConfig.viewBox` is then
     * the floor's (MAP-500) */
    placeViewBox?: [number, number];
    manualDoneForGame: Set<string>;
    /** the game pack's pin rules (status + presence); empty for games without a pack */
    pinRules: readonly PinRule[];
    /** pin categories the player can filter (the pack's); empty when it has none */
    pinCategories: readonly PinCategory[];
    /** world units per metre from the pack; undefined (no pack) hides distances */
    unitsPerMeter: number | undefined;
    customPinsForLocation: CustomMapPin[];
    onUpsertCustomPin: (pin: CustomMapPin) => void;
    onDeleteCustomPin: (pinId: string) => void;
    onTogglePinDone: (lm: MapLandmark, done: boolean) => void;
    onResetManualPins: () => void;
    activeObjectiveIds: Set<string>;
    /** the objectives active here, numbered as Missions has them, for a pin's label (MAP-108) */
    activeObjectives: ReadonlyArray<{ id: string; label: string }>;
    /** the game's difficulty can't be told (MISSIONS-24): its objectives' pins follow their own
     * `hiddenWhen` (MAP-47) */
    difficultyUnknown: boolean;
    objectives: Record<string, ObjectiveStatus>;
    mapOptions: MapOptions;
    onChangeMapOptions: (next: MapOptions) => void;
    optionsOpen: boolean;
    onToggleOptions: () => void;
    /** the place shown, named in the map's corner */
    place: Place;
    /** MAP-310: set while the map shows a place the player isn't in: where they are, and the way back */
    viewing?: {
        hereName: string;
        onFollow: () => void;
        layerId?: string;
        /** the place an exit was tapped in: its exit back lights (MAP-519) */
        cameFrom?: CameFrom;
    };
    /** MAP-311: `now` is kept as whether Follow is on (while the player's own place shows); `resume`, when set on arrival, turns it on once */
    followMemo?: {
        now: { current: boolean };
        /** the player's own last press of Follow, while nothing of the Map's has replaced it (MAP-633) */
        press: { current: 'on' | 'off' | null };
        /** the zoom button's level the player chose, which every floor opens at (MAP-43); null: none yet */
        level: { current: number | null };
        /** the game `press` and `level` were made in */
        game: { current: string | null };
        resume: { current: boolean };
        layer: { current: string | null };
    };
    spotlight?: { target: PinSpotlight | null; seq: number } | null;
    activeTrail?: TrailState;
    nudgeCard?: NudgeCardState | null;
    onDismissNudgeCard: () => void;
    onUpgradeNudge: () => void;
    onClearOverlay: () => void;
    onRequestNudge: () => void;
    /** `floorId`: the floor the pin was tapped on, for several may have one of its id */
    onPlotRouteToLandmark: (lm: MapLandmark, floorId?: string) => void;
    /** the pin cards' "Open map" (MAP-499): which places have a map, and how to open one; none: no button */
    openPlace?: {
        hasMap: (placeId: string) => boolean;
        /** `exit`: the way out tapped, for the floor that leads back to it (MAP-574) */
        open: (placeId: string, cameFrom?: CameFrom, exit?: MapLandmark) => void;
    };
    /** one route through several pins, in visiting order */
    onPlotRouteThrough: (pins: MapLandmark[], label: string) => void;
    onTriggerWayfind: (action: Extract<ReplyAction, { kind: 'waypoint' }>) => void;
    onContinueNudgeInChat: (followUpPrompt?: string, tierOverride?: 1 | 2 | 3) => void;
    /** the lists whose rows are map cells, each a switch in Map Options (MAP-29) */
    cellLists: readonly CellList[];
    /** the cells to veil: the rows left of the lists switched on (MAP-29) */
    cellsLeft: ReadonlySet<string>;
    /** MAP-29: the cells of a list switched on whose state isn't read */
    cellsUnread: ReadonlySet<string>;
    /** the cells a list's tap opened the map on, at this place (MAP-30) */
    cellFocus: CellFocus | null;
    onCellFocusApplied: (seq: number) => void;
    getSpotHint: (
        lm: MapLandmark | null,
        svgPoint?: { u: number; v: number },
    ) => SpotHintPayload | null;
    onAskAiAboutSpot: (
        title: string,
        lm?: MapLandmark,
    ) => Promise<{ text: string; actions: ReplyAction[]; metaNote?: string } | null>;
}
