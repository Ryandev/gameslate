import { z } from 'zod';
import { checkLimitationsSection } from './game-support-limitations.js';
import { parseSupportYaml } from './game-support-yaml.js';
import type { GameCapability } from './types.js';
import type { GamePack } from './pack.js';
import { checkIconsAgainstCode } from './game-support-icons.js';
import { pinRuleMatchesAt } from './pins.js';
import { effectiveLandmarkKind, type GameManifest, type MapLandmark } from './registry.js';

/*
 * Per-game README support specification: YAML frontmatter + required Markdown sections, validated
 * against the schema and cross-checked against the game's actual pack, live sources and asset
 * extractor, plus a generator for the parent folder's summary table.
 */

export const SUPPORT_TABLE_START = '<!-- gameslate:support-table:start -->';
export const SUPPORT_TABLE_END = '<!-- gameslate:support-table:end -->';

export const REQUIRED_SUPPORT_HEADINGS = [
    '## Builds & Asset Extraction',
    '## Map',
    '## Vitals, Inventory, Missions & Reference',
    '## Limitations',
    '## Verification',
] as const;

export const SupportBuildSchema = z.object({
    id: z.string().min(1),
    label: z.string().min(1),
    verification: z.enum([
        'live_played',
        'live_route',
        'tas_verified',
        /* runs of memory-card saves shared online (memory-offsets.md, "What each verification
         * label means"): the GameCube's and the PS3's route, sdk 0.5.9 */
        'shared_save',
        'attract_only',
        'unit_only',
    ]),
});

export const GameSupportSchema = z.object({
    gameId: z.string().min(1),
    title: z.string().min(1),
    builds: z.array(SupportBuildSchema).min(1),
    map: z.object({
        status: z.enum(['done', 'partial', 'puzzle_panel', 'open']),
        assetSource: z.enum(['local_rom', 'local_files', 'registry', 'none']),
        geometry: z.enum([
            '3d_mesh',
            'textured_2d',
            'vector_surfaces',
            'vector_walls',
            'route_lanes',
            'none',
        ]),
        layers: z.enum(['multi_floor', 'per_room', 'mode_switched', 'single', 'none']),
        controls: z.object({
            panZoom: z.boolean(),
            rotate2d: z.boolean(),
            tilt3d: z.boolean(),
        }),
        player: z.object({
            position: z.boolean(),
            heading: z.boolean(),
            roomOrFloor: z.boolean(),
        }),
        actors: z.object({
            enemies: z.enum(['tokens', 'dots', 'none']),
            npcs: z.enum(['tokens', 'dots', 'none']),
            rivalsOrPlayers: z.enum(['dots', 'none']),
        }),
        pins: z.object({
            exits: z.boolean(),
            collectiblesOrItems: z.boolean(),
            objectives: z.boolean(),
            /* plain `kind: 'poi'` pins with no done state (vehicles, signposts, shops): required, so
             * a pack upgrading the sdk says whether it has them rather than reading as "no" */
            pointsOfInterest: z.boolean(),
            autoHideCollected: z.boolean(),
            customNotes: z.boolean(),
            wayfinding: z.boolean(),
        }),
    }),
    panels: z.object({
        vitals: z.array(z.string().min(1)),
        inventory: z.object({
            items: z.enum(['full', 'partial', 'none']),
            equipment: z.boolean(),
            counters: z.boolean(),
            /** extracted_hd: a port's HD pack; rom: decoded from the game's own files (a cartridge
             * ROM's HUD and menu pictures); glyphs: drawn by the app; none */
            icons: z.enum(['extracted_hd', 'rom', 'glyphs', 'none']),
        }),
        missions: z.object({
            main: z.boolean(),
            side: z.boolean(),
            collectibles: z.boolean(),
        }),
        reference: z.array(z.string().min(1)),
        timelines: z.boolean(),
        ai: z.object({
            stateFacts: z.boolean(),
            chips: z.boolean(),
            curatedHints: z.boolean(),
            wayfindNudges: z.boolean(),
        }),
    }),
});
export type GameSupport = z.infer<typeof GameSupportSchema>;

/** Parses a per-game `<game>/README.md` into its validated `GameSupport` spec and checks required headings. */
export function parseGameSupportReadme(markdown: string): {
    support: GameSupport;
    body: string;
    problems: string[];
} {
    const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(markdown);
    if (!match) {
        throw new Error('missing YAML frontmatter ("--- ... ---") at start of README.md');
    }
    const [, yamlBlock = '', body = ''] = match;
    const value = parseSupportYaml(yamlBlock);
    const parsed = GameSupportSchema.safeParse(value);
    if (!parsed.success) {
        const issues = parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ');
        throw new Error(`invalid support frontmatter: ${issues}`);
    }
    const problems: string[] = [];
    let lastPos = -1;
    for (const heading of REQUIRED_SUPPORT_HEADINGS) {
        const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const hm = new RegExp(`^${escaped}\\s*$`, 'm').exec(body);
        if (!hm || hm.index === undefined) {
            problems.push(`missing required section "${heading}"`);
        } else if (hm.index < lastPos) {
            problems.push(`section "${heading}" is out of order`);
        } else {
            lastPos = hm.index;
        }
    }
    checkLimitationsSection(body, problems);
    return { support: parsed.data, body, problems };
}

