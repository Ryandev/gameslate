import { guideFor } from '../app-props.js';
import { collectiblePinOnMap } from '../chat/nudge.js';
import type { AppModel } from '../hooks/useAppModel.js';
import { showCellsOnMap } from '../map/map-cell-lists.js';
import { ChecklistStack } from '../widgets/ChecklistStack.js';
import { makeIconUrl } from '../widgets/common.js';
import { checklistSetOpenable } from '../widgets/inventory-spoilers.js';
import { loadedChecklistSets } from '../widgets/useCollectibleEntries.js';
import { CollectiblesSheet } from './CollectiblesSheet.js';

/** The checklist a counter or a row opened, over the page, and the lists it opens in turn. */
export function CollectibleSheetSlot({ m }: { m: AppModel }) {
    const {
        prefs,
        shell,
        gameState,
        setActivePanel,
        manifest,
        loc,
        locMap,
        collectibleLoad,
        setCollectSheet,
        chat,
        way,
        pack,
    } = m;
    const loaded = (id: string) =>
        collectibleLoad.status === 'ready' &&
        pack?.catalogue.collectibles.some(c => c.id === id) === true;
    if (!(pack && shell.collectSheet && gameState && loaded(shell.collectSheet))) return null;
    /* ITEMS-85: a row may open another list, over this one; Back returns to it (ITEMS-87) */
    return (
        <ChecklistStack
            key={shell.collectSheet}
            root={shell.collectSheet}
            canOpen={id =>
                loadedChecklistSets(collectibleLoad).has(id) &&
                checklistSetOpenable(m.spoilers.scope, pack.catalogue, gameState, id)
            }
            renderSheet={(id, nav) => {
                const sheetSet = pack.catalogue.collectibles.find(c => c.id === id);
                return sheetSet && collectibleLoad.status === 'ready' ? (
                    <CollectiblesSheet
                        nav={nav}
                        set={sheetSet}
                        entries={collectibleLoad.bySet[sheetSet.id] ?? []}
                        gameState={gameState}
                        manifest={manifest}
                        locationTitle={loc.locationTitle}
                        hintTier={prefs.chatOptions.hintTier}
                        chatEnabled={m.nav.enabledPanels.includes('chat')}
                        collectiblePin={entry =>
                            collectiblePinOnMap(locMap, gameState.locationId, entry)
                        }
                        onSetWaypoint={act => way.setWaypointFromAction(act)}
                        onShowChat={() => setActivePanel('chat')}
                        askCompanion={chat.askCompanion}
                        hideFound={prefs.inventoryOptions.hideFound}
                        onClose={() => setCollectSheet(null)}
                        onShowCells={cells =>
                            showCellsOnMap({
                                cells,
                                setId: sheetSet.id,
                                gameId: m.gameId,
                                locationId: gameState.locationId,
                                options: prefs.mapOptions,
                                setMapOptions: prefs.setMapOptions,
                                focusCells: shell.focusCells,
                                closeSheet: () => setCollectSheet(null),
                                showMap: () => setActivePanel('map'),
                            })
                        }
                        catalogue={pack.catalogue}
                        guide={guideFor(m)}
                        iconUrl={makeIconUrl(m.gameId, m.localAssets.icons, m.localAssets.imageExt)}
                    />
                ) : null;
            }}
        />
    );
}
