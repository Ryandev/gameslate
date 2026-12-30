import type {
    Catalogue,
    CollectibleEntry,
    CollectibleSet,
    GameManifest,
    GameState,
    MapLandmark,
} from '@mabelguide/sdk';
import type { AskCompanion, WaypointAction } from '../settings/appConfig.js';
import { createEvaluationContext, getCounterView } from '@mabelguide/sdk';
import type { GuideContext } from '../prompt/guide-context.js';
import { ChecklistSheet } from '../widgets/ChecklistSheet.js';
import type { ChecklistNav } from '../widgets/ChecklistStack.js';
import { entryHasPlace, entryPlaceName } from '../widgets/checklist-rows.js';
import { NeedItems } from '../widgets/GuideBits.js';
import type { IconUrl } from '../widgets/common.js';

interface CollectiblesSheetProps {
    /** the lists a row may open, and Back (ITEMS-85, ITEMS-87) */
    nav: ChecklistNav;
    set: CollectibleSet;
    entries: CollectibleEntry[];
    gameState: GameState;
    manifest: GameManifest | null;
    locationTitle: string;
    hintTier: 1 | 2 | 3;
    chatEnabled: boolean;
    /** the pin on the current map that stands for this entry, if any */
    collectiblePin: (entry: CollectibleEntry) => { lm: MapLandmark; layerId: string } | null;
    onSetWaypoint: (action: WaypointAction) => void;
    onShowChat: () => void;
    askCompanion: AskCompanion;
    /** Items' "Hide items found" (ITEMS-22) */
    hideFound: boolean;
    onClose: () => void;
    catalogue: Catalogue;
    guide: GuideContext;
    iconUrl: IconUrl;
    /** opens the map on these cells (MAP-30) */
    onShowCells: (cells: readonly string[]) => void;
}

/** The set's total from the counter that totals it, as Inventory shows it (ITEMS-33). */
function setTotal(catalogue: Catalogue, set: CollectibleSet, state: GameState) {
    const counter = set.counter && catalogue.counters.find(c => c.id === set.counter);
    return counter ? getCounterView(counter, state) : null;
}

/** The checklist for one collectible set, with wayfind and ask-the-guide actions per entry. */
export function CollectiblesSheet(props: CollectiblesSheetProps) {
    const { set, gameState, manifest, locationTitle, collectiblePin } = props;
    const locName = entryPlaceName(manifest);
    return (
        <ChecklistSheet
            set={set}
            entries={props.entries}
            state={gameState}
            total={setTotal(props.catalogue, set, gameState)}
            locationName={locName}
            hasPlace={entryHasPlace(manifest)}
            currentLocationName={manifest?.locations?.[gameState.locationId]?.name}
            hideFound={props.hideFound}
            iconUrl={props.iconUrl}
            needItems={ids => (
                <NeedItems
                    guide={props.guide}
                    needs={ids}
                    state={gameState}
                    ctx={createEvaluationContext(props.catalogue, gameState)}
                />
            )}
            findWayfind={entry => {
                const pin = collectiblePin(entry);
                if (!pin) return null;
                return () => {
                    props.onClose();
                    props.onSetWaypoint({
                        kind: 'waypoint',
                        id: `wp-${pin.lm.id}`,
                        label: `Wayfind: ${entry.name}`,
                        targetName: `${set.noun} · ${entry.name}`,
                        landmarkId: pin.lm.id,
                        world: pin.lm.world,
                        layerId: pin.layerId,
                    });
                };
            }}
            onAsk={(entry, needs) => {
                const here = entry.locationId === gameState.locationId;
                const pin = here ? collectiblePin(entry) : null;
                props.onClose();
                if (props.chatEnabled) props.onShowChat();
                void props.askCompanion(
                    `I'm going for the ${set.noun} "${entry.name}" in ${locName(entry)}. ` +
                        (needs ? `The game's own logic says it needs: ${needs}. ` : '') +
                        (here
                            ? `I'm in ${locationTitle} right now. Give me step-by-step directions to it from here and how to get it.`
                            : `I'm currently in ${locationTitle}, a different area. Tell me the route to get to ${locName(entry)} from here (which exit to take first), then how to get it once I'm there.`),
                    { tier: props.hintTier, landmark: pin?.lm, offMapTarget: !here },
                );
            }}
            onClose={props.onClose}
            onShowCells={props.onShowCells}
            guide={props.guide}
            onOpenList={props.nav.onOpenList}
            canOpenList={props.nav.canOpenList}
            {...(props.nav.onBack ? { onBack: props.nav.onBack } : {})}
        />
    );
}
