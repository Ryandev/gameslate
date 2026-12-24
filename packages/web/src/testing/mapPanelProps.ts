import type { MapPanelProps } from '../map/map-types.js';
import { oneLayerMap, pin, state } from './fixtures.js';

const noop = () => {};

/** A map panel's props for jsdom tests: one floor with a pin, no player, nothing open. */
export function mapPanelProps(over: Partial<MapPanelProps> = {}): MapPanelProps {
    return {
        registryBaseUrl: '/registry',
        gameId: 'game',
        localImageExt: 'webp',
        locationId: 'temple',
        mapsBuild: null,
        mapConfig: oneLayerMap([pin('target', { world: [80, 0, 80] })]),
        positionRef: { current: null },
        trailRef: { current: [] },
        gameState: state({ position: null }),
        manualDoneForGame: new Set(),
        pinRules: [],
        pinCategories: [],
        unitsPerMeter: 1,
        customPinsForLocation: [],
        onUpsertCustomPin: noop,
        onDeleteCustomPin: noop,
        onTogglePinDone: noop,
        onResetManualPins: noop,
        activeObjectiveIds: new Set(),
        activeObjectives: [],
        difficultyUnknown: false,
        objectives: {},
        mapOptions: {
            showUncollected: true,
            showSecrets: true,
            showEntryExits: true,
            showWalkedTrail: false,
            groupPinsBelowZoom: 2,
        },
        onChangeMapOptions: noop,
        optionsOpen: false,
        onToggleOptions: noop,
        place: { title: 'Street' },
        onDismissNudgeCard: noop,
        onUpgradeNudge: noop,
        onClearOverlay: noop,
        onRequestNudge: noop,
        onPlotRouteToLandmark: noop,
        onPlotRouteThrough: noop,
        onTriggerWayfind: noop,
        onContinueNudgeInChat: noop,
        cellLists: [],
        cellsLeft: new Set(),
        cellsUnread: new Set(),
        cellFocus: null,
        onCellFocusApplied: noop,
        getSpotHint: () => null,
        onAskAiAboutSpot: () => Promise.resolve(null),
        ...over,
    };
}
