import type { ReactNode } from 'react';
import type { GuideContext } from '../prompt/guide-context.js';
import {
    findCounterChecklist,
    spoilerKey,
    type CollectibleSet,
    type GameManifest,
    type PackData,
    type GameState,
    type PackFault,
} from '@mabelguide/sdk';
import { useId } from 'react';
import type { InventoryOptions } from '../settings/appConfig.js';
import { humanizeId } from '../settings/appConfig.js';
import { itemsShownElsewhere, makeIconUrl, type ImageExt } from '../widgets/common.js';
import { InventoryLayouts } from '../widgets/InventoryLayouts.js';
import { VitalsStrip } from '../widgets/VitalsStrip.js';
import type { Vital } from '../vitals.js';
import { levelProgressFor } from '../levelProgress.js';
import type { PanelChromeProps } from './PanelChrome.js';
import { OptionTogglesPopover } from './PanelChrome.js';
import {
    CounterIcon,
    CounterLabelRow,
    CounterPackReason,
    packErrorIds,
} from '../widgets/CounterIcon.js';
import { UnknownMark } from '../widgets/GuideBits.js';
import { counterSpoilerView } from '../widgets/inventory-spoilers.js';
import { RevealButton, UnseenMark, useSpoilers } from '../widgets/Spoilers.js';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import { PackPending } from '../widgets/PackPending.js';

export interface InventoryCounter {
    label: string;
    value: string;
    muted?: boolean;
    iconId?: string;
    /** the catalogue counter it shows: opens the collectible set that counter totals */
    counterId?: string;
    /** why `value` says "Pack error" (ITEMS-39, ITEMS-46) */
    packError?: PackFault;
}

interface InventoryPanelProps extends PanelChromeProps {
    /** the line that says the pictures need a rebuild (MAP-101), or nothing */
    rebuildNotice?: ReactNode;
    pack: PackData | undefined;
    /** the pack has not answered yet: its grids say so in their place (SHELL-30) */
    packLoading: boolean;
    gameId: string | null;
    gameState: GameState | null;
    manifest: GameManifest | null;
    localIcons: Set<string>;
    localImageExt: ImageExt;
    /** the collectible sets whose checklists can open (their entries have loaded) */
    checklistSets: ReadonlySet<string>;
    guide: GuideContext;
    options: InventoryOptions;
    onChangeOptions: (next: InventoryOptions) => void;
    /** the player's age or form, as the pack labels it (empty: none) */
    contextLabel: string;
    /** health and magic, at the head of the page */
    vitals: Vital[];
    counters: InventoryCounter[];
    /** undefined: the inventory isn't read now */
    sortedItems: string[] | undefined;
    onOpenSheet: (setId: string | null) => void;
    onAsk: (prompt: string) => void;
}

type InventoryOptionKey = keyof InventoryOptions;

function optionRows(pack: PackData | undefined): Array<readonly [InventoryOptionKey, string]> {
    return [
        ['showCounters', 'Key & token counters'],
        ['showEquipment', 'Gear'],
        ...(pack && pack.catalogue.inventoryLayouts.length > 0
            ? ([['showFieldManual', 'Status & capacity subscreen']] as const)
            : []),
        /* it hides in slot grids and checklists alike (ITEMS-22); what isn't found yet is the
         * spoiler level's (SPOILERS-01) */
        ...(pack &&
        (pack.catalogue.inventoryLayouts.length > 0 || pack.catalogue.collectibles.length > 0)
            ? ([['hideFound', 'Hide items found']] as const)
            : []),
        ['equippedFirst', 'Pin equipped items first'],
    ];
}

/* ITEMS-39: a pack's fault in the error colour, its reason on hover and on a line under it
 * (ITEMS-46), as Items' cards draw it (widgets/InventoryLayouts.tsx) */
function CounterValue({ counter: c, id }: { counter: InventoryCounter; id: string }) {
    if (c.packError !== undefined)
        return (
            <div id={id} className="counter-val is-pack-error" title={c.packError.reason}>
                {c.value}
            </div>
        );
    return <div className={`counter-val ${c.muted ? 'is-muted' : ''}`}>{c.value}</div>;
}