export interface SupportCodeContext {
    pack: GamePack;
    sources: ReadonlyArray<{
        capabilities: readonly GameCapability[];
        supportedBuildIds: ReadonlyMap<string, { region: string }>;
    }>;
    hasAssetExtractor: boolean;
    /** Optional explicit timeline check (omitted for sandboxed packs whose `ui.timelines` is a host proxy). */
    hasTimelines?: boolean;
    /** The game's registry locations from the built plugin; omitted when it carries none. */
    registryLocations?: GameManifest['locations'];
}

/* a pin the app can mark collected or done from its own fields (web llm.ts `isLandmarkCollected`) */
const isTrackedPin = (pin: MapLandmark): boolean =>
    pin.collectedBy !== undefined || pin.requiresObjective !== undefined;

/*
 * One way only: pins extracted on the player's PC never reach the built plugin, so a game with no
 * plain poi pin in its registry may still have them and `pointsOfInterest: true` can't be refused.
 */
function checkPinsAgainstRegistry(
    support: GameSupport,
    ctx: SupportCodeContext,
    problems: string[],
): void {
    if (support.map.pins.pointsOfInterest || !ctx.registryLocations) return;
    const rules = ctx.pack.catalogue.pinRules.filter(r => r.collectedBy !== undefined);
    const plain: string[] = [];
    for (const [locationId, location] of Object.entries(ctx.registryLocations)) {
        for (const layer of location.map?.layers ?? []) {
            for (const pin of layer.landmarks) {
                if (effectiveLandmarkKind(pin) !== 'poi' || isTrackedPin(pin)) continue;
                /* rules see the effective kind, as the app's collected check passes it (web llm.ts) */
                const ref = { ...pin, kind: effectiveLandmarkKind(pin) };
                if (rules.some(r => pinRuleMatchesAt(r, ref, locationId))) continue;
                plain.push(`"${pin.label}" (${pin.id}) in ${locationId}/${layer.id}`);
            }
        }
    }
    if (plain.length > 0) {
        problems.push(
            `map.pins.pointsOfInterest is false but the registry has ${plain.length} poi pin${plain.length === 1 ? '' : 's'} with nothing to mark them collected or done (first: ${plain[0]})`,
        );
    }
}

function checkMapAgainstCode(
    support: GameSupport,
    ctx: SupportCodeContext,
    problems: string[],
): void {
    const hasMapCap = ctx.sources.some(s => s.capabilities.includes('map_2d'));
    const drawn = support.map.status === 'done' || support.map.status === 'partial';
    if (drawn && !hasMapCap) {
        problems.push(`map.status is "${support.map.status}" but no source declares map_2d`);
    }
    /* "partial" means some map is drawn: a live position alone leaves the game owed a map */
    if (drawn && support.map.geometry === 'none') {
        problems.push(
            `map.status is "${support.map.status}" but map.geometry is "none": nothing is drawn, so it stays "open"`,
        );
    }
    if (support.map.status === 'open' && hasMapCap) {
        problems.push('map.status is "open" but source already declares map_2d');
    }
    const needsLocal =
        support.map.assetSource === 'local_rom' || support.map.assetSource === 'local_files';
    if (needsLocal && !ctx.hasAssetExtractor) {
        problems.push(
            `map.assetSource is "${support.map.assetSource}" but no asset extractor is registered`,
        );
    }
    if (!needsLocal && ctx.hasAssetExtractor) {
        problems.push(
            `game has an asset extractor so map.assetSource should be local_rom or local_files`,
        );
    }
    if (support.map.controls.tilt3d && support.map.geometry !== '3d_mesh') {
        problems.push('map.controls.tilt3d may only be true when map.geometry is "3d_mesh"');
    }
}

