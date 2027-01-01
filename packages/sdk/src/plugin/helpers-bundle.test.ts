import path from 'node:path';
import * as esbuild from 'esbuild';
import { describe, expect, it } from 'vitest';
import * as sdkIndex from '../index.js';
import { sizeCap } from '../host/testing/size-cap.js';

/* TEMPLATE-36: a plugin that imports a helper from '@mabelguide/sdk' bundles none of zod, because the
 * helper doesn't share a file with a schema. Every function the index exports is built alone, the way
 * a plugin's live.js is, and must be free of zod unless it is named below. */
const ROOT = path.resolve(__dirname, '../../../..');
const INDEX = path.join(ROOT, 'packages/sdk/src/index.ts');

/* One helper of each kind a pack reaches for: conditions, row pins, pads, pins, status, chips, the
 * labels context. Their sizes together are capped below. */
const HELPERS = [
    'evaluate',
    'collectReferences',
    'createEvaluationContext',
    'findRowPin',
    'rowPinSites',
    'rowPinOrderProblems',
    'rowPinProblems',
    'PADS',
    'padButtonIds',
    'pinRuleMatchesAt',
    'isPinCollected',
    'isPinHidden',
    'findPinIcon',
    'walkthroughNow',
    'getMissionStatus',
    'getCollectibleStatus',
    'layoutSlotViews',
    'counterRowViews',
    'fillChipText',
    'getActiveChips',
    'noLabelsContext',
];

/* The functions that still carry zod, by the file they are defined in. Each is in a file that also
 * builds a schema, or that imports one: not yet split. Splitting a file takes its names off this list,
 * and the last test fails until it does. `isCoreInput` (plugin-package/manifest.ts) is one a game
 * plugin imports today (ps1). */
