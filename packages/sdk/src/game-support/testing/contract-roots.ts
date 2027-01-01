import {
    AssetOutputSchema,
    FloorplanDrawingSchema,
    FloorplanLayerSchema,
} from '../../assets-schema.js';
import {
    ActorFilterChoiceSchema,
    ActorFilterSchema,
} from '../../catalogue/actor-filters-schema.js';
import {
    CatalogueSchema,
    ChipSchema,
    CollectibleEntrySchema,
    CollectibleSetSchema,
    CounterRowCellSchema,
    CounterSchema,
    ItemSchema,
    LayoutSchema,
    LevelProgressSchema,
    SlotSchema,
    VariantSchema,
} from '../../catalogue/catalogue-schema.js';
import {
    MissionSchema,
    MissionSectionSchema,
    MissionStepSchema,
} from '../../catalogue/missions-schema.js';
import { PinCategorySchema, PinRuleSchema } from '../../catalogue/pin-categories-schema.js';
import { ConditionSchema, PackConditionSchema } from '../../condition-schema.js';
import { RewardSchema } from '../../facts-schema.js';
import {
    ReferenceEntrySchema,
    ReferenceSectionSchema,
    StepShowSchema,
    WalkthroughChapterSchema,
    WalkthroughSchema,
    WalkthroughStepSchema,
} from '../../guide-schema.js';
import { ActorDropSchema, ActorFactsSchema, ActorNotesFileSchema } from '../../map/actor-notes.js';
import { CloseUpSchema } from '../../map/close-up-schema.js';
import { PinNotesFileSchema } from '../../map/pin-notes.js';
import { RoomThingKindSchema, RoomThingSchema } from '../../map/room-things-schema.js';
import { MissionLabelsFileSchema } from '../../mission-labels-schema.js';
import { NavGraphSchema } from '../../navigation-schema.js';
import { PackDataSchema } from '../../pack/pack-schema.js';
import { PadIdSchema } from '../../pads/index-schema.js';
import { ManualSchema, ManualSectionSchema } from '../../ref-manual-schema.js';
import { ReferenceRowSchema } from '../../ref-pad-schema.js';
import {
    GameManifestSchema,
    HintGraphSchema,
    HintNodeSchema,
    LandmarkSchema,
    LocationMapConfigSchema,
    LocationMetaSchema,
    MapLayerSchema,
    ObjectiveMetaSchema,
    PlaceNameSchema,
    SharedLayerSchema,
} from '../../registry-schema.js';
import { RowPinsSchema } from '../../row-pins-schema.js';
import { PackThemeSchema } from '../../theme/theme-schema.js';
import {
    EnemyActorSchema,
    GameStateSchema,
    NpcActorSchema,
    PartnerSchema,
} from '../../types-schema.js';
import {
    PackViewsSchema,
    StatusStripViewSchema,
    TimelineEntrySchema,
    TimelineViewSchema,
} from '../../views.js';
import { contractPaths, type ContractRoots } from './contract-paths.js';

/*
 * What a game can give the app, whole (SUPPORT-48). The first eight are where a game's data comes in;
 * the rest are held in those, and named here so that their fields have short names. One that has no
 * name here is still read, under the field that holds it.
 */
const ROOTS: ContractRoots = {
    pack: PackDataSchema,
    views: PackViewsSchema,
    state: GameStateSchema,
    registry: GameManifestSchema,
    hints: HintGraphSchema,
    actorsFile: ActorNotesFileSchema,
    pinNotes: PinNotesFileSchema,
    asset: AssetOutputSchema,

    theme: PackThemeSchema,
    catalogue: CatalogueSchema,
    item: ItemSchema,
    counter: CounterSchema,
    counterRow: CounterRowCellSchema,
    levels: LevelProgressSchema,
    variant: VariantSchema,
    slot: SlotSchema,
    layout: LayoutSchema,
    set: CollectibleSetSchema,
    collectible: CollectibleEntrySchema,
    chip: ChipSchema,
    mission: MissionSchema,
    missionStep: MissionStepSchema,
    missionSection: MissionSectionSchema,
    missionLabels: MissionLabelsFileSchema,
    reward: RewardSchema,
    rowPin: RowPinsSchema,
    section: ReferenceSectionSchema,
    entry: ReferenceEntrySchema,
    row: ReferenceRowSchema,
    show: StepShowSchema,
    walkthrough: WalkthroughSchema,
    chapter: WalkthroughChapterSchema,
    step: WalkthroughStepSchema,
    manual: ManualSchema,
    page: ManualSectionSchema,
    pad: PadIdSchema,
    pinCategory: PinCategorySchema,
    pinRule: PinRuleSchema,
    filter: ActorFilterSchema,
    filterChoice: ActorFilterChoiceSchema,
    actor: ActorFactsSchema,
    drop: ActorDropSchema,
    roomThingKind: RoomThingKindSchema,
    roomThing: RoomThingSchema,

    place: LocationMetaSchema,
    objective: ObjectiveMetaSchema,
    map: LocationMapConfigSchema,
    layer: MapLayerSchema,
    sharedLayer: SharedLayerSchema,
    landmark: LandmarkSchema,
    placeName: PlaceNameSchema,
    closeUp: CloseUpSchema,
    hint: HintNodeSchema,

    drawing: FloorplanDrawingSchema,
    shape: FloorplanLayerSchema,
    nav: NavGraphSchema,
    enemy: EnemyActorSchema,
    npc: NpcActorSchema,
    partner: PartnerSchema,
    strip: StatusStripViewSchema,
    timeline: TimelineViewSchema,
    timelineEntry: TimelineEntrySchema,
};

/* an overworld is a layer, and a person an actor, with a field or two of their own */
const SAME_AS: Readonly<Record<string, string>> = { sharedLayer: 'layer', npc: 'enemy' };

/** Every field and closed word a game can fill in; one a schema shares with the one it is made from is
 * there once. `more` stands in for a contract that has gained something. */
export function gameContract(more: ContractRoots = {}): string[] {
    /* a root that `more` replaces is still not opened inside the others */
    const closed = [ConditionSchema, PackConditionSchema, ...Object.values(ROOTS)];
    const paths = contractPaths({ ...ROOTS, ...more }, closed);
    const all = new Set(paths);
    return paths.filter(path => {
        const root = path.split(/[.=]/)[0] ?? '';
        const twin = SAME_AS[root];
        return twin === undefined || !all.has(`${twin}${path.slice(root.length)}`);
    });
}