function checkPanelsAgainstCode(
    support: GameSupport,
    ctx: SupportCodeContext,
    problems: string[],
): void {
    const { catalogue } = ctx.pack;
    const hasInvCap = ctx.sources.some(s => s.capabilities.includes('inventory'));
    if (support.panels.inventory.items !== 'none' && catalogue.items.length === 0 && !hasInvCap) {
        problems.push(
            `panels.inventory.items is "${support.panels.inventory.items}" but catalogue.items is empty and no source declares inventory`,
        );
    }
    const hasObjCap = ctx.sources.some(s => s.capabilities.includes('objectives'));
    const hasMain = catalogue.missions.some(m => m.group !== 'side') || hasObjCap;
    const hasSide = catalogue.missions.some(m => m.group === 'side');
    if (support.panels.missions.main && !hasMain) {
        problems.push(
            'panels.missions.main is true but neither main missions nor objectives capability exist',
        );
    }
    if (support.panels.missions.side !== hasSide) {
        problems.push(
            `panels.missions.side (${support.panels.missions.side}) disagrees with side missions in catalogue (${hasSide})`,
        );
    }
    if (support.panels.missions.collectibles !== catalogue.collectibles.length > 0) {
        problems.push(
            `panels.missions.collectibles (${support.panels.missions.collectibles}) disagrees with catalogue.collectibles (${catalogue.collectibles.length})`,
        );
    }
    /* Ref draws the actor-notes section after the catalogue's own (QUEST-09) */
    const actorRef = catalogue.actorNotes?.reference;
    const actualRef = [...catalogue.reference.map(r => r.id), ...(actorRef ? [actorRef.id] : [])];
    if (support.panels.reference.join(',') !== actualRef.join(',')) {
        problems.push(
            `panels.reference [${support.panels.reference.join(', ')}] != catalogue.reference [${actualRef.join(', ')}]`,
        );
    }
    if (ctx.hasTimelines !== undefined && support.panels.timelines !== ctx.hasTimelines) {
        problems.push(
            `panels.timelines (${support.panels.timelines}) != Boolean(pack.ui?.timelines) (${ctx.hasTimelines})`,
        );
    }
    checkIconsAgainstCode(support, ctx.pack, problems);
    if (support.panels.ai.chips !== catalogue.chips.length > 0) {
        problems.push(
            `panels.ai.chips (${support.panels.ai.chips}) != catalogue.chips (${catalogue.chips.length > 0})`,
        );
    }
}

/** Verifies that a game's README support spec agrees with its actual pack, sources, and extractor. */
export function checkSupportAgainstCode(support: GameSupport, ctx: SupportCodeContext): string[] {
    const problems: string[] = [];
    if (support.gameId !== ctx.pack.id) {
        problems.push(`gameId "${support.gameId}" != pack.id "${ctx.pack.id}"`);
    }
    const actualBuilds = new Set<string>();
    for (const s of ctx.sources) {
        for (const id of s.supportedBuildIds.keys()) actualBuilds.add(id);
    }
    const docBuilds = new Set(support.builds.map(b => b.id));
    for (const b of actualBuilds) {
        if (!docBuilds.has(b)) problems.push(`source build "${b}" is missing from README builds`);
    }
    for (const b of docBuilds) {
        if (!actualBuilds.has(b)) problems.push(`README build "${b}" is not in supportedBuildIds`);
    }
    checkMapAgainstCode(support, ctx, problems);
    checkPinsAgainstRegistry(support, ctx, problems);
    checkPanelsAgainstCode(support, ctx, problems);
    return problems;
}

const VERIFY_BADGE: Record<GameSupport['builds'][number]['verification'], string> = {
    live_played: 'live',
    live_route: 'live route',
    tas_verified: 'TAS',
    shared_save: 'shared saves',
    attract_only: 'attract',
    unit_only: 'unit',
};

const GEOM_LABEL: Record<GameSupport['map']['geometry'], string> = {
    '3d_mesh': '3D mesh + 2D',
    textured_2d: 'Textured 2D',
    vector_surfaces: '2D surfaces',
    vector_walls: '2D walls',
    route_lanes: '2D lanes',
    none: '—',
};

const LAYER_LABEL: Record<GameSupport['map']['layers'], string> = {
    multi_floor: 'multi-floor',
    per_room: 'per-room',
    mode_switched: 'per-mode',
    single: 'single',
    none: '',
};

function mapControlsCell(m: GameSupport['map']): string {
    const parts = [
        m.controls.panZoom ? 'pan/zoom' : '',
        m.controls.rotate2d ? '2D rotate' : '',
        m.controls.tilt3d ? '3D tilt' : '',
    ].filter(Boolean);
    return parts.length > 0 ? parts.join(', ') : '—';
}

function liveMapCell(m: GameSupport['map']): string {
    const parts: string[] = [];
    if (m.player.position) {
        const detail = [
            m.player.heading ? 'heading' : '',
            m.player.roomOrFloor ? 'room' : '',
        ].filter(Boolean);
        parts.push(detail.length ? `player (${detail.join('+')})` : 'player');
    }
    if (m.actors.enemies !== 'none') parts.push(`enemies (${m.actors.enemies})`);
    if (m.actors.npcs !== 'none') parts.push(`NPCs (${m.actors.npcs})`);
    if (m.actors.rivalsOrPlayers !== 'none') parts.push('rivals/players');
    return parts.length > 0 ? parts.join(', ') : '—';
}

