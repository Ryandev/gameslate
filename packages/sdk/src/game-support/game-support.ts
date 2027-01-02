import { z } from 'zod';
import { checkLimitationsSection } from './limitations.js';
import { parseSupportYaml } from './yaml.js';
import { supportShape } from './support-shape.js';
import { markdownText } from './support-text.js';
import type { GameCapability } from '../types.js';
import type { GamePack } from '../pack/pack.js';
import { checkIconsAgainstCode } from './icons.js';
import { pinRuleMatchesAt } from '../map/pins.js';
import { effectiveLandmarkKind, type GameManifest, type MapLandmark } from '../registry.js';
import { guard } from '../guard.js';
import { countedMarks, type CountedMarks } from './support-counted.js';
import { reachableListIds } from '../counter-opens.js';

/*
 * Per-game README support specification: YAML frontmatter + required Markdown sections, validated
 * against the schema and cross-checked against the game's actual pack, live sources and asset
 * extractor, plus a generator for the parent folder's summary table.
 */

export const SUPPORT_TABLE_START = '<!-- mabel:support-table:start -->';
export const SUPPORT_TABLE_END = '<!-- mabel:support-table:end -->';

export const REQUIRED_SUPPORT_HEADINGS = [
    '## Builds & Asset Extraction',
    '## Map',
    '## Vitals, Inventory, Missions & Reference',
    '## Limitations',
    '## Verification',
] as const;

export { SupportBuildSchema } from './support-shape.js';

/* the README YAML's shape: each feature a plain true or false (support.json says it in three words) */
export const GameSupportSchema = supportShape(z.boolean());
export type GameSupport = z.infer<typeof GameSupportSchema>;

/** The five required sections in order and the Limitations rules: what a game's README body
 * must hold, whether its record is the YAML above it or a support.json beside it. */
export function checkSupportBody(body: string): string[] {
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
    return problems;
}