function CounterCell(props: {
    counter: InventoryCounter;
    iconSrc: string | null;
    sheetSet: CollectibleSet | undefined;
    onOpenSheet: (setId: string | null) => void;
}) {
    const { counter: c, iconSrc, sheetSet } = props;
    const className = `counter-cell ${sheetSet ? 'is-tappable' : ''}`;
    const ids = packErrorIds(useId());
    const body = (
        <>
            <div className="counter-top-row">
                <CounterValue counter={c} id={ids.value} />
                <CounterIcon src={iconSrc} muted={c.muted} />
            </div>
            <CounterLabelRow label={c.label} opens={Boolean(sheetSet)} />
            {c.packError !== undefined && (
                <CounterPackReason id={ids.reason} fault={c.packError.fault} />
            )}
        </>
    );
    if (!sheetSet) return <div className={className}>{body}</div>;
    return (
        <button
            className={className}
            type="button"
            aria-label={`${sheetSet.noun} checklist`}
            aria-describedby={c.packError !== undefined ? ids.describedBy : undefined}
            onClick={() => props.onOpenSheet(sheetSet.id)}
        >
            {body}
        </button>
    );
}

function EquipmentList(props: {
    items: string[] | undefined;
    gameId: string | null;
    gameState: GameState | null;
    manifest: GameManifest | null;
    localIcons: Set<string>;
    localImageExt: ImageExt;
    /** the page already draws the pack's own inventory: an empty list is left out (ITEMS-53) */
    packDrawsInventory: boolean;
    /** the pack is loaded and lists no items at all (ITEMS-100) */
    packListsNoItems: boolean;
}) {
    const { items, gameId, gameState, manifest, localIcons } = props;
    /* a read, empty list under a drawn inventory says nothing the page doesn't; an unread one
     * still says "Not tracked" (fail-loud) */
    if (items?.length === 0 && props.packDrawsInventory) return null;
    /* a game with no items has none to report: an unread list says nothing is wrong (ITEMS-100) */
    if (!items && props.packListsNoItems) return null;
    const iconUrl = makeIconUrl(gameId, localIcons, props.localImageExt);
    return (
        <div>
            <div className="sec-kicker">
                <span>Gear</span>
                {items ? (
                    <span>{items.length} Items</span>
                ) : (
                    <UnknownMark size={16} className="is-untracked" />
                )}
            </div>
            {!items ? (
                <p className="empty-note">The game isn't reporting its items right now.</p>
            ) : items.length > 0 ? (
                <div className="item-list">
                    {items.map(itemId => {
                        const label = manifest?.items[itemId]?.name ?? humanizeId(itemId);
                        const isEq = gameState?.equipped === itemId;
                        const iconSrc = iconUrl(itemId);
                        return (
                            <div key={itemId} className={`item-cell ${isEq ? 'eq' : ''}`}>
                                <span className="item-cell-left">
                                    {iconSrc && (
                                        <img
                                            src={iconSrc}
                                            alt=""
                                            className="item-hd-icon"
                                            loading="lazy"
                                        />
                                    )}
                                    <span>
                                        {label}
                                        {isEq && (
                                            <>
                                                {' '}
                                                <span className="visually-hidden">in use</span>
                                            </>
                                        )}
                                    </span>
                                </span>
                            </div>
                        );
                    })}
                </div>
            ) : (
                <p className="empty-note">No gear recorded yet.</p>
            )}
        </div>
    );
}

/* SPOILERS-21: a cell showing a counter is drawn as the level draws that counter's card: itself,
 * a "?" with its Reveal, or left out */
function cellView(props: InventoryPanelProps, scope: SpoilerScope, c: InventoryCounter) {
    const { pack, gameState } = props;
    if (c.counterId === undefined || !pack || !gameState) return 'shown';
    return counterSpoilerView(scope, pack.catalogue, gameState, c.counterId);
}

/* ITEMS-41: the loaded checklist a counter opens, the one it names or the set it totals */
function sheetSetOf(props: InventoryPanelProps, counterId: string | undefined) {
    if (counterId === undefined || !props.pack) return undefined;
    const set = findCounterChecklist(props.pack.catalogue, counterId);
    return set && props.checklistSets.has(set.id) ? set : undefined;
}

/* Counter cells; a counter opens the checklist it names or the set it totals. */
function CountersGrid(props: InventoryPanelProps) {
    const iconUrl = makeIconUrl(props.gameId, props.localIcons, props.localImageExt);
    const { scope } = useSpoilers();
    const cells = props.counters.flatMap(c => {
        const view = cellView(props, scope, c);
        return view === 'withheld' ? [] : [{ c, view }];
    });
    if (cells.length === 0) return null;
    return (
        <div className="counters-grid">
            {cells.map(({ c, view }) =>
                view === 'masked' && c.counterId !== undefined ? (
                    <UnseenCounterCell key={c.label} id={c.counterId} />
                ) : (
                    <CounterCell
                        key={c.label}
                        counter={c}
                        iconSrc={iconUrl(c.iconId)}
                        sheetSet={sheetSetOf(props, c.counterId)}
                        onOpenSheet={props.onOpenSheet}
                    />
                ),
            )}
        </div>
    );
}