const NOT_YET_SPLIT: { file: string; names: string[] }[] = [
    { file: 'asset-refs.ts', names: ['builtAssetProblems'] },
    { file: 'assets.ts', names: ['floorplanToSvg', 'isValidAssetOutput'] },
    {
        file: 'catalogue/actor-filters.ts',
        names: [
            'choicePlaces',
            'actorFilterSites',
            'actorFilterDeclarationProblems',
            'actorFilterEntryProblems',
        ],
    },
    {
        file: 'catalogue/catalogue.ts',
        names: ['slotItemIds', 'slotItemId', 'conditionReferenceProblems', 'checkCatalogue'],
    },
    {
        file: 'catalogue/missions.ts',
        names: [
            'checkMissionSections',
            'findMissionWhere',
            'checkMissionFacts',
            'missionItemReferences',
            'checkMissions',
        ],
    },
    { file: 'catalogue/sites.ts', names: ['catalogueFlagRefs'] },
    { file: 'device-name.ts', names: ['deviceLabel'] },
    { file: 'facts.ts', names: ['entryFactProblems'] },
    {
        file: 'game-support/full-count/count-full.ts',
        names: ['countFullList', 'compareWithFullCount', 'fightsByChanceProblems'],
    },
    {
        file: 'game-support/full-count/open-list.ts',
        names: ['openFeatures', 'openList', 'openListLines'],
    },
    {
        file: 'game-support/game-support.ts',
        names: [
            'checkSupportBody',
            'parseGameSupportReadme',
            'countedMarksOf',
            'checkSupportAgainstCode',
            'renderSupportTable',
            'spliceSupportTable',
        ],
    },
    {
        file: 'game-support/support-count-schema.ts',
        names: ['isMoreThan', 'markForCount', 'countText', 'countProblem'],
    },
    { file: 'game-support/support-features-schema.ts', names: ['withAppGiven', 'featureProblems'] },
    {
        file: 'game-support/support-file.ts',
        names: [
            'parseSupportFile',
            'unfilledNotes',
            'fileFromSupport',
            'supportFromFile',
            'supportScore',
            'checkSupportFileExtras',
            'formatSupportJson',
        ],
    },
    {
        file: 'game-support/support-render.ts',
        names: ['renderGameSupportBlock', 'spliceGameSupportBlock', 'insertGameSupportBlock'],
    },
    { file: 'guide-pins.ts', names: ['catalogueRowPins'] },
    {
        file: 'guide.ts',
        names: [
            'getReferenceEntryStatus',
            'getStepStatus',
            'getChapterStatus',
            'belongsNow',
            'referenceNow',
            'guideSections',
            'guideConditionSites',
            'guideItemReferences',
            'guideFactProblems',
            'guideIdGroups',
        ],
    },
    { file: 'logic.ts', names: ['worldToMapPoint'] },
    { file: 'map/actor-cells.ts', names: ['actorsInDrawnCells', 'stateWithDrawnActors'] },
    { file: 'map/actor-notes.ts', names: ['actorNamed'] },
    { file: 'map/cells.ts', names: ['cellViewFor'] },
    { file: 'map/close-up.ts', names: ['closeUpBoxProblems'] },
    {
        file: 'map/room-shift.ts',
        names: ['roomShiftProblems', 'roomPlaceOn', 'playerWorldPosition'],
    },
    { file: 'map/room-things.ts', names: ['roomThingProblems'] },
    {
        file: 'mono.ts',
        names: ['monoAnswerJson', 'getMonoField', 'getMonoStatic', 'readMonoString'],
    },
    { file: 'names-matcher.ts', names: ['namesMatcher'] },
    {
        file: 'navigation.ts',
        names: ['navGraphFaults', 'navGraphFaultText', 'navGraphProblems', 'navReturnProblems'],
    },
    { file: 'network-access.ts', names: ['authorityText', 'authorityEndingText'] },
    { file: 'next-step.ts', names: ['findNextStep', 'readNext', 'walkthroughUnread'] },
    { file: 'pack/pack-code.ts', names: ['packToData', 'packViewsFor'] },
    { file: 'plugin-package/build-pin.ts', names: ['buildPin'] },
    {
        file: 'plugin-package/credits.ts',
        names: [
            'plainTextProblem',
            'plainText',
            'creditUrlProblem',
            'creditHost',
            'shownCredits',
            'shownAuthor',
        ],
    },
    { file: 'plugin-package/disc-regions.ts', names: ['discRegionIssues'] },
    {
        file: 'plugin-package/file-grants.ts',
        names: [
            'fileGrantKey',
            'gamesFileGrants',
            'pluginFileGrants',
            'unacceptedGrants',
            'patternWords',
            'fileLines',
            'fileLineKey',
            'fileGrantPermissions',
            'fileLineKeys',
        ],
    },
    {
        file: 'plugin-package/manifest.ts',
        names: ['dataFolderEnvProblem', 'downloadUrlProblem', 'downloadInputName', 'isCoreInput'],
    },
    {
        file: 'plugin-package/min-sdk.ts',
        names: ['minSdkProblem', 'minSdkProblemOfRaw', 'contractProblemOfRaw'],
    },
    {
        file: 'plugin-package/permissions.ts',
        names: ['pluginPermissions', 'addedPermissions', 'compareVersions'],
    },
    { file: 'plugin-package/plugins-api.ts', names: ['discMessage'] },
    {
        file: 'plugin-package/program-system.ts',
        names: ['programSystem', 'programSystems', 'worksWhere'],
    },
    { file: 'plugin-package/read-places.ts', names: ['mergedPlaces', 'readPlaces'] },
    { file: 'problems.ts', names: ['plainPluginText', 'schemaPathShape'] },
    {
        file: 'ref-manual.ts',
        names: [
            'manualProblems',
            'manualReachProblems',
            'manualSectionRevealed',
            'listedManualSections',
            'totalsOfAll',
        ],
    },
    {
        file: 'ref-pad.ts',
        names: [
            'entryPad',
            'padProblems',
            'padUses',
            'padSets',
            'buttonSummary',
            'padTapTargets',
            'rowRevealSites',
            'rowNeedRefs',
        ],
    },
    {
        file: 'registry.ts',
        names: [
            'effectiveLandmarkKind',
            'objectiveConflicts',
            'usesRetiredPinFields',
            'mergeLocalAssets',
            'mergeLocalManifest',
            'resolveLayerSvgUrl',
        ],
    },
    {
        file: 'signature.ts',
        names: ['parsePattern', 'findPattern', 'fieldBytes', 'resolveSignature'],
    },
    {
        file: 'spoilers.ts',
        names: [
            'saveReadIn',
            'spoilerView',
            'referenceFound',
            'reachFound',
            'missionFacts',
            'referenceFacts',
            'isMissionSectionWithheld',
            'isChipWithheld',
            'isFloorWithheld',
            'nameLists',
            'unseenNames',
            'shownNames',
            'entryName',
            'spoilerProblems',
            'reachedAreas',
        ],
    },
    { file: 'state/state-diff.ts', names: ['diffGameState'] },
    { file: 'state/state-limits.ts', names: ['boundedId', 'boundedText', 'boundedRecord'] },
    { file: 'types.ts', names: ['playReachedAfter', 'isPlaced', 'findInventoryContradiction'] },
    { file: 'unity-place.ts', names: ['readUnityPlaces'] },
    { file: 'walkthrough-reach.ts', names: ['walkthroughReach'] },
];
const CARRIES_ZOD = NOT_YET_SPLIT.flatMap(group => group.names).sort();