/* every flag, in the order the cell lists them */
const PIN_LABEL: Record<keyof GameSupport['map']['pins'], string> = {
    exits: 'exits',
    collectiblesOrItems: 'items',
    objectives: 'objectives',
    pointsOfInterest: 'POIs',
    autoHideCollected: 'auto-hide',
    wayfinding: 'wayfind',
    customNotes: 'notes',
};

const isPinFlag = (key: string): key is keyof typeof PIN_LABEL => key in PIN_LABEL;

function pinsCell(p: GameSupport['map']['pins']): string {
    const parts = Object.entries(PIN_LABEL)
        .filter(([flag]) => isPinFlag(flag) && p[flag])
        .map(([, label]) => label);
    return parts.length > 0 ? parts.join(', ') : '—';
}

const ICONS_CELL: Record<GameSupport['panels']['inventory']['icons'], string> = {
    extracted_hd: 'HD icons',
    rom: 'game icons',
    glyphs: '',
    none: '',
};

function invMissionsCell(panels: GameSupport['panels']): string {
    const inv = [
        panels.inventory.items !== 'none' ? `items (${panels.inventory.items})` : '',
        panels.inventory.equipment ? 'gear' : '',
        /* with no item grid the counters are the inventory, so they're named beside the icons */
        panels.inventory.items === 'none' && panels.inventory.counters ? 'counters' : '',
        ICONS_CELL[panels.inventory.icons],
    ].filter(Boolean);
    const mis = [
        panels.missions.main ? 'main' : '',
        panels.missions.side ? 'side' : '',
        panels.missions.collectibles ? 'collectibles' : '',
    ].filter(Boolean);
    const left = inv.length ? inv.join('+') : '—';
    const right = mis.length ? `missions (${mis.join('+')})` : 'no missions';
    return `${left}; ${right}`;
}

function refAiCell(panels: GameSupport['panels']): string {
    const parts = [
        panels.reference.length > 0 ? `ref (${panels.reference.length})` : '',
        panels.timelines ? 'timeline' : '',
        panels.ai.chips ? 'chips' : '',
        panels.ai.curatedHints ? 'hints' : '',
        panels.ai.wayfindNudges ? 'wayfind UI' : '',
    ].filter(Boolean);
    return parts.length > 0 ? parts.join(', ') : '—';
}

const shortBuildId = (id: string): string =>
    /^[0-9a-f]{16,}$/i.test(id) ? `${id.slice(0, 8)}…` : id;

/** Renders a standard Markdown support table from a list of per-game support entries. */
export function renderSupportTable(
    entries: ReadonlyArray<{ support: GameSupport; readmeRelPath: string }>,
): string {
    const header = [
        '| Game | Builds | Map & Layers | Camera | Live on Map | Pins & Wayfind | Inventory & Missions | Ref & AI |',
        '|---|---|---|---|---|---|---|---|',
    ];
    const rows = entries.map(({ support: s, readmeRelPath }) => {
        const builds = s.builds
            .map(b => `\`${shortBuildId(b.id)}\` (${VERIFY_BADGE[b.verification]})`)
            .join(', ');
        const layer = LAYER_LABEL[s.map.layers];
        const mapCol =
            s.map.status === 'done' || s.map.status === 'partial'
                ? `${GEOM_LABEL[s.map.geometry]}${layer ? ` · ${layer}` : ''}`
                : s.map.status === 'puzzle_panel'
                  ? 'puzzle (n/a)'
                  : `_${s.map.status}_`;
        return `| [${s.title}](${readmeRelPath}) | ${builds} | ${mapCol} | ${mapControlsCell(s.map)} | ${liveMapCell(s.map)} | ${pinsCell(s.map.pins)} | ${invMissionsCell(s.panels)} | ${refAiCell(s.panels)} |`;
    });
    return [...header, ...rows].join('\n');
}

/** Replaces the region between SUPPORT_TABLE_START and SUPPORT_TABLE_END in a top-level README. */
export function spliceSupportTable(
    readmeMarkdown: string,
    entries: ReadonlyArray<{ support: GameSupport; readmeRelPath: string }>,
): string {
    const startIdx = readmeMarkdown.indexOf(SUPPORT_TABLE_START);
    const endIdx = readmeMarkdown.indexOf(SUPPORT_TABLE_END);
    if (startIdx < 0 || endIdx < 0 || endIdx < startIdx) {
        throw new Error(
            `README is missing ${SUPPORT_TABLE_START} ... ${SUPPORT_TABLE_END} markers`,
        );
    }
    const table = renderSupportTable(entries);
    return `${readmeMarkdown.slice(0, startIdx + SUPPORT_TABLE_START.length)}\n\n${table}\n\n${readmeMarkdown.slice(endIdx)}`;
}