/** A counter cell kept back: a "?" with its Reveal, no label or value (SPOILERS-21). */
function UnseenCounterCell({ id }: { id: string }) {
    return (
        <div className="counter-cell is-unseen" data-unseen={spoilerKey.counter(id)}>
            <UnseenMark />
            <RevealButton revealKey={spoilerKey.counter(id)} />
        </div>
    );
}

/* health and magic head the page, with the age or form; the place is the map's */
function InventoryHead(props: {
    vitals: Vital[];
    contextLabel: string;
    pack: PackData | undefined;
    gameState: GameState | null;
}) {
    const levelProgress = levelProgressFor(props.pack?.catalogue, props.gameState);
    if (props.vitals.length > 0 || levelProgress)
        return (
            <VitalsStrip
                vitals={props.vitals}
                context={props.contextLabel}
                levelProgress={levelProgress}
            />
        );
    if (!props.contextLabel) return null;
    return (
        <div className="vitals-strip">
            <span className="vital-context">{props.contextLabel}</span>
        </div>
    );
}

/* the pack's own slot grids and counter cards are on the page (ITEMS-53) */
function drawsPackInventory(props: InventoryPanelProps): boolean {
    return (
        props.pack !== undefined &&
        props.pack.catalogue.inventoryLayouts.length > 0 &&
        props.options.showFieldManual !== false &&
        props.gameState !== null
    );
}

/* a loaded pack with no items; a pack still loading is unknown, not empty (ITEMS-100) */
function listsNoItems(pack: PackData | undefined): boolean {
    return pack !== undefined && pack.catalogue.items.length === 0;
}

/** Inventory: counters, the pack's subscreen layouts, and the equipment list. */
export function InventoryPanel(props: InventoryPanelProps) {
    const { pack, gameId, gameState, localIcons, options } = props;
    /* pack: hide items already shown by a slot grid or a Reference entry */
    const shownElsewhere = pack ? itemsShownElsewhere(pack.catalogue, gameState) : null;
    const visibleEquipItems =
        shownElsewhere && options.showFieldManual !== false
            ? props.sortedItems?.filter(id => !shownElsewhere.has(id))
            : props.sortedItems;
    const packDrawsInventory = drawsPackInventory(props);
    return (
        <section className="standalone-panel inv-panel">
            <div className="p-body">
                {props.titleStrip}
                {props.rebuildNotice}
                {/* the options open in the column under the title, never pinned (SHELL-14) */}
                {props.openPanelOptions === 'inventory' && (
                    <OptionTogglesPopover
                        title="Inventory Options"
                        rows={optionRows(pack)}
                        options={options}
                        onChange={props.onChangeOptions}
                        onClose={() => props.setOpenPanelOptions(null)}
                    />
                )}
                <InventoryHead
                    vitals={props.vitals}
                    contextLabel={props.contextLabel}
                    pack={pack}
                    gameState={props.gameState}
                />

                {options.showCounters && props.counters.length > 0 && <CountersGrid {...props} />}

                {!pack && props.packLoading && options.showFieldManual !== false && (
                    <PackPending what="item grids" />
                )}

                {/* Game pack subscreen: counter cards and slot grids from the catalogue */}
                {pack && options.showFieldManual !== false && gameState && (
                    <InventoryLayouts
                        catalogue={pack.catalogue}
                        state={gameState}
                        iconUrl={makeIconUrl(gameId, localIcons, props.localImageExt)}
                        checklistSets={props.checklistSets}
                        guide={props.guide}
                        hideFound={options.hideFound}
                        onAsk={props.onAsk}
                        onOpenCounter={counterId =>
                            props.onOpenSheet(
                                findCounterChecklist(pack.catalogue, counterId)?.id ?? null,
                            )
                        }
                    />
                )}

                {options.showEquipment && (
                    <EquipmentList
                        items={visibleEquipItems}
                        gameId={gameId}
                        gameState={gameState}
                        manifest={props.manifest}
                        localIcons={localIcons}
                        localImageExt={props.localImageExt}
                        packDrawsInventory={packDrawsInventory}
                        packListsNoItems={listsNoItems(pack)}
                    />
                )}
            </div>
        </section>
    );
}