/* every function the index exports: a schema is an object, so it is not among them */
const FUNCTION_NAMES = Object.entries(sdkIndex)
    .filter(([, value]) => typeof value === 'function')
    .map(([name]) => name)
    .sort();

/* the bytes all of them weigh together: only ever lowered from here (60,563 before noLabelsContext joined, 62,931 after; 189,000 with zod). */
const HELPERS_BUNDLE_MAX_BYTES = 63_500;

/* Bundling takes a second or two; a loaded full check takes far more (spread-limit.test.ts). */
const BUILD_BUDGET_MS = 30_000;

async function bundleOf(names: string[]) {
    const built = await esbuild.build({
        stdin: {
            contents: [
                `import { ${names.join(', ')} } from ${JSON.stringify(INDEX)};`,
                `console.log(${names.join(', ')});`,
            ].join('\n'),
            resolveDir: ROOT,
            loader: 'ts',
        },
        bundle: true,
        write: false,
        metafile: true,
        platform: 'neutral',
        format: 'iife',
        target: 'es2022',
        mainFields: ['module', 'main'],
        logLevel: 'silent',
    });
    const out = Object.values(built.metafile.outputs)[0];
    if (!out) throw new Error('esbuild made no output');
    const zodFiles = Object.entries(out.inputs)
        .filter(
            ([file, { bytesInOutput }]) => file.includes('node_modules/zod/') && bytesInOutput > 0,
        )
        .map(([file]) => file);
    const bytes = built.outputFiles.reduce((sum, f) => sum + f.contents.byteLength, 0);
    const text = built.outputFiles.map(f => f.text).join('');
    const sdkFiles = Object.entries(out.inputs)
        .filter(
            ([file, { bytesInOutput }]) => file.startsWith('packages/sdk/') && bytesInOutput > 0,
        )
        .map(([file]) => file);
    return { zodFiles, bytes, text, sdkFiles };
}

/* Built one at a time: a bundle of all of them would hide which one brings zod in. */
async function namesCarryingZod(names: string[]) {
    const carrying: string[] = [];
    for (const name of names) {
        const { zodFiles } = await bundleOf([name]);
        if (zodFiles.length > 0) carrying.push(name);
    }
    return carrying;
}

describe('the sdk helpers a plugin imports', { timeout: BUILD_BUDGET_MS }, () => {
    it('every exported function is in the index, and every name on the list is one', () => {
        expect(CARRIES_ZOD.filter(name => !FUNCTION_NAMES.includes(name))).toEqual([]);
        expect(
            HELPERS.filter(
                name => typeof (sdkIndex as Record<string, unknown>)[name] === 'undefined',
            ),
        ).toEqual([]);
    });

    it('each bundles with none of zod in it unless named as not yet split (TEMPLATE-36)', async () => {
        const carrying = await namesCarryingZod(FUNCTION_NAMES);
        // a new one on the left is a helper that now shares a file with a schema; a missing one is a
        // split file whose names can come off the list
        expect(carrying).toEqual(CARRIES_ZOD);
    });

    it('all together stay under a size cap, which only goes down (TEMPLATE-36)', async () => {
        const { bytes, text } = await bundleOf(HELPERS);
        expect(bytes).toBeLessThanOrEqual(sizeCap(text, HELPERS_BUNDLE_MAX_BYTES));
    });
});
