/* The names the sdk's files hold since their schemas moved to `<name>-schema.ts` (TEMPLATE-34): what a
 * module exported before, and no more, so a helper the split made visible stays private. */
export type { StateDiff } from './state/state-diff.js';
export { diffGameState } from './state/state-diff-schema.js';
export {
    effectiveLandmarkKind,
    objectiveConflicts,
    mergeLocalAssets,
    mergeLocalManifest,
    resolveLayerSvgUrl,
    LEVELS_MAX,
    LEVEL_MAX_CHARS,
} from './registry.js';
export type { LocalMerge } from './registry.js';
export {
    usesRetiredPinFields,
    LandmarkKindSchema,
    LandmarkSchema,
    MapCellIdSchema,
    PlaceNameSchema,
    LevelsSchema,
    MapLayerSchema,
    LocationMapConfigSchema,
    SharedLayerSchema,
    ObjectiveMetaSchema,
    LocationMetaSchema,
    GameManifestSchema,
    HintNodeSchema,
    HintGraphSchema,
    LocalManifestSchema,
} from './registry-schema.js';
export type {
    LandmarkKind,
    MapLandmark,
    PlaceName,
    MapLayer,
    LocationMapConfig,
    SharedLayer,
    ObjectiveMeta,
    LocationMeta,
    GameManifest,
    HintNode,
    HintGraph,
    LocalManifest,
} from './registry-schema.js';
export { closeUpBoxProblems, CLOSE_UP_FROM_MAX, CLOSE_UP_IMAGES_MAX } from './map/close-up.js';
export { CloseUpSchema } from './map/close-up-schema.js';
export type { CloseUpImage, CloseUpCell, CloseUp } from './map/close-up-schema.js';
export { roomThingProblems, ROOM_THING_TEXT_MAX } from './map/room-things.js';
export { RoomThingKindSchema, RoomThingSchema } from './map/room-things-schema.js';
export type { RoomThingKind, RoomThing } from './map/room-things-schema.js';
export {
    catalogueFlagRefs,
    slotItemIds,
    slotItemId,
    conditionReferenceProblems,
    choicePlaces,
    actorFilterSites,
    actorFilterDeclarationProblems,
    actorFilterEntryProblems,
    MAX_ACTOR_FILTERS,
    checkMissionSections,
    findMissionWhere,
    checkMissionFacts,
    checkMissions,
    missionItemReferences,
    PIN_GLYPHS,
    PIN_DONE_WORDS,
} from './catalogue/catalogue.js';
export type { CounterRole, ActorNotesReference, PinDoneWord } from './catalogue/catalogue.js';
export {
    checkCatalogue,
    CatalogueIdSchema,
    ItemSchema,
    CounterSchema,
    LevelProgressSchema,
    VariantSchema,
    SlotSchema,
    LayoutSchema,
    CounterRowCellSchema,
    CollectibleEntrySchema,
    CollectibleSetSchema,
    ChipSchema,
    CatalogueSchema,
} from './catalogue/catalogue-schema.js';
export type {
    CatalogueItem,
    CatalogueCounter,
    LevelProgress,
    CatalogueSlot,
    CatalogueLayout,
    CounterRowCell,
    CollectibleEntry,
    CollectibleSet,
    CatalogueChip,
    Catalogue,
} from './catalogue/catalogue-schema.js';
export {
    getReferenceEntryStatus,
    getStepStatus,
    getChapterStatus,
    belongsNow,
    referenceNow,
    guideSections,
    guideConditionSites,
    guideItemReferences,
    guideFactProblems,
    guideIdGroups,
} from './guide.js';
export type { GuideStatus } from './guide.js';
export {
    ReferenceEntrySchema,
    ReferenceSectionSchema,
    StepShowSchema,
    WalkthroughStepSchema,
    WalkthroughChapterSchema,
    WalkthroughSchema,
} from './guide-schema.js';
export type {
    ReferenceEntry,
    ReferenceSection,
    StepShow,
    WalkthroughStep,
    WalkthroughChapter,
    Walkthrough,
} from './guide-schema.js';
export {
    manualProblems,
    manualReachProblems,
    manualSectionRevealed,
    listedManualSections,
    MANUAL_KINDS,
    MANUAL_SECTIONS_MAX,
    MANUAL_TITLE_MAX,
    MANUAL_CALLOUTS_MAX,
    CALLOUT_MIN_GAP,
    totalsOfAll,
} from './ref-manual.js';
export type { ManualRefs, ManualShown } from './ref-manual.js';
export {
    ManualKindSchema,
    ManualTotalsSchema,
    ManualCalloutSchema,
    ManualSectionSchema,
    ManualSchema,
} from './ref-manual-schema.js';
export type { ManualKind, ManualCallout, ManualSection, Manual } from './ref-manual-schema.js';
export {
    entryPad,
    padProblems,
    padUses,
    padSets,
    buttonSummary,
    padTapTargets,
    rowRevealSites,
    rowNeedRefs,
    ROW_WHEN_WORDS,
    ROW_WHEN_MAX,
    ROW_SHORT_MAX,
    ROW_BUTTONS_MAX,
    ROW_BUTTON_ID_MAX,
    SEQUENCE_WORDS,
    ROW_SEQUENCE_MAX,
    ROW_NEEDS_MAX,
    ROW_ALSO_MAX,
    ROW_ALSO_LENGTH,
} from './ref-pad.js';
export type { PadUse, PadUses, PadSet, PadTapTarget } from './ref-pad.js';
export { RowWhenSchema, ReferenceRowSchema } from './ref-pad-schema.js';
export type { RowWhen, ReferenceRow } from './ref-pad-schema.js';
export { findRowPin, rowPinOrderProblems, rowPinProblems, rowPinSites } from './row-pins.js';
export type { LabelledRowPins } from './row-pins.js';
export { RowPinsSchema, ViewRowPinsSchema } from './row-pins-schema.js';
export type { RowPin } from './row-pins-schema.js';
export {
    dataFolderEnvProblem,
    downloadUrlProblem,
    SDK_API,
    downloadInputName,
    REGISTRY_INPUT_NAME,
    isCoreInput,
    MAX_WASM_MODULES,
    VERSION_PATTERN,
    MIN_SDK_FLOOR,
    NO_EVERY_FILE_SDK,
    MAPS_SINCE_SDK,
    MABEL_IMPORT_SDK,
    SHA1S_SDK,
    HINT_WHEN_SDK,
    GAME_CODE_SDK,
    FILES_SDK,
    BUILD_VERSION_SDK,
    buildPin,
} from './plugin-package/manifest.js';
export type { BuildPin } from './plugin-package/manifest.js';
export {
    PluginIdSchema,
    PluginDownloadSchema,
    Sha1Schema,
    GameBuildSchema,
    WasmFileSchema,
    PluginVersionSchema,
    PluginBundleSchema,
    PluginManifestSchema,
    LIVE_FILES_SDK,
    Sha256Schema,
} from './plugin-package/manifest-schema.js';
export type {
    PluginDownload,
    GameBuild,
    PluginBundle,
    PluginManifest,
} from './plugin-package/manifest-schema.js';
export {
    floorplanToSvg,
    CELL_AREAS_ATTR,
    GROUND_ATTR,
    WALLS_ATTR,
    HEIGHTS_REACH_ATTR,
    NOTES_MAX_CHARS,
} from './assets.js';
export type { FloorplanDrawingOutput, AssetOutput, InputPick, InputFile } from './assets.js';
export {
    isValidAssetOutput,
    AssetIdSchema,
    AssetDescriptorSchema,
    AssetListSchema,
    FloorplanLayerSchema,
    FloorplanHeightsSchema,
    FloorplanDrawingSchema,
    ImagePurposeSchema,
    ImageEncodingSchema,
    AssetOutputSchema,
    AssetResultSchema,
} from './assets-schema.js';
export type {
    AssetDescriptor,
    AssetList,
    FloorplanLayer,
    FloorplanDrawing,
    ImagePurpose,
    ImageEncoding,
    AssetOutputWire,
} from './assets-schema.js';
export { floorplansFromOtherAssets, floorplanFile } from './asset-refs.js';
export type { AssetBuild } from './asset-refs.js';
export { builtAssetProblems } from './asset-refs-schema.js';
export { parsePattern, findPattern, fieldBytes, resolveSignature } from './signature.js';
export { SignatureSchema } from './signature-schema.js';
export type { Signature, ParsedSignature } from './signature-schema.js';
export { MOST_PLACE_READS, MOST_PLACE_PARENTS } from './unity-place.js';
export type { UnitySeen, UnityPlace, UnityPlaces } from './unity-place.js';
export { readUnityPlaces, UnityNativeSchema } from './unity-place-schema.js';
export type { UnityNativeOffsets, UnityNative } from './unity-place-schema.js';
export {
    featureEntries,
    FEATURE_VALUES,
    FEATURE_GROUPS,
    GROUP_LABEL,
    MAP_SUBGROUPS,
    MAP_SUBGROUP_LABEL,
    FEATURE_LIST,
    FEATURE_IDS,
    APP_GIVES_IDS,
    IDS_NOT_READ_FROM_PACK,
} from './game-support/support-features.js';
export type {
    FeatureValue,
    FeatureGroup,
    MapSubgroup,
    FeatureDef,
    FeatureId,
    FeatureEntry,
} from './game-support/support-features.js';
export * from './game-support/support-features-schema.js';
export * from './game-support/support-count-schema.js';
export {
    recordedCount,
    fightsByChanceProblems,
    uncheckedMarks,
} from './game-support/full-count/count-full.js';
export {
    countFullList,
    compareWithFullCount,
} from './game-support/full-count/count-full-schema.js';
export { leftOutLines } from './game-support/full-count/open-list.js';
export type { OpenFeature } from './game-support/full-count/open-list.js';
export { openFeatures, openListLines } from './game-support/full-count/open-list-schema.js';
export {
    supportFromFile,
    supportScore,
    checkSupportFileExtras,
    formatSupportJson,
    FeatureSchema,
    MIN_REASON_WORDS,
    FIRST_PLAYTHROUGH_DAY,
    unfilledNotes,
} from './game-support/support-file.js';
export type { Feature } from './game-support/support-file.js';
export {
    parseSupportFile,
    fileFromSupport,
    SupportLinkSchema,
    SupportFileSchema,
} from './game-support/support-file-schema.js';
export type { SupportFile } from './game-support/support-file-schema.js';
export * from './game-support/support-proof-schema.js';
export { markWithProof, applyProofs } from './game-support/support-proof.js';
export type { TestLookup, ProofChecks, MarkedFeature } from './game-support/support-proof.js';
export {
    plainPluginText,
    PLUGIN_FAULT_KINDS,
    HOST_HOOKS,
    MAX_PLUGIN_LINE,
    READER_REASONS,
    MAX_PLUGIN_SAID_CHARS,
} from './problems.js';
export {
    schemaPathShape,
    PluginFaultKindSchema,
    HostHookSchema,
    SchemaPathSchema,
    BuildIdSchema,
    PluginProblemSchema,
    CodePositionSchema,
    PageScriptSchema,
    ReaderReasonSchema,
    SourcePositionSchema,
    MapNotDrawnSchema,
    ProblemRecordSchema,
    ProblemStatusSchema,
    ProblemViewSchema,
    ProblemsResponseSchema,
    PluginSaidSchema,
    ProblemMessagesResponseSchema,
    PageProblemBodySchema,
    ReportedBodySchema,
} from './problems-schema.js';
export type {
    PluginFaultKind,
    HostHook,
    PluginProblem,
    CodePosition,
    ReaderReason,
    SourcePosition,
    MapNotDrawn,
    ProblemRecord,
    ProblemStatus,
    ProblemView,
    ProblemsResponse,
    ProblemMessagesResponse,
    PageProblemBody,
} from './problems-schema.js';
export * from './condition-schema.js';
export * from './device-name-schema.js';
export * from './facts-schema.js';
export * from './game-support/game-support-schema.js';
export * from './map/room-shift-schema.js';
export * from './mission-labels-schema.js';
export * from './mono-schema.js';
export * from './navigation-schema.js';
export * from './network-access-schema.js';
export * from './pack/pack-schema.js';
export * from './pads/index-schema.js';
export * from './pairing-schema.js';
export * from './plugin-package/credits-schema.js';
export * from './plugin-package/disc-regions-schema.js';
export * from './plugin-package/file-grants-schema.js';
export * from './plugin-package/min-sdk-schema.js';
export * from './plugin-package/permissions-schema.js';
export * from './plugin-package/plugins-api-schema.js';
export * from './plugin-package/program-system-schema.js';
export * from './plugin-package/read-places-schema.js';
export * from './sandbox-protocol-schema.js';
export * from './spoilers-schema.js';
export * from './state/state-limits-schema.js';
export * from './storage-schema.js';
export * from './theme/theme-schema.js';
export * from './types-schema.js';
export * from './uninstall-schema.js';
export * from './unsupported-version-schema.js';
export * from './updates-schema.js';
export * from './catalogue/actor-filters-schema.js';
export * from './catalogue/missions-schema.js';
export * from './catalogue/pin-categories-schema.js';