/** Parses a per-game `<game>/README.md` into its validated `GameSupport` spec and checks required headings. */
export function parseGameSupportReadme(markdown: string): {
    support: GameSupport;
    body: string;
    problems: string[];
} {
    const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(markdown);
    guard(match, 'missing YAML frontmatter ("--- ... ---") at start of README.md');
    const [, yamlBlock = '', body = ''] = match;
    const value = parseSupportYaml(yamlBlock);
    const parsed = GameSupportSchema.safeParse(value);
    if (!parsed.success) {
        const issues = parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ');
        throw new Error(`invalid support frontmatter: ${issues}`);
    }
    return { support: parsed.data, body, problems: checkSupportBody(body) };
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

/** What the code counts for a game, from its pack and the facts of the sources that serve it. */
export function countedMarksOf(ctx: SupportCodeContext): CountedMarks {
    return countedMarks({
        pack: ctx.pack,
        capabilities: ctx.sources.flatMap(s => s.capabilities),
        hasTimelines: ctx.hasTimelines,
    });
}

function checkPanelsAgainstCode(
    support: GameSupport,
    ctx: SupportCodeContext,
    problems: string[],
    fromRecord: boolean,
): void {
    const { catalogue } = ctx.pack;
    const counted = countedMarksOf(ctx);
    if (support.panels.inventory.items !== 'none' && counted['items.carried'] === 'no') {
        problems.push(
            `panels.inventory.items is "${support.panels.inventory.items}" but catalogue.items is empty and no source declares inventory`,
        );
    }
    const hasSide = counted['missions.side'] !== 'no';
    /* a README's YAML flag is as strict as before the count. A record's `partial` is `main: true`
     * (`flagsFromStates`), and the count already says `partial` for a walkthrough or objectives */
    const hasMain = fromRecord
        ? counted['missions.main'] !== 'no'
        : catalogue.missions.some(m => m.group !== 'side') ||
          ctx.sources.some(s => s.capabilities.includes('objectives'));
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
    if (support.panels.missions.collectibles !== (counted['missions.collectibles'] !== 'no')) {
        problems.push(
            `panels.missions.collectibles (${support.panels.missions.collectibles}) disagrees with catalogue.collectibles (${catalogue.collectibles.length} lists, ${reachableListIds(catalogue).size} that a player can open)`,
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
    const timelines = counted['missions.timeline'];
    if (timelines !== undefined && support.panels.timelines !== (timelines !== 'no')) {
        problems.push(
            `panels.timelines (${support.panels.timelines}) != Boolean(pack.ui?.timelines) (${timelines !== 'no'})`,
        );
    }
    checkIconsAgainstCode(support, ctx.pack, problems);
    const hasChips = counted['chat.suggestions'] !== 'no';
    if (support.panels.ai.chips !== hasChips) {
        problems.push(
            `panels.ai.chips (${support.panels.ai.chips}) != catalogue.chips (${hasChips})`,
        );
    }
}

/** Verifies that a game's README support spec agrees with its actual pack, sources, and extractor. */
export function checkSupportAgainstCode(
    support: GameSupport,
    ctx: SupportCodeContext,
    /** `record`: the flags come from a support.json record's states, not a README's YAML */
    from: { record: boolean } = { record: false },
): string[] {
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
    checkPanelsAgainstCode(support, ctx, problems, from.record);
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

/** The feature ids the record marks `partial`: a word printed from one of them says so (SUPPORT-67). */
type Partial = ReadonlySet<string>;

/** A feature's word, `<word> (partial)` when its record says partial. */
const wordFor = (partial: Partial, id: string, word: string): string =>
    partial.has(id) ? `${word} (partial)` : word;

function mapControlsCell(m: GameSupport['map'], partial: Partial): string {
    const parts = [
        m.controls.panZoom ? 'pan/zoom' : '',
        m.controls.rotate2d ? wordFor(partial, 'map.rotate', '2D rotate') : '',
        m.controls.tilt3d ? wordFor(partial, 'map.tilt3d', '3D tilt') : '',
    ].filter(Boolean);
    return parts.length > 0 ? parts.join(', ') : '—';
}

function liveMapCell(m: GameSupport['map'], partial: Partial): string {
    const parts: string[] = [];
    if (m.player.position) {
        const detail = [
            m.player.heading ? wordFor(partial, 'map.playerHeading', 'heading') : '',
            m.player.roomOrFloor ? wordFor(partial, 'map.floors', 'room') : '',
        ].filter(Boolean);
        const player = detail.length ? `player (${detail.join('+')})` : 'player';
        parts.push(wordFor(partial, 'map.playerPosition', player));
    }
    if (m.actors.enemies !== 'none') parts.push(`enemies (${m.actors.enemies})`);
    if (m.actors.npcs !== 'none') parts.push(`NPCs (${m.actors.npcs})`);
    if (m.actors.rivalsOrPlayers !== 'none') parts.push('rivals/players');
    return parts.length > 0 ? parts.join(', ') : '—';
}

/* every flag, the feature id its mark is and its word, in the order the cell lists them */
const PIN_WORDS: ReadonlyArray<{
    flag: keyof GameSupport['map']['pins'];
    id: string;
    word: string;
}> = [
    { flag: 'exits', id: 'map.exits', word: 'exits' },
    { flag: 'collectiblesOrItems', id: 'map.items', word: 'items' },
    { flag: 'objectives', id: 'missions.showOnMap', word: 'objectives' },
    { flag: 'pointsOfInterest', id: 'map.pointsOfInterest', word: 'POIs' },
    { flag: 'autoHideCollected', id: 'map.clearsFound', word: 'auto-hide' },
    { flag: 'wayfinding', id: 'map.routes', word: 'wayfind' },
    { flag: 'customNotes', id: 'map.notes', word: 'notes' },
];

function pinsCell(p: GameSupport['map']['pins'], partial: Partial): string {
    const parts = PIN_WORDS.filter(({ flag }) => p[flag]).map(({ id, word }) =>
        wordFor(partial, id, word),
    );
    return parts.length > 0 ? parts.join(', ') : '—';
}

const ICONS_CELL: Record<GameSupport['panels']['inventory']['icons'], string> = {
    extracted_hd: 'HD icons',
    rom: 'game icons',
    glyphs: '',
    none: '',
};

function invMissionsCell(panels: GameSupport['panels'], partial: Partial): string {
    const inv = [
        panels.inventory.items !== 'none' ? `items (${panels.inventory.items})` : '',
        panels.inventory.equipment ? wordFor(partial, 'items.equipment', 'gear') : '',
        /* with no item grid the counters are the inventory, so they're named beside the icons */
        panels.inventory.items === 'none' && panels.inventory.counters
            ? wordFor(partial, 'items.counts', 'counters')
            : '',
        ICONS_CELL[panels.inventory.icons],
    ].filter(Boolean);
    const mis = [
        panels.missions.main ? wordFor(partial, 'missions.main', 'main') : '',
        panels.missions.side ? wordFor(partial, 'missions.side', 'side') : '',
        panels.missions.collectibles
            ? wordFor(partial, 'missions.collectibles', 'collectibles')
            : '',
    ].filter(Boolean);
    const left = inv.length ? inv.join('+') : '—';
    const right = mis.length ? `missions (${mis.join('+')})` : 'no missions';
    return `${left}; ${right}`;
}

function refAiCell(panels: GameSupport['panels'], partial: Partial): string {
    const parts = [
        panels.reference.length > 0 ? `ref (${panels.reference.length})` : '',
        panels.timelines ? wordFor(partial, 'missions.timeline', 'timeline') : '',
        panels.ai.chips ? wordFor(partial, 'chat.suggestions', 'chips') : '',
        panels.ai.curatedHints ? wordFor(partial, 'chat.hints', 'hints') : '',
        panels.ai.wayfindNudges ? wordFor(partial, 'map.routes', 'wayfind UI') : '',
    ].filter(Boolean);
    return parts.length > 0 ? parts.join(', ') : '—';
}

const shortBuildId = (id: string): string =>
    /^[0-9a-f]{16,}$/i.test(id) ? `${id.slice(0, 8)}…` : id;

/** One game's row: its flags, and the ids of the features its record marks `partial` (SUPPORT-67). */
export interface SupportTableEntry {
    support: GameSupport;
    readmeRelPath: string;
    partialIds?: ReadonlySet<string>;
}

/** Renders a standard Markdown support table from a list of per-game support entries. */
export function renderSupportTable(entries: ReadonlyArray<SupportTableEntry>): string {
    const header = [
        '| Game | Builds | Map & Layers | Camera | Live on Map | Pins & Wayfind | Inventory & Missions | Ref & AI |',
        '|---|---|---|---|---|---|---|---|',
    ];
    const rows = entries.map(({ support: s, readmeRelPath, partialIds = new Set() }) => {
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
        return `| [${markdownText(s.title)}](${readmeRelPath}) | ${builds} | ${mapCol} | ${mapControlsCell(s.map, partialIds)} | ${liveMapCell(s.map, partialIds)} | ${pinsCell(s.map.pins, partialIds)} | ${invMissionsCell(s.panels, partialIds)} | ${refAiCell(s.panels, partialIds)} |`;
    });
    return [...header, ...rows].join('\n');
}

/** Replaces the region between SUPPORT_TABLE_START and SUPPORT_TABLE_END in a top-level README. */
export function spliceSupportTable(
    readmeMarkdown: string,
    entries: ReadonlyArray<SupportTableEntry>,
): string {
    const startIdx = readmeMarkdown.indexOf(SUPPORT_TABLE_START);
    const endIdx = readmeMarkdown.indexOf(SUPPORT_TABLE_END);
    guard(
        !(startIdx < 0) && !(endIdx < 0) && !(endIdx < startIdx),
        `README is missing ${SUPPORT_TABLE_START} ... ${SUPPORT_TABLE_END} markers`,
    );
    const table = renderSupportTable(entries);
    return `${readmeMarkdown.slice(0, startIdx + SUPPORT_TABLE_START.length)}\n\n${table}\n\n${readmeMarkdown.slice(endIdx)}`;
}
