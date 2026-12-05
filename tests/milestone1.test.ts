import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import mmPack from '../games/2ship2harkinian/pack.js';
import pdPack from '../games/perfect-dark/pack.js';
import sohPack from '../games/ship-of-harkinian/pack.js';
import {
    filterHintGraph,
    GameManifestSchema,
    getActiveObjectivesForDifficulty,
    getObjectiveStatus,
    HintGraphSchema,
    mapPointToWorld,
    RegistryIndexSchema,
    selectMapLayer,
    ServerWsMessageSchema,
    signedTriangleArea2D,
    worldToMapPoint,
    type ServerWsMessage,
    type Catalogue,
    type GameState,
    variantShuffling,
} from '@gameslate/sdk';
import { parsePeFile } from '@gameslate/sources';
import { decodeTwoShipSnapshot } from '../games/2ship2harkinian/decode.js';
import { MM_SCENE_IDS } from '../games/2ship2harkinian/ids.js';
import { PD_ALL_STAGE_FLAGS } from '../games/perfect-dark/data/stage-flags.js';
import { decodePerfectDarkSnapshot } from '../games/perfect-dark/decode.js';
import { decodeSohSnapshot } from '../games/ship-of-harkinian/decode.js';
import { OOT_SCENE_IDS } from '../games/ship-of-harkinian/ids.js';
import { decodeTimeSplitters2Snapshot } from '../games/timesplitters-2/decode.js';
import { TS2_ITEM_IDS, TS2_LEVEL_IDS } from '../games/timesplitters-2/ids.js';
import { GameSlateDaemon } from '@gameslate/daemon';
import { encodeQrMatrix } from '../packages/web/src/qr.js';
import {
    cleanPersistedTurns,
    getLandmarkDoneState,
    sanitizeChatHistoryForLlm,
    stripTrailTagForDisplay,
} from '../packages/web/src/llm.js';
import { resolveTrailFromReplyOrQuery } from '../packages/web/src/reply-actions.js';
import { projectWorldToMap3D, unprojectMap3DToWorld } from '../packages/web/src/map-projection.js';
import {
    evaluateMmBomberSchedule,
    formatTerminaClock,
    MM_MASK_GUIDE,
    MM_OCARINA_SONGS,
    MM_OWL_STATUES,
    MM_PAUSE_MASK_GRID_24,
} from '../games/2ship2harkinian/schedule.js';
import { actorLabelToSlug } from '../packages/web/src/actorSlug.js';

/* Every frame the daemon sends must match the protocol schema the web app parses with. */
type WsMsg = ServerWsMessage;
const wsJson = (d: WebSocket.RawData): WsMsg => {
    const buf = Buffer.isBuffer(d) ? d : Array.isArray(d) ? Buffer.concat(d) : Buffer.from(d);
    return ServerWsMessageSchema.parse(JSON.parse(buf.toString('utf8')));
};
type WsMsgOf<T extends WsMsg['type']> = Extract<WsMsg, { type: T }>;
const framesOf = <T extends WsMsg['type']>(msgs: readonly WsMsg[], type: T): WsMsgOf<T>[] =>
    msgs.filter((m): m is WsMsgOf<T> => m.type === type);
/** The first / last frame of a type; throws (failing the test) when none arrived. */
function firstMsg<T extends WsMsg['type']>(msgs: readonly WsMsg[], type: T): WsMsgOf<T> {
    const found = framesOf(msgs, type)[0];
    if (!found) throw new Error(`no ${type} frame received`);
    return found;
}
function lastMsg<T extends WsMsg['type']>(msgs: readonly WsMsg[], type: T): WsMsgOf<T> {
    const found = framesOf(msgs, type).pop();
    if (!found) throw new Error(`no ${type} frame received`);
    return found;
}
/* Upstream stubs see only string URLs from the daemon, but accept everything fetch does. */
const requestUrl = (input: string | URL | Request): string =>
    typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

const REGISTRY_DIR = process.env.GAMESLATE_REGISTRY_DIR
    ? path.resolve(process.env.GAMESLATE_REGISTRY_DIR)
    : path.resolve(__dirname, '../../gameslate-registry');

describe('Layer 1 & Security: gameslate-registry schemas, SHA-256 hashes & SVG XSS linter (C1, H11)', () => {
    it('validates index.json, manifests, hint graphs, and channels.json SHA-256 hashes', () => {
        const indexRaw = JSON.parse(fs.readFileSync(path.join(REGISTRY_DIR, 'index.json'), 'utf8'));
        const index = RegistryIndexSchema.parse(indexRaw);

        const channels = JSON.parse(
            fs.readFileSync(path.join(REGISTRY_DIR, 'channels.json'), 'utf8'),
        );
        const fileHashes: Record<string, string> = channels.channels.stable.files;

        for (const [relPath, expectedHash] of Object.entries(fileHashes)) {
            const full = path.join(REGISTRY_DIR, relPath);
            expect(fs.existsSync(full), `Missing hashed file ${relPath}`).toBe(true);
            const actual = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
            expect(actual, `SHA-256 mismatch for ${relPath}`).toBe(expectedHash);
        }

        for (const [gameId, entry] of Object.entries(index.games)) {
            const mRaw = JSON.parse(
                fs.readFileSync(path.join(REGISTRY_DIR, entry.manifest), 'utf8'),
            );
            const manifest = GameManifestSchema.parse(mRaw);
            expect(manifest.gameId).toBe(gameId);

            const hRaw = JSON.parse(fs.readFileSync(path.join(REGISTRY_DIR, entry.hints), 'utf8'));
            const hints = HintGraphSchema.parse(hRaw);
            expect(hints.gameId).toBe(gameId);
        }
    });

    it('rejects any inline script, event handler, or foreignObject in registry SVGs (C1)', () => {
        const allowedTags = new Set([
            'svg',
            'g',
            'path',
            'polygon',
            'polyline',
            'rect',
            'circle',
            'line',
            'text',
            'title',
        ]);

        const gameSlugs = [
            'perfect-dark',
            'ship-of-harkinian',
            '2ship2harkinian',
            'timesplitters-2',
        ];
        let totalSvgs = 0;

        for (const slug of gameSlugs) {
            const mapsDir = path.join(REGISTRY_DIR, `games/${slug}/maps`);
            const svgFiles = fs.readdirSync(mapsDir).filter(f => f.endsWith('.svg'));
            expect(svgFiles.length, `Expected >=2 SVGs in ${slug}`).toBeGreaterThanOrEqual(2);
            totalSvgs += svgFiles.length;

            for (const fn of svgFiles) {
                const content = fs.readFileSync(path.join(mapsDir, fn), 'utf8');
                expect(content).not.toMatch(/on[a-z]+\s*=/i);
                expect(content).not.toMatch(/javascript:/i);
                expect(content).not.toMatch(/<script/i);
                expect(content).not.toMatch(/<foreignObject/i);
                expect(content).not.toMatch(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/);

                const tagMatches = content.matchAll(/<\/?([a-zA-Z0-9:-]+)/g);
                for (const m of tagMatches) {
                    expect(
                        allowedTags.has(m[1]),
                        `Disallowed SVG tag <${m[1]}> in ${slug}/${fn}`,
                    ).toBe(true);
                }
            }
        }
        expect(totalSvgs).toBeGreaterThanOrEqual(80);
    });
});

describe('Layer 2: Map landmark bounds, signed-area orientation & room-first floor selection (H6, M7)', () => {
    const pdManifest = GameManifestSchema.parse(
        JSON.parse(
            fs.readFileSync(path.join(REGISTRY_DIR, 'games/perfect-dark/manifest.json'), 'utf8'),
        ),
    );
    const chicagoMap = pdManifest.locations.chicago.map!;
    const streetsLayer = chicagoMap.layers.find(l => l.id === 'chicago-streets')!;

    it('projects all Chicago landmarks inside viewBox and preserves non-mirrored signed orientation', () => {
        const [vbW, vbH] = chicagoMap.viewBox;
        for (const lm of streetsLayer.landmarks) {
            const p = worldToMapPoint(streetsLayer, {
                x: lm.world[0],
                y: lm.world[1],
                z: lm.world[2],
                headingDeg: 0,
            });
            expect(p.u, `Landmark ${lm.id} u out of bounds`).toBeGreaterThan(20);
            expect(p.u, `Landmark ${lm.id} u out of bounds`).toBeLessThan(vbW - 20);
            expect(p.v, `Landmark ${lm.id} v out of bounds`).toBeGreaterThan(20);
            expect(p.v, `Landmark ${lm.id} v out of bounds`).toBeLessThan(vbH - 20);
        }

        // Signed triangle area orientation test across 3 non-collinear landmarks (M7)
        const [l0, l1, l2] = streetsLayer.landmarks;
        const worldArea = signedTriangleArea2D(
            { x: l0.world[0], y: l0.world[2] },
            { x: l1.world[0], y: l1.world[2] },
            { x: l2.world[0], y: l2.world[2] },
        );
        const uv0 = worldToMapPoint(streetsLayer, {
            x: l0.world[0],
            y: l0.world[1],
            z: l0.world[2],
            headingDeg: 0,
        });
        const uv1 = worldToMapPoint(streetsLayer, {
            x: l1.world[0],
            y: l1.world[1],
            z: l1.world[2],
            headingDeg: 0,
        });
        const uv2 = worldToMapPoint(streetsLayer, {
            x: l2.world[0],
            y: l2.world[1],
            z: l2.world[2],
            headingDeg: 0,
        });
        const svgArea = signedTriangleArea2D(
            { x: uv0.u, y: uv0.v },
            { x: uv1.u, y: uv1.v },
            { x: uv2.u, y: uv2.v },
        );
        expect(Math.abs(svgArea)).toBeGreaterThan(1000);
        expect(Math.sign(svgArea)).toBe(Math.sign(worldArea));

        // Verified live in Chicago: walking along vv_theta=194.6° moves (+X, -Z) (~14.6° right of North),
        // and turning right to vv_theta=298.3° rotates clockwise to ~118.3° (facing East-Southeast).
        const hWalk = worldToMapPoint(streetsLayer, {
            x: 417.4,
            y: 159,
            z: 3358.9,
            headingDeg: 194.6,
        });
        const hTurnRight = worldToMapPoint(streetsLayer, {
            x: 612,
            y: 157.6,
            z: 2506.4,
            headingDeg: 298.3,
        });
        expect(hWalk.screenHeadingDeg).toBeCloseTo(14.6, 1);
        expect(hTurnRight.screenHeadingDeg).toBeCloseTo(118.3, 1);
    });

    it('selects layers by roomId first, uses yRange on shared stairs Room 14, and enforces 500ms hysteresis', () => {
        const s1 = selectMapLayer(
            chicagoMap,
            { x: 528, y: 77, z: 3494, headingDeg: 0, roomId: 103 },
            null,
            1000,
        );
        expect(s1.layerId).toBe('chicago-streets');

        // Hysteresis holds layer at t=1200ms (<500ms), switches at t=1600ms
        const s2Hold = selectMapLayer(
            chicagoMap,
            { x: -300, y: -711, z: 600, headingDeg: 0, roomId: 5 },
            s1,
            1200,
        );
        expect(s2Hold.layerId).toBe('chicago-streets');

        const s2Switch = selectMapLayer(
            chicagoMap,
            { x: -300, y: -711, z: 600, headingDeg: 0, roomId: 5 },
            s1,
            1600,
        );
        expect(s2Switch.layerId).toBe('chicago-drains');

        // Shared staircase Room 14 breaks ties using Y coordinate
        const stairTop = selectMapLayer(
            chicagoMap,
            { x: 0, y: -50, z: -200, headingDeg: 0, roomId: 14 },
            null,
            3000,
        );
        expect(stairTop.layerId).toBe('chicago-streets');
        const stairBot = selectMapLayer(
            chicagoMap,
            { x: 0, y: -600, z: -200, headingDeg: 0, roomId: 14 },
            null,
            3000,
        );
        expect(stairBot.layerId).toBe('chicago-drains');
    });

    it('validates all 22 playable Perfect Dark stages, multi-floor SVG layers, landmarks, and non-monotonic objectives', () => {
        const playableLocs = Object.entries(pdManifest.locations).filter(([, loc]) =>
            Boolean(loc.map),
        );
        expect(playableLocs.length).toBe(22);

        for (const [locId, loc] of playableLocs) {
            const map = loc.map!;
            const [vbW, vbH] = map.viewBox;
            expect(map.layers.length, `No layers for ${locId}`).toBeGreaterThanOrEqual(1);

            for (const layer of map.layers) {
                const svgPath = path.join(REGISTRY_DIR, layer.svg);
                expect(fs.existsSync(svgPath), `Missing SVG ${layer.svg} for ${locId}`).toBe(true);
                expect(
                    layer.landmarks.length,
                    `Need >=3 landmarks on ${layer.id}`,
                ).toBeGreaterThanOrEqual(3);

                for (const lm of layer.landmarks) {
                    const p = worldToMapPoint(layer, {
                        x: lm.world[0],
                        y: lm.world[1],
                        z: lm.world[2],
                        headingDeg: 0,
                    });
                    expect(p.u, `${layer.id}:${lm.id} u=${p.u} out of bounds`).toBeGreaterThan(15);
                    expect(p.u, `${layer.id}:${lm.id} u=${p.u} out of bounds`).toBeLessThan(
                        vbW - 15,
                    );
                    expect(p.v, `${layer.id}:${lm.id} v=${p.v} out of bounds`).toBeGreaterThan(15);
                    expect(p.v, `${layer.id}:${lm.id} v=${p.v} out of bounds`).toBeLessThan(
                        vbH - 15,
                    );
                }

                const [l0, l1, l2] = layer.landmarks;
                const worldArea = signedTriangleArea2D(
                    { x: l0.world[0], y: l0.world[2] },
                    { x: l1.world[0], y: l1.world[2] },
                    { x: l2.world[0], y: l2.world[2] },
                );
                const uv0 = worldToMapPoint(layer, {
                    x: l0.world[0],
                    y: l0.world[1],
                    z: l0.world[2],
                    headingDeg: 0,
                });
                const uv1 = worldToMapPoint(layer, {
                    x: l1.world[0],
                    y: l1.world[1],
                    z: l1.world[2],
                    headingDeg: 0,
                });
                const uv2 = worldToMapPoint(layer, {
                    x: l2.world[0],
                    y: l2.world[1],
                    z: l2.world[2],
                    headingDeg: 0,
                });
                const svgArea = signedTriangleArea2D(
                    { x: uv0.u, y: uv0.v },
                    { x: uv1.u, y: uv1.v },
                    { x: uv2.u, y: uv2.v },
                );
                expect(Math.abs(svgArea), `Collinear landmarks on ${layer.id}`).toBeGreaterThan(
                    150,
                );
                expect(Math.sign(svgArea), `Mirrored orientation on ${layer.id}`).toBe(
                    Math.sign(worldArea),
                );
            }
        }

        // Non-monotonic difficulty objectives in Defection (obj_4 Agent-only) and Villa (obj_0 Agent/SA-only)
        expect(
            getActiveObjectivesForDifficulty(pdManifest, 'defection', 'agent').map(o => o.id),
        ).toEqual(['obj_4']);
        expect(
            getActiveObjectivesForDifficulty(pdManifest, 'defection', 'special_agent').map(
                o => o.id,
            ),
        ).toEqual(['obj_0', 'obj_1', 'obj_3', 'obj_5']);
        expect(
            getActiveObjectivesForDifficulty(pdManifest, 'defection', 'perfect_agent').map(
                o => o.id,
            ),
        ).toEqual(['obj_0', 'obj_1', 'obj_2', 'obj_3', 'obj_5']);

        expect(
            getActiveObjectivesForDifficulty(pdManifest, 'villa', 'agent').map(o => o.id),
        ).toContain('obj_0');
        expect(
            getActiveObjectivesForDifficulty(pdManifest, 'villa', 'special_agent').map(o => o.id),
        ).toContain('obj_0');
        expect(
            getActiveObjectivesForDifficulty(pdManifest, 'villa', 'perfect_agent').map(o => o.id),
        ).not.toContain('obj_0');

        // Verify compiler-extracted objective & entry pins across Perfect Dark stages
        const defPins = pdManifest.locations.defection.map!.layers.flatMap(l =>
            l.landmarks.filter(lm => lm.kind !== 'calibration'),
        );
        expect(defPins.some(lm => lm.kind === 'objective' && Boolean(lm.requiresObjective))).toBe(
            true,
        );
        expect(defPins.some(lm => lm.kind === 'entry')).toBe(true);
    });
});

/* Hints are withheld unless the pack's declared variant says items are where the game put them. */
const hintOpts = (state: GameState, catalogue: Catalogue) => ({
    shuffled: variantShuffling(state, catalogue) !== 'plain',
});

describe('Layer 1: Perfect Dark snapshot decoder & spoiler-safe gated hint filtering (C7, H3)', () => {
    const pdHints = HintGraphSchema.parse(
        JSON.parse(
            fs.readFileSync(path.join(REGISTRY_DIR, 'games/perfect-dark/hints.json'), 'utf8'),
        ),
    );

    it('decodes Chicago Special Agent state and filters hints strictly by flags, difficulty & tier', () => {
        const state = decodePerfectDarkSnapshot({
            timestamp: 1795685000000,
            frame: 420,
            stageNum: 0x1d, // STAGE_CHICAGO
            difficulty: 1, // DIFF_SA
            stageFlags: 0x00000800, // STAGEFLAG_TAXI_REPROGRAMMED
            tickMode: 1,
            inCutscene: 0,
            pauseMode: 0,
            health: 1.0,
            armour: 0.5,
            pos: { x: -1412, y: -75, z: 1930 },
            thetaDeg: 90,
            roomId: 78,
            equippedWeaponNum: 0x37, // WEAPON_RTRACKER / Reprogrammer
            weaponNums: [0x01, 0x04, 0x22, 0x37],
            objectiveStatuses: [1, 0, 0, 0, 0],
        });

        expect(state.locationId).toBe('chicago');
        expect(state.difficulty).toBe('special_agent');
        expect(state.flags.taxi_reprogrammed).toBe(true);
        expect(state.flags.diversion_created).toBe(false);
        expect(state.inventory).toContain('reprogrammer');
        expect(state.objectives.obj_0).toBe('complete');

        const tier1Hints = filterHintGraph(pdHints, state, 1, { shuffled: false });
        const ids = tier1Hints.map(h => h.id);

        // Perfect Agent limo objective MUST be excluded on Special Agent
        expect(ids).not.toContain('chicago-obj1-limo-tracer-place');
        // Drop point obj_0 is already complete -> excluded
        expect(ids).not.toContain('chicago-obj0-drop-point');
        // Taxi is already reprogrammed -> "reprogram" hint excluded, "wait/head to street" hint active!
        expect(ids).not.toContain('chicago-obj3-diversion-reprogram');
        expect(ids).toContain('chicago-obj3-diversion-wait');
        expect(ids).toContain('chicago-obj2-escape-mine');

        // Tier 1 output MUST NOT leak Tier 2 or Tier 3 strings!
        for (const h of tier1Hints) {
            expect(h.availableTiers[1]).toBeTruthy();
            expect(h.availableTiers[2]).toBeUndefined();
            expect(h.availableTiers[3]).toBeUndefined();
        }

        // Randomizer variant disables static walkthrough hints completely
        expect(
            filterHintGraph(
                pdHints,
                { ...state, variant: 'randomizer' },
                3,
                hintOpts({ ...state, variant: 'randomizer' }, pdPack.catalogue),
            ),
        ).toEqual([]);
    });

    it('verifies full referential integrity of all 98+ hint nodes across all 22 locations', () => {
        const pdManifest = GameManifestSchema.parse(
            JSON.parse(
                fs.readFileSync(
                    path.join(REGISTRY_DIR, 'games/perfect-dark/manifest.json'),
                    'utf8',
                ),
            ),
        );
        const coveredLocs = new Set<string>();
        for (const h of pdHints.hints) {
            for (const locId of h.locationIds) {
                const loc = pdManifest.locations[locId];
                expect(loc, `Hint ${h.id} references unknown location ${locId}`).toBeDefined();
                coveredLocs.add(locId);

                const validObjs = new Set((loc.objectives ?? []).map(o => o.id));
                for (const oid of [
                    ...(h.requires.objectivesIncomplete ?? []),
                    ...(h.requires.objectivesComplete ?? []),
                ]) {
                    expect(
                        validObjs.has(oid),
                        `Hint ${h.id} references invalid objective ${oid} in ${locId}`,
                    ).toBe(true);
                }

                const validFlags = new Set(Object.keys(PD_ALL_STAGE_FLAGS[locId] ?? {}));
                for (const fname of [...(h.requires.flags ?? []), ...(h.excludes.flags ?? [])]) {
                    expect(
                        validFlags.has(fname),
                        `Hint ${h.id} references unknown stage flag ${fname} in ${locId}`,
                    ).toBe(true);
                }
            }
            for (const item of [...(h.requires.inventory ?? []), ...(h.excludes.inventory ?? [])]) {
                expect(
                    pdManifest.items[item],
                    `Hint ${h.id} references unknown item ${item}`,
                ).toBeDefined();
            }
        }

        const playableLocIds = Object.entries(pdManifest.locations)
            .filter(([, loc]) => Boolean(loc.map))
            .map(([id]) => id);
        for (const lid of playableLocIds) {
            expect(coveredLocs.has(lid), `Playable location ${lid} has 0 hints in hints.json`).toBe(
                true,
            );
        }
    });
});

describe('Zelda Native Ports: Ship of Harkinian (OoT 9.1.2) & 2 Ship 2 Harkinian (MM 4.0.2)', () => {
    const sohManifest = GameManifestSchema.parse(
        JSON.parse(
            fs.readFileSync(
                path.join(REGISTRY_DIR, 'games/ship-of-harkinian/manifest.json'),
                'utf8',
            ),
        ),
    );
    const sohHints = HintGraphSchema.parse(
        JSON.parse(
            fs.readFileSync(path.join(REGISTRY_DIR, 'games/ship-of-harkinian/hints.json'), 'utf8'),
        ),
    );
    const mmManifest = GameManifestSchema.parse(
        JSON.parse(
            fs.readFileSync(path.join(REGISTRY_DIR, 'games/2ship2harkinian/manifest.json'), 'utf8'),
        ),
    );
    const mmHints = HintGraphSchema.parse(
        JSON.parse(
            fs.readFileSync(path.join(REGISTRY_DIR, 'games/2ship2harkinian/hints.json'), 'utf8'),
        ),
    );

    it('maps 100% of OoT & MM scene IDs and validates all 53 Zelda multi-floor maps, landmarks & yaw handedness', () => {
        for (const locId of Object.values(OOT_SCENE_IDS)) {
            expect(sohManifest.locations[locId], `Unmapped OoT scene ${locId}`).toBeDefined();
        }
        for (const locId of Object.values(MM_SCENE_IDS)) {
            expect(mmManifest.locations[locId], `Unmapped MM scene ${locId}`).toBeDefined();
        }

        for (const [gameLabel, manifest] of [
            ['soh', sohManifest],
            ['mm', mmManifest],
        ] as const) {
            const mapped = Object.entries(manifest.locations).filter(([, loc]) => Boolean(loc.map));
            expect(mapped.length).toBeGreaterThanOrEqual(25);

            for (const [, loc] of mapped) {
                const map = loc.map!;
                const [vbW, vbH] = map.viewBox;
                for (const layer of map.layers) {
                    expect(
                        fs.existsSync(path.join(REGISTRY_DIR, layer.svg)),
                        `Missing ${layer.svg}`,
                    ).toBe(true);
                    expect(layer.landmarks.length).toBeGreaterThanOrEqual(3);
                    for (const lm of layer.landmarks) {
                        const p = worldToMapPoint(layer, {
                            x: lm.world[0],
                            y: lm.world[1],
                            z: lm.world[2],
                            headingDeg: 0,
                        });
                        expect(p.u, `${gameLabel}:${layer.id}:${lm.id} u`).toBeGreaterThan(15);
                        expect(p.u, `${gameLabel}:${layer.id}:${lm.id} u`).toBeLessThan(vbW - 15);
                        expect(p.v, `${gameLabel}:${layer.id}:${lm.id} v`).toBeGreaterThan(15);
                        expect(p.v, `${gameLabel}:${layer.id}:${lm.id} v`).toBeLessThan(vbH - 15);
                    }

                    const [l0, l1, l2] = layer.landmarks;
                    const worldArea = signedTriangleArea2D(
                        { x: l0.world[0], y: l0.world[2] },
                        { x: l1.world[0], y: l1.world[2] },
                        { x: l2.world[0], y: l2.world[2] },
                    );
                    const uv0 = worldToMapPoint(layer, {
                        x: l0.world[0],
                        y: l0.world[1],
                        z: l0.world[2],
                        headingDeg: 0,
                    });
                    const uv1 = worldToMapPoint(layer, {
                        x: l1.world[0],
                        y: l1.world[1],
                        z: l1.world[2],
                        headingDeg: 0,
                    });
                    const uv2 = worldToMapPoint(layer, {
                        x: l2.world[0],
                        y: l2.world[1],
                        z: l2.world[2],
                        headingDeg: 0,
                    });
                    const svgArea = signedTriangleArea2D(
                        { x: uv0.u, y: uv0.v },
                        { x: uv1.u, y: uv1.v },
                        { x: uv2.u, y: uv2.v },
                    );
                    expect(Math.abs(svgArea), `Collinear landmarks on ${layer.id}`).toBeGreaterThan(
                        150,
                    );
                    expect(Math.sign(svgArea), `Mirrored orientation on ${layer.id}`).toBe(
                        Math.sign(worldArea),
                    );
                }
            }
        }

        // Verify Zelda64 cardinal yaw orientation (0=South/180°, 90=East/90°, 180=North/0°, 270=West/270°)
        const wtLayer = sohManifest.locations.water_temple.map!.layers[0];
        expect(sohManifest.locations.water_temple.map!.layers.length).toBeGreaterThanOrEqual(2);
        expect(
            worldToMapPoint(wtLayer, { x: 0, y: 0, z: 0, headingDeg: 0 }).screenHeadingDeg,
        ).toBeCloseTo(180, 1);
        expect(
            worldToMapPoint(wtLayer, { x: 0, y: 0, z: 0, headingDeg: 90 }).screenHeadingDeg,
        ).toBeCloseTo(90, 1);
        expect(
            worldToMapPoint(wtLayer, { x: 0, y: 0, z: 0, headingDeg: 180 }).screenHeadingDeg,
        ).toBeCloseTo(0, 1);
        expect(
            worldToMapPoint(wtLayer, { x: 0, y: 0, z: 0, headingDeg: 270 }).screenHeadingDeg,
        ).toBeCloseTo(270, 1);

        // Verify binary-extracted Zelda dungeon chest, Gold Skulltula, Stray Fairy & Owl Statue pins
        const wtPins = sohManifest.locations.water_temple.map!.layers.flatMap(l =>
            l.landmarks.filter(lm => lm.kind !== 'calibration'),
        );
        expect(
            wtPins.some(
                lm =>
                    lm.label === 'Small Key Chest' &&
                    lm.kind === 'objective' &&
                    typeof lm.chestFlag === 'number',
            ),
        ).toBe(true);
        expect(
            wtPins.some(
                lm =>
                    lm.label === 'Boss Key Chest' &&
                    lm.kind === 'objective' &&
                    typeof lm.chestFlag === 'number',
            ),
        ).toBe(true);
        expect(wtPins.some(lm => lm.kind === 'enemy')).toBe(true);

        const wfPins = mmManifest.locations.woodfall_temple.map!.layers.flatMap(l =>
            l.landmarks.filter(lm => lm.kind !== 'calibration'),
        );
        expect(wfPins.some(lm => lm.label.includes('Stray Fairy') && lm.kind === 'poi')).toBe(true);

        const owlPins = Object.values(mmManifest.locations)
            .flatMap(loc => loc.map?.layers ?? [])
            .flatMap(l => l.landmarks)
            .filter(lm => lm.label === 'Owl Statue' && lm.kind === 'entry' && lm.spoilerFree);
        expect(owlPins.length).toBeGreaterThanOrEqual(5);

        const womNpcPins = mmManifest.locations.woods_of_mystery
            .map!.layers.flatMap(l => l.landmarks)
            .filter(lm => lm.kind === 'npc');
        expect(womNpcPins.some(lm => lm.label === 'Koume')).toBe(true);
        expect(womNpcPins.some(lm => lm.label === 'Monkey')).toBe(true);

        // Verify end-of-reply contextual action buttons ([[WAYPOINT:...]] + [[ASK:...]] + clean tag stripping)
        const womState = decodeTwoShipSnapshot({
            timestamp: Date.now(),
            frame: 500,
            gameMode: 0,
            hasValidSave: true,
            saveType: 0,
            isFirstCycle: 0,
            day: 1,
            isNight: 1,
            playerForm: 4,
            equippedMask: 0,
            sceneId: 0x64, // Woods of Mystery
            roomId: 7,
            pauseState: 0,
            csState: 0,
            health: 0x30,
            healthCapacity: 0x30,
            magicLevel: 1,
            magic: 0x30,
            magicCapacity: 0x30,
            rupees: 40,
            equipsMask: 0x11,
            equippedBtn0: 0x00,
            invItems: [0x00, ...Array(47).fill(0xff)],
            questItems: (1 << 12) | (1 << 13),
            dungeonItemsByte: 0,
            smallKeys: 0,
            strayFairies: 0,
            weekEventReg: Array(32).fill(0),
            pos: { x: -1763, y: 0, z: -64 },
            yawU16: 0,
        });
        const koumePin = womNpcPins.find(p => p.label === 'Koume' && p.id.startsWith('act_r7_'))!;
        const rawReply = [
            "Koume is collapsed in this clearing and needs medicine from Kotake at the Magic Hags' Potion Shop.",
            `[[WAYPOINT:${koumePin.id}|Set waypoint to Koume]]`,
            "[[ASK:More info on Red Potion|Where is Kotake's Potion Shop from Woods of Mystery?]]",
        ].join('\n');
        expect(stripTrailTagForDisplay(rawReply)).toBe(
            "Koume is collapsed in this clearing and needs medicine from Kotake at the Magic Hags' Potion Shop.",
        );
        const resolvedActions = resolveTrailFromReplyOrQuery({
            replyText: rawReply,
            userQuery: 'What do I do with Koume here?',
            manifest: mmManifest,
            state: womState,
            maxTier: 2,
        });
        expect(
            resolvedActions.actions.some(a => a.kind === 'waypoint' && a.targetName === 'Koume'),
        ).toBe(true);
        expect(
            resolvedActions.actions.some(
                a => a.kind === 'followup' && a.label.includes('Red Potion'),
            ),
        ).toBe(true);

        // Verify Map Nudge cross-region exit Wayfind fallback & live RAM NPC Wayfind resolution
        const dpState = {
            ...decodeTwoShipSnapshot({
                timestamp: Date.now(),
                frame: 600,
                gameMode: 0,
                hasValidSave: true,
                saveType: 0,
                isFirstCycle: 0,
                day: 2,
                isNight: 0,
                playerForm: 3,
                equippedMask: 0,
                sceneId: 0x2b, // Deku Palace
                roomId: 0,
                pauseState: 0,
                csState: 0,
                health: 0x30,
                healthCapacity: 0x30,
                magicLevel: 1,
                magic: 0x30,
                magicCapacity: 0x30,
                rupees: 25,
                equipsMask: 0x11,
                equippedBtn0: 0x32,
                invItems: [0x00, 0x32, ...Array(46).fill(0xff)],
                questItems: (1 << 6) | (1 << 12) | (1 << 13),
                dungeonItemsByte: 0,
                smallKeys: 0,
                strayFairies: 0,
                weekEventReg: Array(32).fill(0),
                pos: { x: 0, y: 0, z: 220 },
                yawU16: 0,
            }),
            npcs: [
                { id: 'live_npc_bean', label: 'Bean Seller', x: 540, y: -40, z: 120, roomId: 2 },
            ],
        };
        const crossRegionNudge = resolveTrailFromReplyOrQuery({
            replyText:
                "You've learned the Sonata of Awakening. Leave the palace and head toward Woodfall to raise the temple.",
            userQuery: 'Give me a directional nudge',
            manifest: mmManifest,
            state: dpState,
            maxTier: 1,
            multiWayfind: true,
        });
        const wpTargets = crossRegionNudge.actions
            .filter(
                (
                    a,
                ): a is Extract<(typeof crossRegionNudge.actions)[number], { kind: 'waypoint' }> =>
                    a.kind === 'waypoint',
            )
            .map(a => a.targetName);
        expect(wpTargets.length).toBeGreaterThanOrEqual(3);
        expect(wpTargets).toContain('Exit to Southern Swamp');
        expect(wpTargets).not.toContain('Deku Guard');
        expect(crossRegionNudge.actions.some(a => a.kind === 'followup')).toBe(true);

        const liveNpcNudge = resolveTrailFromReplyOrQuery({
            replyText:
                'Visit the Bean Seller in the eastern garden grotto to pick up a Magic Bean.',
            userQuery: 'Give me a directional nudge',
            manifest: mmManifest,
            state: dpState,
            maxTier: 1,
        });
        expect(
            liveNpcNudge.actions.some(a => a.kind === 'waypoint' && a.targetName === 'Bean Seller'),
        ).toBe(true);
    });

    it('decodes SoH & 2S2H snapshots and enforces Child/Adult, Transformation Mask, Cycle & Randomizer hint gating', () => {
        // 1. OoT Adult Link in Water Temple with Iron Boots
        const wtState = decodeSohSnapshot({
            timestamp: Date.now(),
            frame: 900,
            gameMode: 0,
            hasValidSave: true,
            questId: 0,
            linkAge: 0, // Adult
            sceneNum: 0x05, // Water Temple
            roomId: 0,
            pauseState: 0,
            csState: 0,
            sceneSetupIndex: 0,
            health: 0x80,
            healthCapacity: 0xa0,
            magicLevel: 1,
            magic: 0x30,
            magicCapacity: 0x30,
            rupees: 150,
            gsTokens: 24,
            equippedButton0: 0x3c, // Master Sword
            invItems: [0x0a, 0x03, 0x08, ...Array(21).fill(0xff)],
            invEquipment: 0x2422, // Master Sword + Hylian Shield + Zora Tunic + Iron Boots
            invUpgrades: 1 << 6,
            questItems: (1 << 0) | (1 << 1) | (1 << 18) | (1 << 19) | (1 << 20), // Forest+Fire+3 Stones
            dungeonItemsByte: 0x06, // Compass + Map
            smallKeys: 2,
            chestFlags: 1 << 5,
            eventChkInf: Array(14).fill(0),
            pos: { x: 120, y: 460, z: -80 },
            yawU16: 0x8000, // North
        });

        expect(wtState.locationId).toBe('water_temple');
        expect(wtState.flags.is_adult).toBe(true);
        expect(wtState.inventory).toContain('iron_boots');
        expect(wtState.stats?.smallKeys).toBe(2);
        expect(wtState.stats?.chestFlags).toBe(32);
        expect(wtState.position?.headingDeg).toBeCloseTo(180, 1);
        // Heart/upgrade stats decoded from healthCapacity, questItems & upgrades
        expect(wtState.stats?.heartContainers).toBe(10); // 0xa0 / 16
        expect(wtState.stats?.heartPieces).toBe(0);
        expect(wtState.stats?.isAdult).toBe(1);
        const pohSnapBase = () => ({
            timestamp: Date.now(),
            frame: 1,
            gameMode: 0,
            hasValidSave: true,
            questId: 0,
            linkAge: 1,
            sceneNum: 0x55,
            roomId: 0,
            pauseState: 0,
            csState: 0,
            sceneSetupIndex: 0,
            health: 48,
            healthCapacity: 48,
            magicLevel: 0,
            magic: 0,
            magicCapacity: 0,
            rupees: 0,
            gsTokens: 0,
            equippedButton0: 0xff,
            invItems: Array(24).fill(0xff),
            invEquipment: 0,
            invUpgrades: (2 << 0) | (1 << 3) | (2 << 12) | (1 << 14),
            questItems: (3 << 28) >>> 0,
            dungeonItemsByte: 0,
            smallKeys: 0,
            eventChkInf: Array(14).fill(0),
            pos: null,
            yawU16: 0,
        });
        const pohState = decodeSohSnapshot(pohSnapBase());
        // Giant's Knife and Biggoron's Sword share an equipment bit; bgsFlag tells them apart
        // Gold Skulltula token flags: Kokiri Forest "GS Know It All House" = params 0x4C02 -> byte 0x0C, bit 0x02
        const gsSnap = decodeSohSnapshot({
            ...pohSnapBase(),
            gsFlags: [0, 0, 0, 0x02 /* byte 12 */, 0, 0],
        });
        expect(gsSnap.stats?.gsFlags3).toBe(0x02);
        const gsPin = {
            id: 'gs',
            label: 'Gold Skulltula',
            world: [0, 0, 0] as [number, number, number],
            kind: 'poi' as const,
        };
        expect(
            getLandmarkDoneState(
                { ...gsPin, gsFlag: { index: 12, mask: 0x02 } },
                gsSnap,
                new Set(),
                [],
            ).done,
        ).toBe(true);
        expect(
            getLandmarkDoneState(
                { ...gsPin, gsFlag: { index: 12, mask: 0x04 } },
                gsSnap,
                new Set(),
                [],
            ).done,
        ).toBe(false);
        expect(
            getLandmarkDoneState(
                { ...gsPin, gsFlag: { index: 13, mask: 0x02 } },
                gsSnap,
                new Set(),
                [],
            ).done,
        ).toBe(false);
        const knife = decodeSohSnapshot({ ...pohSnapBase(), invEquipment: 0x0004, bgsFlag: 0 });
        expect(knife.inventory).toContain('giants_knife');
        expect(knife.inventory).not.toContain('biggoron_sword');
        const bgs = decodeSohSnapshot({ ...pohSnapBase(), invEquipment: 0x0004, bgsFlag: 1 });
        expect(bgs.inventory).toContain('biggoron_sword');
        expect(pohState.stats).toMatchObject({
            heartContainers: 3,
            heartPieces: 3,
            quiverTier: 2,
            bombBagTier: 1,
            walletTier: 2,
            bulletBagTier: 1,
            isAdult: 0,
        });

        const wtHints = filterHintGraph(sohHints, wtState, 2, { shuffled: false });
        expect(wtHints.map(h => h.id)).toContain('oot-water-temple');
        // Randomizer questId=2 disables walkthrough spoilers
        expect(
            filterHintGraph(
                sohHints,
                { ...wtState, variant: 'randomizer' },
                3,
                hintOpts({ ...wtState, variant: 'randomizer' }, sohPack.catalogue),
            ),
        ).toEqual([]);

        // Asking about a Gold Skulltula in ANOTHER area must not route to a same-named pin on this map
        const gsQuery = "Route me to the Gold Skulltula 'Know It All House' in Kokiri Forest.";
        const gsReply =
            'Leave the Water Temple, head to Kokiri Forest, and find the Gold Skulltula on the house at night.';
        const onMap = resolveTrailFromReplyOrQuery({
            replyText: gsReply,
            userQuery: gsQuery,
            manifest: sohManifest,
            state: wtState,
            maxTier: 2,
        });
        const allTargets = (r: typeof onMap) => [
            ...(r.trail?.waypoints ?? []).map(w => w.label),
            ...r.actions.flatMap(act => (act.kind === 'waypoint' ? [act.targetName] : [])),
        ];
        expect(allTargets(onMap)).toContain('Gold Skulltula'); // the old, wrong behaviour without the flag
        const offMap = resolveTrailFromReplyOrQuery({
            replyText: gsReply,
            userQuery: gsQuery,
            manifest: sohManifest,
            state: wtState,
            maxTier: 2,
            offMapTarget: true,
        });
        expect(allTargets(offMap)).not.toContain('Gold Skulltula');

        // 2. Majora's Mask Deku Link on First Cycle Night 1 in South Clock Town
        const mmRawSnap = {
            timestamp: Date.now(),
            frame: 1200,
            gameMode: 0,
            hasValidSave: true,
            saveType: 0,
            isFirstCycle: 1,
            day: 1,
            isNight: 1,
            playerForm: 3, // Deku Link
            equippedMask: 0,
            sceneId: 0x6f, // South Clock Town
            roomId: 0,
            pauseState: 0,
            csState: 0,
            health: 0x30,
            healthCapacity: 0x30,
            magicLevel: 1,
            magic: 0x30,
            magicCapacity: 0x30,
            rupees: 45,
            equipsMask: 0x11,
            equippedBtn0: 0x32,
            invItems: [0xff, ...Array(23).fill(0xff), 0x32, ...Array(23).fill(0xff)],
            questItems: 0,
            dungeonItemsByte: 0,
            smallKeys: 0,
            strayFairies: 1,
            weekEventReg: Array(32).fill(0),
            pos: { x: -12, y: 0, z: 240 },
            yawU16: 0x4000, // East
        };
        const mmState = decodeTwoShipSnapshot(mmRawSnap);

        expect(mmState.locationId).toBe('south_clock_town');
        expect(mmState.difficulty).toBe('night_1');
        expect(mmState.equipped).toBe('deku_mask');
        expect(mmState.flags.form_deku).toBe(true);
        expect(mmState.stats?.strayFairies).toBe(1);

        const mmFiltered = filterHintGraph(mmHints, mmState, 1, { shuffled: false });
        expect(mmFiltered.map(h => h.id)).toContain('mm-first-cycle-fairy');
        expect(mmFiltered.map(h => h.id)).not.toContain('mm-inverted-time-tip'); // Doesn't have Ocarina yet!

        // 3. Majora's Mask Human Link in Woodfall after learning Sonata of Awakening -> surfaces mm-woodfall-raise
        const wfState = decodeTwoShipSnapshot({
            ...mmRawSnap,
            isFirstCycle: 0,
            day: 1,
            isNight: 0,
            playerForm: 4, // Human
            sceneId: 0x46, // Woodfall
            invItems: [0x00, 0x32, ...Array(46).fill(0xff)],
            questItems: (1 << 6) | (1 << 12) | (1 << 13) | (1 << 15), // Sonata + Time + Healing + Soaring
        });
        expect(wfState.locationId).toBe('woodfall');
        expect(filterHintGraph(mmHints, wfState, 2, { shuffled: false }).map(h => h.id)).toContain(
            'mm-woodfall-raise',
        );

        // 4. Majora's Mask Side-Quest Telemetry (Owls, Temple Fairies, Spider Houses, Bottles, Heart Pieces) + 3D Projection Math
        const sqState = decodeTwoShipSnapshot({
            ...mmRawSnap,
            isFirstCycle: 0,
            day: 2,
            isNight: 0,
            playerForm: 4,
            sceneId: 0x46, // Woodfall
            healthCapacity: 0x80, // 8 hearts
            questItems: (3 << 28) | (1 << 12) | (1 << 13) | (1 << 15), // 3 Heart Pieces + Time + Healing + Soaring
            invItems: [
                0x01,
                0x06,
                ...Array(16).fill(0xff),
                0x12,
                0x13,
                0x14,
                0xff,
                0xff,
                0xff,
                ...Array(24).fill(0xff),
            ], // 3 Bottles in slots 18..20
            invUpgrades: (2 << 0) | (2 << 3) | (1 << 12), // Large Quiver (40) + Big Bomb Bag (30) + Adult's Wallet (200)
            owlActivationFlags: (1 << 4) | (1 << 6) | (1 << 7), // Clock Town (4), Woodfall (6), Southern Swamp (7)
            skullTokenCount: (30 << 16) | 12, // 30 Swamp Skulltulas + 12 Oceanside Skulltulas
            dungeonFairies: [15, 7, 3, 0], // 15/15 Woodfall Stray Fairies
        });
        expect(sqState.stats?.heartContainers).toBe(8);
        expect(sqState.stats?.heartPieces).toBe(3);
        expect(sqState.stats?.bottlesOwned).toBe(3);
        expect(sqState.stats?.quiverTier).toBe(2);
        expect(sqState.stats?.bombBagTier).toBe(2);
        expect(sqState.stats?.walletTier).toBe(1);
        expect(sqState.stats?.owlFlags).toBe((1 << 4) | (1 << 6) | (1 << 7));
        expect(sqState.stats?.swampSkulltulas).toBe(30);
        expect(sqState.stats?.oceanSkulltulas).toBe(12);
        expect(sqState.stats?.fairiesWoodfall).toBe(15);
        expect(MM_OWL_STATUES).toHaveLength(10);

        // Auto-completion of activated Woodfall Owl Statue & 15/15 Woodfall Stray Fairies
        const wfOwlPin = mmManifest.locations.woodfall.map!.layers[0].landmarks.find(
            l => l.label === 'Owl Statue',
        )!;
        expect(
            getLandmarkDoneState(wfOwlPin, sqState, new Set(), mmPack.catalogue.pinRules),
        ).toEqual({
            done: true,
            auto: true,
            manual: false,
        });
        const wftFairyPin = mmManifest.locations.woodfall_temple
            .map!.layers.flatMap(l => l.landmarks)
            .find(l => l.label.includes('Stray Fairy'))!;
        expect(
            getLandmarkDoneState(
                wftFairyPin,
                { ...sqState, locationId: 'woodfall_temple' },
                new Set(),
                mmPack.catalogue.pinRules,
            ).auto,
        ).toBe(true);

        // Actor token slug normalization + 3D rotate/tilt projection round-trip
        expect(actorLabelToSlug('Deku Guard')).toBe('deku_guard');
        expect(actorLabelToSlug('Small Key Chest')).toBe('chest');
        expect(actorLabelToSlug('Boss Key Chest')).toBe('boss_chest');
        expect(actorLabelToSlug('Anju')).toBe('anju');

        const wfLayer = mmManifest.locations.woodfall.map!.layers[0];
        const [wfVbW, wfVbH] = mmManifest.locations.woodfall.map!.viewBox;
        const testPt = { x: 120, y: 45, z: -210, headingDeg: 90 };
        const flat2d = worldToMapPoint(wfLayer, testPt);
        const flat3d = projectWorldToMap3D(
            {
                layer: wfLayer,
                vbW: wfVbW,
                vbH: wfVbH,
                angles: { yawDeg: 0, pitchDeg: 90 },
                pivotY: 0,
            },
            testPt,
        );
        expect(flat3d.u).toBeCloseTo(flat2d.u, 4);
        expect(flat3d.v).toBeCloseTo(flat2d.v, 4);
        expect(flat3d.screenHeadingDeg).toBeCloseTo(flat2d.screenHeadingDeg, 4);

        const tiltedAngles = { yawDeg: 34, pitchDeg: 46 };
        const projTilted = projectWorldToMap3D(
            { layer: wfLayer, vbW: wfVbW, vbH: wfVbH, angles: tiltedAngles, pivotY: 0 },
            { ...testPt, y: 0 },
        );
        const unproj = unprojectMap3DToWorld(
            { layer: wfLayer, vbW: wfVbW, vbH: wfVbH, angles: tiltedAngles, pivotY: 0 },
            projTilted.u,
            projTilted.v,
            0,
        );
        expect(unproj[0]).toBeCloseTo(testPt.x, 1);
        expect(unproj[2]).toBeCloseTo(testPt.z, 1);

        // Referential integrity + 100% mapped-location hint coverage in both Zelda hint graphs
        for (const [manifest, graph] of [
            [sohManifest, sohHints],
            [mmManifest, mmHints],
        ] as const) {
            const covered = new Set<string>();
            for (const h of graph.hints) {
                for (const lid of h.locationIds) {
                    expect(
                        manifest.locations[lid],
                        `Hint ${h.id} unknown loc ${lid}`,
                    ).toBeDefined();
                    covered.add(lid);
                }
                for (const item of [
                    ...(h.requires.inventory ?? []),
                    ...(h.excludes.inventory ?? []),
                ]) {
                    expect(manifest.items[item], `Hint ${h.id} unknown item ${item}`).toBeDefined();
                }
            }
            for (const [lid, loc] of Object.entries(manifest.locations)) {
                if (loc.map) {
                    expect(
                        covered.has(lid),
                        `Mapped Zelda location ${manifest.gameId}:${lid} has 0 hints`,
                    ).toBe(true);
                }
            }
        }
    });
});

describe('TimeSplitters 2 (Proton PE64 / TS2 Redux): PE64 RSDS parser, 64-bit snapshot decoder, multi-floor .xbr SVGs & difficulty/item gating', () => {
    const ts2Manifest = GameManifestSchema.parse(
        JSON.parse(
            fs.readFileSync(path.join(REGISTRY_DIR, 'games/timesplitters-2/manifest.json'), 'utf8'),
        ),
    );
    const ts2Hints = HintGraphSchema.parse(
        JSON.parse(
            fs.readFileSync(path.join(REGISTRY_DIR, 'games/timesplitters-2/hints.json'), 'utf8'),
        ),
    );

    it('parses PE32+ (x86_64) headers and RSDS CodeView GUID deterministically', () => {
        const tmpPe = path.join(os.tmpdir(), `gs-test-pe64-${Date.now()}.exe`);
        const buf = Buffer.alloc(0x600, 0);
        // MZ header + e_lfanew = 0x80
        buf.writeUInt16LE(0x5a4d, 0);
        buf.writeUInt32LE(0x80, 0x3c);
        // PE\0\0 + COFF header (x86_64 = 0x8664, 1 section, optHeaderSize = 0xf0)
        buf.writeUInt32LE(0x00004550, 0x80);
        buf.writeUInt16LE(0x8664, 0x84);
        buf.writeUInt16LE(1, 0x86);
        buf.writeUInt32LE(0x65000000, 0x88);
        buf.writeUInt16LE(0xf0, 0x94);
        // Optional header PE32+ (0x20b), ImageBase = 0x140000000, SizeOfImage = 0x430c000, NumberOfRvaAndSizes = 16
        const opt = 0x98;
        buf.writeUInt16LE(0x020b, opt);
        buf.writeBigUInt64LE(0x140000000n, opt + 24);
        buf.writeUInt32LE(0x0430c000, opt + 56);
        buf.writeUInt32LE(16, opt + 108);
        // DataDirectory[6] = Debug Directory at RVA 0x1000, size 28
        buf.writeUInt32LE(0x1000, opt + 112 + 6 * 8);
        buf.writeUInt32LE(28, opt + 112 + 6 * 8 + 4);
        // Section 0 (.rdata) mapping RVA 0x1000 -> file offset 0x400, size 0x200
        const sec = opt + 0xf0;
        buf.write('.rdata', sec, 'ascii');
        buf.writeUInt32LE(0x200, sec + 8);
        buf.writeUInt32LE(0x1000, sec + 12);
        buf.writeUInt32LE(0x200, sec + 16);
        buf.writeUInt32LE(0x400, sec + 20);
        // IMAGE_DEBUG_DIRECTORY at file offset 0x400 (Type = 2 = CodeView, SizeOfData = 32, PointerToRawData = 0x440)
        buf.writeUInt32LE(2, 0x400 + 12);
        buf.writeUInt32LE(32, 0x400 + 16);
        buf.writeUInt32LE(0x1040, 0x400 + 20);
        buf.writeUInt32LE(0x440, 0x400 + 24);
        // RSDS record at 0x440 with TS2's exact 16-byte GUID
        buf.write('RSDS', 0x440, 'ascii');
        Buffer.from('8a9aa6d976cb69489e87c4330cf86369', 'hex').copy(buf, 0x444);
        buf.writeUInt32LE(1, 0x454);
        buf.write('ts2.pdb\0', 0x458, 'ascii');

        fs.writeFileSync(tmpPe, buf);
        try {
            const info = parsePeFile(tmpPe);
            expect(info).not.toBeNull();
            expect(info!.is64Bit).toBe(true);
            expect(info!.imageBase).toBe(0x140000000n);
            expect(info!.buildId).toBe('8a9aa6d976cb69489e87c4330cf86369');
            expect(info!.pdbPath).toBe('ts2.pdb');
        } finally {
            fs.rmSync(tmpPe, { force: true });
        }
    });

    it('maps 100% of TS2_LEVEL_IDS and TS2_ITEM_IDS and validates all 10 Story multi-floor maps & landmarks', () => {
        for (const locId of Object.values(TS2_LEVEL_IDS)) {
            expect(ts2Manifest.locations[locId], `Missing TS2 location ${locId}`).toBeDefined();
        }
        for (const itemId of Object.values(TS2_ITEM_IDS)) {
            expect(ts2Manifest.items[itemId], `Missing TS2 item ${itemId}`).toBeDefined();
        }

        const mapped = Object.entries(ts2Manifest.locations).filter(([, l]) => Boolean(l.map));
        expect(mapped.length).toBe(10);

        for (const [locId, loc] of mapped) {
            const map = loc.map!;
            const [vbW, vbH] = map.viewBox;
            for (const layer of map.layers) {
                expect(
                    fs.existsSync(path.join(REGISTRY_DIR, layer.svg)),
                    `Missing ${layer.svg}`,
                ).toBe(true);
                expect(layer.headingOffsetDeg).toBe(180);
                expect(layer.headingSign).toBe(-1);
                expect(
                    layer.landmarks.length,
                    `Landmarks <3 on ${locId}:${layer.id}`,
                ).toBeGreaterThanOrEqual(3);
                for (const lm of layer.landmarks) {
                    const p = worldToMapPoint(layer, {
                        x: lm.world[0],
                        y: lm.world[1],
                        z: lm.world[2],
                        headingDeg: 0,
                    });
                    expect(p.u).toBeGreaterThan(15);
                    expect(p.u).toBeLessThan(vbW - 15);
                    expect(p.v).toBeGreaterThan(15);
                    expect(p.v).toBeLessThan(vbH - 15);
                }
                const [l0, l1, l2] = layer.landmarks;
                const wArea = signedTriangleArea2D(
                    { x: l0.world[0], y: l0.world[2] },
                    { x: l1.world[0], y: l1.world[2] },
                    { x: l2.world[0], y: l2.world[2] },
                );
                const uv0 = worldToMapPoint(layer, {
                    x: l0.world[0],
                    y: l0.world[1],
                    z: l0.world[2],
                    headingDeg: 0,
                });
                const uv1 = worldToMapPoint(layer, {
                    x: l1.world[0],
                    y: l1.world[1],
                    z: l1.world[2],
                    headingDeg: 0,
                });
                const uv2 = worldToMapPoint(layer, {
                    x: l2.world[0],
                    y: l2.world[1],
                    z: l2.world[2],
                    headingDeg: 0,
                });
                const sArea = signedTriangleArea2D(
                    { x: uv0.u, y: uv0.v },
                    { x: uv1.u, y: uv1.v },
                    { x: uv2.u, y: uv2.v },
                );
                expect(Math.abs(sArea), `Collinear landmarks on ${layer.id}`).toBeGreaterThan(200);
                expect(Math.sign(sArea), `Mirrored orientation on ${layer.id}`).toBe(
                    Math.sign(wArea),
                );
            }
        }

        // Multi-floor room-first switching on 1990 Siberia (Dam Crest vs Underground Bio-Lab)
        const sibMap = ts2Manifest.locations.siberia.map!;
        const upperRoom = sibMap.layers.find(l => l.id === 'siberia-upper')!.rooms[0];
        const lowerRoom = sibMap.layers.find(l => l.id === 'siberia-lower')!.rooms[0];
        expect(
            selectMapLayer(
                sibMap,
                { x: 80, y: 35, z: 0, headingDeg: 0, roomId: upperRoom },
                null,
                1000,
            ).layerId,
        ).toBe('siberia-upper');
        expect(
            selectMapLayer(
                sibMap,
                { x: 20, y: -25, z: 10, headingDeg: 0, roomId: lowerRoom },
                null,
                2000,
            ).layerId,
        ).toBe('siberia-lower');

        // Verify compiler-extracted objective & exit pins exist across all 10 TS2 Story missions
        for (const [locId, loc] of mapped) {
            const nonCalib = loc.map!.layers.flatMap(l =>
                l.landmarks.filter(lm => lm.kind !== 'calibration'),
            );
            expect(
                nonCalib.length,
                `Expected real objective/exit pins on TS2:${locId}`,
            ).toBeGreaterThanOrEqual(3);
            expect(
                nonCalib.some(lm => lm.kind === 'objective' && Boolean(lm.requiresObjective)),
            ).toBe(true);
        }
    });

    it('decodes TS2 snapshots and enforces non-monotonic NeoTokyo Easy-only vs Normal/Hard & ElectroTool hint gating', () => {
        // Non-monotonic NeoTokyo objectives: obj_5 is Easy-only, while obj_2/obj_3/obj_8 are Normal/Hard-only
        const neoEasyObjs = getActiveObjectivesForDifficulty(ts2Manifest, 'neotokyo', 'easy').map(
            o => o.id,
        );
        const neoNormObjs = getActiveObjectivesForDifficulty(ts2Manifest, 'neotokyo', 'normal').map(
            o => o.id,
        );
        expect(neoEasyObjs).toContain('obj_5');
        expect(neoEasyObjs).not.toContain('obj_2');
        expect(neoNormObjs).toContain('obj_2');
        expect(neoNormObjs).toContain('obj_3');
        expect(neoNormObjs).not.toContain('obj_5');

        const neoEasyState = decodeTimeSplitters2Snapshot({
            timestamp: 1700000000000,
            frame: 1200,
            levelId: 38,
            gameMode: 4,
            difficulty: 0, // Easy
            pauseState: 0,
            hasLocalPlayer: true,
            playerState: 1,
            pos: { x: -12.4, y: -4.2, z: 18.5 },
            yawDeg: 90,
            roomId: 12,
            health: 80,
            maxHealth: 100,
            armor: 50,
            maxArmor: 100,
            rightWeaponId: 36, // digital_camera
            leftWeaponId: 0,
            carriedItemIds: [2, 36, 37],
            objectiveStatuses: [5, 5, 2, 2, 5, 2, 2, 5, 2],
            objectiveProgress: { obj_2: { current: 1, target: 2 } },
            enemies: [
                { id: 'ts2_chr_1', label: 'Riot Officer', x: -8.5, y: 0, z: 14.2, roomId: 12 },
            ],
        });
        expect(neoEasyState.phase).toBe('in_stage');
        expect(neoEasyState.locationId).toBe('neotokyo');
        expect(neoEasyState.difficulty).toBe('easy');
        expect(neoEasyState.stats?.health).toBe(0.8);
        expect(neoEasyState.stats?.shield).toBe(0.5);
        expect(neoEasyState.equipped).toBe('digital_camera');
        expect(neoEasyState.flags.has_time_crystal).toBe(true);
        expect(neoEasyState.objectiveProgress?.obj_2).toEqual({ current: 1, target: 2 });
        expect(neoEasyState.enemies).toEqual([
            { id: 'ts2_chr_1', label: 'Riot Officer', x: -8.5, y: 0, z: 14.2, roomId: 12 },
        ]);

        const easyHintIds = filterHintGraph(ts2Hints, neoEasyState, 2, { shuffled: false }).map(
            h => h.id,
        );
        expect(easyHintIds).toContain('neotokyo-easy-gang-leader');
        expect(easyHintIds).not.toContain('neotokyo-normal-evidence-upload');

        const normHintIds = filterHintGraph(
            ts2Hints,
            { ...neoEasyState, difficulty: 'normal' },
            2,
            { shuffled: false },
        ).map(h => h.id);
        expect(normHintIds).toContain('neotokyo-normal-evidence-upload');
        expect(normHintIds).not.toContain('neotokyo-easy-gang-leader');

        // Robot Factory ElectroTool item gate
        const rfNoTool = decodeTimeSplitters2Snapshot({
            timestamp: 1700000005000,
            frame: 2400,
            levelId: 41,
            gameMode: 4,
            difficulty: 1,
            pauseState: 0,
            hasLocalPlayer: true,
            playerState: 1,
            pos: { x: -40, y: 2, z: 90 },
            yawDeg: 180,
            roomId: 10,
            health: 100,
            maxHealth: 100,
            armor: 0,
            maxArmor: 100,
            rightWeaponId: 23,
            leftWeaponId: 0,
            carriedItemIds: [23],
            objectiveStatuses: [5, 2, 2, 2, 2, 2, 2],
        });
        expect(
            filterHintGraph(ts2Hints, rfNoTool, 2, { shuffled: false }).map(h => h.id),
        ).toContain('robot-factory-find-electrotool');
        expect(
            filterHintGraph(ts2Hints, rfNoTool, 2, { shuffled: false }).map(h => h.id),
        ).not.toContain('robot-factory-overload-nodes-and-machinist');

        const rfWithTool = { ...rfNoTool, inventory: ['plasma_autorifle', 'electrotool'] };
        expect(
            filterHintGraph(ts2Hints, rfWithTool, 2, { shuffled: false }).map(h => h.id),
        ).toContain('robot-factory-overload-nodes-and-machinist');
        expect(
            filterHintGraph(ts2Hints, rfWithTool, 2, { shuffled: false }).map(h => h.id),
        ).not.toContain('robot-factory-find-electrotool');

        // 100% mapped-location hint coverage
        const coveredLocs = new Set(ts2Hints.hints.flatMap(h => h.locationIds));
        for (const [lid, loc] of Object.entries(ts2Manifest.locations)) {
            if (loc.map) {
                expect(coveredLocs.has(lid), `Mapped TS2 location ${lid} has 0 hints`).toBe(true);
            }
        }
    });
});

describe('Daemon Integration: CSP, Pairing Token Auth, Sequenced Patches & Event Debounce (C4, H4, H7)', () => {
    it('enforces pairing token, serves CSP, and streams sequenced state:full / state:patch', async () => {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-test-'));
        fs.writeFileSync(
            path.join(tmpDir, 'index.html'),
            '<!doctype html><html><body>ok</body></html>',
        );

        const localAssetsDir = path.join(tmpDir, 'local-assets');
        fs.mkdirSync(path.join(localAssetsDir, '2ship2harkinian/icons'), { recursive: true });
        fs.writeFileSync(
            path.join(localAssetsDir, '2ship2harkinian/assets-manifest.json'),
            JSON.stringify({
                schemaVersion: 1,
                gameId: '2ship2harkinian',
                icons: ['deku_mask'],
                maps: [],
            }),
        );
        fs.writeFileSync(
            path.join(localAssetsDir, '2ship2harkinian/icons/deku_mask.webp'),
            'RIFFwebp',
        );

        const port = 14310 + Math.floor(Math.random() * 1000);
        const token = 'deadbeefcafebabe0123456789abcdef';
        const daemon = new GameSlateDaemon(
            {
                port,
                webDistDir: tmpDir,
                registryDir: REGISTRY_DIR,
                localAssetsDir,
                configDir: tmpDir,
                ipcSocketPath: path.join(tmpDir, 'gs.sock'),
            },
            token,
        );

        await daemon.start();
        try {
            // 1. Verify strict CSP header on HTML + /local-assets/ WebP & path-traversal protection
            const htmlResp = await fetch(`http://127.0.0.1:${port}/`);
            expect(htmlResp.status).toBe(200);
            expect(htmlResp.headers.get('content-security-policy')).toContain("default-src 'self'");

            const assetManifestResp = await fetch(
                `http://127.0.0.1:${port}/local-assets/2ship2harkinian/assets-manifest.json`,
            );
            expect(assetManifestResp.status).toBe(200);
            const assetWebpResp = await fetch(
                `http://127.0.0.1:${port}/local-assets/2ship2harkinian/icons/deku_mask.webp`,
            );
            expect(assetWebpResp.status).toBe(200);
            expect(assetWebpResp.headers.get('content-type')).toBe('image/webp');
            const assetTravResp = await fetch(
                `http://127.0.0.1:${port}/local-assets/%2e%2e/%2e%2e/etc/passwd`,
            );
            expect(assetTravResp.status).toBe(404);

            // 2. Verify bundled /registry/ serves manifest cleanly and blocks path traversal (both normalized and %2e%2e encoded)
            const regResp = await fetch(
                `http://127.0.0.1:${port}/registry/games/perfect-dark/manifest.json`,
            );
            expect(regResp.status).toBe(200);
            const travResp1 = await fetch(`http://127.0.0.1:${port}/registry/../../etc/passwd`);
            expect(travResp1.status).toBe(404);
            const travResp2 = await fetch(
                `http://127.0.0.1:${port}/registry/%2e%2e/%2e%2e/etc/passwd`,
            );
            expect(travResp2.status).toBe(404);

            // 3. Reject invalid WS token
            const badWs = new WebSocket(`ws://127.0.0.1:${port}/ws`);
            const badMsg = await new Promise<WsMsg>(resolve => {
                badWs.on('open', () =>
                    badWs.send(JSON.stringify({ type: 'auth', token: 'wrong' })),
                );
                badWs.on('message', d => resolve(wsJson(d)));
            });
            expect(badMsg).toMatchObject({ type: 'error', code: 'unauthorized' });

            // 4. Authenticate valid client and verify sequenced state:full -> state:patch
            const goodWs = new WebSocket(`ws://127.0.0.1:${port}/ws`);
            const received: WsMsg[] = [];
            await new Promise<void>(resolve => {
                goodWs.on('open', () => goodWs.send(JSON.stringify({ type: 'auth', token })));
                goodWs.on('message', d => {
                    const m = wsJson(d);
                    received.push(m);
                    if (m.type === 'hello') resolve();
                });
            });

            const baseState = decodePerfectDarkSnapshot({
                timestamp: Date.now(),
                frame: 100,
                stageNum: 0x1d,
                difficulty: 1,
                stageFlags: 0,
                tickMode: 1,
                inCutscene: 0,
                pauseMode: 0,
                health: 1,
                armour: 0,
                pos: { x: 528, y: 77, z: 3494 },
                thetaDeg: 180,
                roomId: 103,
                equippedWeaponNum: 0x04,
                weaponNums: [0x01, 0x04],
                objectiveStatuses: [0, 0, 0, 0, 0],
            });

            daemon.ingestGameState('perfect-dark', 1, ['location', 'map_2d'], baseState);
            daemon.ingestGameState('perfect-dark', 1, ['location', 'map_2d'], {
                ...baseState,
                position: { x: 528, y: 77, z: 3450, headingDeg: 180, roomId: 103 },
            });

            await new Promise(r => setTimeout(r, 80));

            // 5. Connect a second screen (Phone joining mid-session alongside Tablet):
            //    - receives `connectedClients: 2` and daemon-buffered `recentEvents`
            //    - sending `spotlight` on Phone broadcasts `ui:spotlight` to Tablet!
            const phoneWs = new WebSocket(`ws://127.0.0.1:${port}/ws`);
            const phoneReceived: WsMsg[] = [];
            await new Promise<void>(resolve => {
                phoneWs.on('open', () => phoneWs.send(JSON.stringify({ type: 'auth', token })));
                phoneWs.on('message', d => {
                    const m = wsJson(d);
                    phoneReceived.push(m);
                    if (m.type === 'hello') resolve();
                });
            });

            const phoneHello = firstMsg(phoneReceived, 'hello');
            expect(phoneHello.connectedClients).toBe(2);
            expect(phoneHello.recentEvents?.length).toBeGreaterThanOrEqual(1);
            expect(phoneHello.recentEvents?.[0]?.kind).toBe('stage_entered');

            phoneWs.send(
                JSON.stringify({
                    type: 'spotlight',
                    objectiveId: 'obj_3',
                    label: 'Create a diversion',
                }),
            );
            phoneWs.send(
                JSON.stringify({
                    type: 'trail',
                    trail: {
                        label: 'Route to Boss Key',
                        objectiveId: 'obj_3',
                        waypoints: [
                            { landmarkId: 'pin_test', world: [500, 70, 3200], label: 'Diversion' },
                        ],
                    },
                }),
            );
            await new Promise(r => setTimeout(r, 60));

            const tabletSpot = firstMsg(received, 'ui:spotlight');
            expect(tabletSpot).toBeDefined();
            expect(tabletSpot.target).toEqual({
                objectiveId: 'obj_3',
                label: 'Create a diversion',
            });

            const tabletTrail = firstMsg(received, 'ui:trail');
            expect(tabletTrail).toBeDefined();
            expect(tabletTrail.trail?.label).toBe('Route to Boss Key');
            expect(tabletTrail.trail?.waypoints).toHaveLength(1);

            phoneWs.send(
                JSON.stringify({
                    type: 'pin:done',
                    gameId: 'ship-of-harkinian',
                    pinKey: 'ganons_tower:act_r2_9',
                    done: true,
                }),
            );
            await new Promise(r => setTimeout(r, 60));

            const tabletPins = firstMsg(received, 'ui:completedPins');
            expect(tabletPins).toBeDefined();
            expect(tabletPins.completedPins['ship-of-harkinian']).toEqual([
                'ganons_tower:act_r2_9',
            ]);

            // 5b. Verify Custom User Map Notes ("Breadcrumb Pins"): inverse mapPointToWorld + cross-screen upsert/delete sync!
            const pdMan = GameManifestSchema.parse(
                JSON.parse(
                    fs.readFileSync(
                        path.join(REGISTRY_DIR, 'games/perfect-dark/manifest.json'),
                        'utf8',
                    ),
                ),
            );
            const pdStreetsLayer = pdMan.locations.chicago.map!.layers[0];
            const [invX, invY, invZ] = mapPointToWorld(pdStreetsLayer, 420, 310, 77);
            const roundtripUv = worldToMapPoint(pdStreetsLayer, {
                x: invX,
                y: invY,
                z: invZ,
                headingDeg: 0,
            });
            expect(roundtripUv.u).toBeCloseTo(420, 0);
            expect(roundtripUv.v).toBeCloseTo(310, 0);

            phoneWs.send(
                JSON.stringify({
                    type: 'pin:custom:upsert',
                    gameId: '2ship2harkinian',
                    pin: {
                        id: 'note_hookshot_1',
                        locationId: 'zora_cape',
                        layerId: 'zora_cape-main',
                        u: 420,
                        v: 310,
                        world: [invX, invY, invZ],
                        label: 'Need Hookshot here',
                        note: 'High cliff ledge above waterfall',
                        createdAt: 1795700000000,
                    },
                }),
            );
            await new Promise(r => setTimeout(r, 60));

            const tabletCustom = lastMsg(received, 'ui:customPins');
            expect(tabletCustom).toBeDefined();
            expect(tabletCustom.customPins['2ship2harkinian']).toHaveLength(1);
            expect(tabletCustom.customPins['2ship2harkinian'][0].label).toBe('Need Hookshot here');
            expect(fs.existsSync(path.join(tmpDir, 'custom-pins.json'))).toBe(true);

            phoneWs.send(
                JSON.stringify({
                    type: 'pin:custom:delete',
                    gameId: '2ship2harkinian',
                    pinId: 'note_hookshot_1',
                }),
            );
            await new Promise(r => setTimeout(r, 60));

            const tabletCustomAfterDel = lastMsg(received, 'ui:customPins');
            expect(tabletCustomAfterDel.customPins['2ship2harkinian']).toBeUndefined();

            phoneWs.close();
            goodWs.close();

            // 6. Verify zero-dependency QR encoder generates valid ISO/IEC 18004 finder patterns
            const qr = encodeQrMatrix(
                'http://192.168.1.20:4310/#token=deadbeefcafebabe0123456789abcdef&role=map-kiosk',
            );
            expect(qr.length).toBe(37); // Version 5 (37x37)
            expect(qr[0].slice(0, 7)).toEqual([true, true, true, true, true, true, true]);
            expect(qr[3][3]).toBe(true);

            const types = received.map(m => m.type);
            expect(types).toContain('state:full');
            expect(types).toContain('event');
            expect(types).toContain('state:patch');

            const patchMsg = firstMsg(received, 'state:patch');
            expect(patchMsg.patch.position?.z).toBe(3450);
            expect(patchMsg.seq).toBe(patchMsg.baseSeq + 1);
        } finally {
            await daemon.stop();
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    });

    it('supports zero-token LAN mode with Origin protection and hydrates idle screens from persisted lastSession', async () => {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-lan-test-'));
        fs.writeFileSync(
            path.join(tmpDir, 'index.html'),
            '<!doctype html><html><body>ok</body></html>',
        );
        const port = 15310 + Math.floor(Math.random() * 500);

        const sohSample = decodeSohSnapshot({
            timestamp: Date.now(),
            frame: 400,
            gameMode: 0,
            hasValidSave: true,
            questId: 0,
            linkAge: 1,
            sceneNum: 0x00, // Deku Tree
            roomId: 0,
            pauseState: 0,
            csState: 0,
            sceneSetupIndex: 0,
            health: 0x30,
            healthCapacity: 0x30,
            magicLevel: 0,
            magic: 0,
            magicCapacity: 0,
            rupees: 25,
            gsTokens: 2,
            equippedButton0: 0x3b,
            invItems: Array(24).fill(0xff),
            invEquipment: 0x0011,
            invUpgrades: 0,
            questItems: 0,
            dungeonItemsByte: 0,
            smallKeys: 0,
            eventChkInf: Array(14).fill(0),
            pos: { x: 0, y: 0, z: 0 },
            yawU16: 0,
        });

        // Start zero-token daemon, ingest OoT state, then stop game (persisting last-session.json)
        const daemon1 = new GameSlateDaemon({
            port,
            webDistDir: tmpDir,
            registryDir: REGISTRY_DIR,
            configDir: tmpDir,
            ipcSocketPath: path.join(tmpDir, 'gs1.sock'),
        });
        await daemon1.start();
        try {
            daemon1.ingestGameState('ship-of-harkinian', 1, ['location', 'map_2d'], sohSample);
            daemon1.ingestGameStopped('ship-of-harkinian');

            // Cross-origin WebSocket upgrade MUST still be rejected with 403 Forbidden
            const evilWs = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
                headers: { Origin: 'https://evil.example.com' },
            });
            const evilCode = await new Promise<string>(resolve => {
                evilWs.on('unexpected-response', (_req, res) => resolve(String(res.statusCode)));
                evilWs.on('error', () => resolve('err'));
            });
            expect(evilCode).toBe('403');
        } finally {
            await daemon1.stop();
        }

        // Restart zero-token daemon cold and connect with ZERO token (simulating fresh iPad Home Screen WebClip)
        const daemon2 = new GameSlateDaemon({
            port,
            webDistDir: tmpDir,
            registryDir: REGISTRY_DIR,
            configDir: tmpDir,
            ipcSocketPath: path.join(tmpDir, 'gs2.sock'),
        });
        await daemon2.start();
        try {
            const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
            const hello = await new Promise<WsMsgOf<'hello'>>(resolve => {
                ws.on('message', d => {
                    const m = wsJson(d);
                    if (m.type === 'hello') resolve(m);
                });
            });
            expect(hello.activeGameId).toBeNull();
            expect(hello.lastSession?.gameId).toBe('ship-of-harkinian');
            expect(hello.lastSession?.state.locationId).toBe('deku_tree');
            ws.close();
        } finally {
            await daemon2.stop();
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    });

    it('sanitizes poisoned (Empty response), Error, consecutive same-role, and >8 turns in cleanPersistedTurns & sanitizeChatHistoryForLlm', () => {
        const cleaned = sanitizeChatHistoryForLlm([
            { role: 'assistant', content: 'Orphan assistant turn' },
            { role: 'user', content: 'Who is Koume?' },
            { role: 'assistant', content: '(Empty response)' },
            { role: 'user', content: 'Where do I go?' },
            { role: 'assistant', content: 'Follow the monkey in the Woods of Mystery.' },
            { role: 'user', content: 'Interrupted turn' },
            { role: 'assistant', content: 'Error: Network lost' },
            { role: 'user', content: 'Dangling user turn' },
        ]);
        expect(cleaned).toEqual([
            { role: 'user', content: 'Where do I go?' },
            { role: 'assistant', content: 'Follow the monkey in the Woods of Mystery.' },
        ]);

        // cleanPersistedTurns preserves rich UI metadata (tier, trailLabel) and keeps full valid history (>8 turns),
        // while sanitizeChatHistoryForLlm truncates to the most recent 8 turns starting with user.
        const longRaw = [
            { role: 'user' as const, content: 'Draft 1', tier: 1 as const },
            { role: 'user' as const, content: 'Q1', tier: 2 as const },
            { role: 'assistant' as const, content: 'A1', trailLabel: 'Route 1' },
            { role: 'user' as const, content: 'Q2' },
            { role: 'assistant' as const, content: 'A2' },
            { role: 'user' as const, content: 'Q3' },
            { role: 'assistant' as const, content: '…' },
            { role: 'user' as const, content: 'Q4' },
            { role: 'assistant' as const, content: 'A4' },
            { role: 'user' as const, content: 'Q5' },
            { role: 'assistant' as const, content: 'A5' },
            { role: 'user' as const, content: 'Q6' },
            { role: 'assistant' as const, content: 'A6' },
        ];
        const persisted = cleanPersistedTurns(longRaw);
        expect(persisted).toHaveLength(10); // 5 clean pairs (Q1/A1, Q2/A2, Q4/A4, Q5/A5, Q6/A6)
        expect(persisted[0]).toEqual({ role: 'user', content: 'Q1', tier: 2 });
        expect(persisted[1]).toEqual({ role: 'assistant', content: 'A1', trailLabel: 'Route 1' });

        const windowForLlm = sanitizeChatHistoryForLlm(persisted);
        expect(windowForLlm).toHaveLength(8); // Last 4 pairs: Q2..A6
        expect(windowForLlm[0]).toEqual({ role: 'user', content: 'Q2' });
        expect(windowForLlm[7]).toEqual({ role: 'assistant', content: 'A6' });
    });

    it("evaluates Majora's Mask live 3-Day Clock & Bomber's Schedule with exact time windows and obtained masks", () => {
        expect(formatTerminaClock(360)).toBe('6:00 AM');
        expect(formatTerminaClock(0)).toBe('12:00 AM');
        expect(formatTerminaClock(930)).toBe('3:30 PM');

        // 0xa667 in Zelda u16 time = 15:36 (3:36 PM = 936 minutes) on Day 2 -> Kafei's Hideout (3:10 PM - 10:00 PM) is active_now!
        const mmState = decodeTwoShipSnapshot({
            timestamp: Date.now(),
            frame: 500,
            gameMode: 0,
            hasValidSave: true,
            saveType: 0,
            isFirstCycle: 0,
            day: 2,
            isNight: 0,
            timeU16: 0xa667,
            playerForm: 4,
            equippedMask: 0,
            sceneId: 0x70, // laundry_pool
            roomId: 0,
            pauseState: 0,
            csState: 0,
            health: 0x30,
            healthCapacity: 0x30,
            magicLevel: 1,
            magic: 0x30,
            magicCapacity: 0x30,
            rupees: 95,
            equipsMask: 0x11,
            equippedBtn0: 0x00,
            invItems: [0x00, 0x32, 0x37, 0x47, ...Array(44).fill(0xff)], // ocarina, deku_mask, kafeis_mask, blast_mask
            questItems: 0,
            dungeonItemsByte: 0,
            smallKeys: 0,
            strayFairies: 0,
            weekEventReg: Array(32).fill(0),
            pos: { x: 0, y: 0, z: 0 },
            yawU16: 0,
        });

        expect(mmState.stats?.clockMinutes).toBe(936);
        const sched = evaluateMmBomberSchedule(mmState);
        expect(sched.currentPhase).toBe('day_2');
        expect(sched.currentDayNum).toBe(2);
        expect(sched.clockText).toBe('3:36 PM');
        expect(sched.hoursUntilMoonfall).toBeCloseTo(38.4, 1); // Day 2 3:36 PM -> 38.4h until Dawn of Day 4!
        expect(sched.regularMasksOwned).toBe(2); // kafeis_mask + blast_mask
        expect(sched.transformationMasksOwned).toBe(1); // deku_mask
        expect(MM_PAUSE_MASK_GRID_24).toHaveLength(24);
        for (const mId of MM_PAUSE_MASK_GRID_24) {
            expect(MM_MASK_GUIDE[mId], `Missing mask guide for ${mId}`).toBeDefined();
        }
        expect(
            MM_OCARINA_SONGS.some(
                s => s.id === 'song_inverted_time' && s.unlockedBy === 'song_time',
            ),
        ).toBe(true);

        const kafeiHideout = sched.entries.find(e => e.id === 'kafei_pendant_day2')!;
        expect(kafeiHideout.timingStatus).toBe('active_now');
        expect(kafeiHideout.isHere).toBe(true);
        expect(kafeiHideout.obtained).toBe(false);

        const sakon = sched.entries.find(e => e.id === 'sakon_robbery')!;
        expect(sakon.obtained).toBe(true);

        const cremia = sched.entries.find(e => e.id === 'cremia_milk_escort')!;
        expect(cremia.timingStatus).toBe('tonight');

        // Verify granular Zelda sub-goals resolve completion from live inventory (`completedByItems`) while keeping boss goal active
        const mmManifest = GameManifestSchema.parse(
            JSON.parse(
                fs.readFileSync(
                    path.join(REGISTRY_DIR, 'games/2ship2harkinian/manifest.json'),
                    'utf8',
                ),
            ),
        );
        const dpGoals = getActiveObjectivesForDifficulty(mmManifest, 'deku_palace', 'day_2');
        expect(dpGoals.length).toBe(2);
        const withSonata = { ...mmState, inventory: [...mmState.inventory, 'song_sonata'] };
        const shuffled = (s: GameState) => variantShuffling(s, mmPack.catalogue) === 'shuffled';
        const rando = { ...withSonata, variant: 'randomizer' };
        expect(getObjectiveStatus(dpGoals[0], withSonata, shuffled(withSonata))).toBe('complete');
        expect(getObjectiveStatus(dpGoals[1], withSonata, shuffled(withSonata))).toBe('incomplete');
        expect(getObjectiveStatus(dpGoals[0], rando, shuffled(rando))).toBe('incomplete');
    });

    it('tracks local LLM telemetry and automatically falls back to claude-haiku-4-5 on 0-char upstream stream', async () => {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-llm-telemetry-'));
        fs.writeFileSync(
            path.join(tmpDir, 'index.html'),
            '<!doctype html><html><body>ok</body></html>',
        );
        fs.writeFileSync(
            path.join(tmpDir, 'llm.json'),
            JSON.stringify({
                provider: 'anthropic',
                account: 'test',
                model: 'claude-sonnet-5-5',
                token: 'sk-ant-api-test',
            }),
            { mode: 0o600 },
        );
        const port = 15850 + Math.floor(Math.random() * 400);
        const token = '0123456789abcdef0123456789abcdef';
        const daemon = new GameSlateDaemon(
            {
                port,
                webDistDir: tmpDir,
                registryDir: REGISTRY_DIR,
                configDir: tmpDir,
                ipcSocketPath: path.join(tmpDir, 'gs-llm.sock'),
            },
            token,
        );

        const origFetch = globalThis.fetch;
        const upstreamCalls: Array<{ model: string; thinking?: unknown; maxTokens?: number }> = [];
        await daemon.start();
        try {
            // Intercept only Anthropic upstream calls while allowing local HTTP calls to 127.0.0.1
            globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
                const url = requestUrl(input);
                if (url === 'https://api.anthropic.com/v1/messages') {
                    const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}');
                    upstreamCalls.push({
                        model: body.model,
                        thinking: body.thinking,
                        maxTokens: body.max_tokens,
                    });
                    // Pre-flight 1-token quota probe succeeds and returns unified ratelimit headers
                    if (body.max_tokens === 1) {
                        return new Response(JSON.stringify({ id: 'msg_probe' }), {
                            status: 200,
                            headers: {
                                'content-type': 'application/json',
                                'anthropic-ratelimit-unified-status': 'allowed',
                                'anthropic-ratelimit-unified-5h-utilization': '0.42',
                                'anthropic-ratelimit-unified-7d-utilization': '0.18',
                            },
                        });
                    }
                    const encoder = new TextEncoder();
                    // Primary Sonnet 5.5 emits 0 text chars; fallback Haiku 4.5 emits visible text
                    const sseText =
                        body.model === 'claude-sonnet-5-5'
                            ? `data: {"type":"message_start"}\n\ndata: [DONE]\n\n`
                            : `data: {"type":"content_block_delta","delta":{"text":"Head north through the Clock Tower doors."}}\n\ndata: [DONE]\n\n`;
                    return new Response(
                        new ReadableStream({
                            start(controller) {
                                controller.enqueue(encoder.encode(sseText));
                                controller.close();
                            },
                        }),
                        {
                            status: 200,
                            headers: {
                                'content-type': 'text/event-stream',
                                'anthropic-ratelimit-unified-status': 'allowed',
                                'anthropic-ratelimit-unified-5h-utilization': '0.45',
                                'anthropic-ratelimit-unified-7d-utilization': '0.18',
                            },
                        },
                    );
                }
                return origFetch(input, init);
            };

            // 1. Trigger primary request -> runs 1-token preflight probe, then primary Sonnet, then 0-char fallback Haiku 4.5
            const r1 = await origFetch(`http://127.0.0.1:${port}/api/llm/stream`, {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                    'x-gameslate-token': token,
                },
                body: JSON.stringify({
                    systemPrompt: 'You are a concise game guide.',
                    history: [],
                    userMessage: 'Where next?',
                    fast: false,
                }),
            });
            expect(r1.status).toBe(200);
            const sseOut1 = await r1.text();
            expect(sseOut1).toContain('Head north through the Clock Tower doors.');
            expect(upstreamCalls).toHaveLength(3);
            expect(upstreamCalls[0]).toMatchObject({ model: 'claude-haiku-4-5', maxTokens: 1 });
            expect(upstreamCalls[1]).toMatchObject({
                model: 'claude-sonnet-5-5',
                thinking: { type: 'between_tools' },
            });
            expect(upstreamCalls[2]).toMatchObject({
                model: 'claude-haiku-4-5',
                thinking: undefined,
            });

            // 2. Trigger fast-mode request directly to Haiku 4.5 (quota is fresh <2m, so ZERO extra probe call!)
            const r2 = await origFetch(`http://127.0.0.1:${port}/api/llm/stream`, {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                    'x-gameslate-token': token,
                },
                body: JSON.stringify({
                    systemPrompt: 'You are a concise game guide.',
                    history: [],
                    userMessage: 'Quick nudge',
                    fast: true,
                }),
            });
            expect(r2.status).toBe(200);
            await r2.text();
            expect(upstreamCalls).toHaveLength(4);

            // 3. Simulate hitting 5-hour rate limit -> verify subsequent request returns early WITHOUT hitting upstream!
            globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
                const url = requestUrl(input);
                if (url === 'https://api.anthropic.com/v1/messages') {
                    upstreamCalls.push({ model: 'rate_limited_hit' });
                    const futureResetSec = Math.floor(Date.now() / 1000) + 3600;
                    return new Response(
                        JSON.stringify({ type: 'error', error: { type: 'rate_limit_error' } }),
                        {
                            status: 429,
                            headers: {
                                'content-type': 'application/json',
                                'anthropic-ratelimit-unified-status': 'rejected',
                                'anthropic-ratelimit-unified-representative-claim': 'five_hour',
                                'anthropic-ratelimit-unified-5h-utilization': '1.02',
                                'anthropic-ratelimit-unified-5h-reset': String(futureResetSec),
                                'anthropic-ratelimit-unified-7d-utilization': '0.31',
                            },
                        },
                    );
                }
                return origFetch(input, init);
            };

            const r3 = await origFetch(`http://127.0.0.1:${port}/api/llm/stream`, {
                method: 'POST',
                headers: { 'content-type': 'application/json', 'x-gameslate-token': token },
                body: JSON.stringify({
                    systemPrompt: 'Guide',
                    history: [],
                    userMessage: 'Hit limit',
                }),
            });
            expect(r3.status).toBe(429);
            const j3 = await r3.json();
            expect(j3.rateLimited).toBe(true);
            expect(j3.error).toContain('5-hour usage limit');
            expect(j3.error).toContain('102%');
            const callsAfter429 = upstreamCalls.length;

            // Next request MUST return 429 early in <1ms with ZERO new upstream calls!
            const r4 = await origFetch(`http://127.0.0.1:${port}/api/llm/stream`, {
                method: 'POST',
                headers: { 'content-type': 'application/json', 'x-gameslate-token': token },
                body: JSON.stringify({
                    systemPrompt: 'Guide',
                    history: [],
                    userMessage: 'Blocked preflight',
                }),
            });
            expect(r4.status).toBe(429);
            expect(upstreamCalls.length).toBe(callsAfter429);

            // 4. Verify /healthz reports accurate local telemetry & quota state
            const hz = await (await origFetch(`http://127.0.0.1:${port}/healthz`)).json();
            expect(hz.serverLlm.available).toBe(true);
            expect(hz.serverLlm.quota.status).toBe('rate_limited');
            expect(hz.serverLlm.telemetry).toMatchObject({
                requests: 3,
                fastRequests: 1,
                fallbacks: 1,
                errors: 0,
            });
        } finally {
            globalThis.fetch = origFetch;
            await daemon.stop();
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    });
});

describe('Quick Reference Dialog Catalogs (MM & OoT Ocarina Melodies + Cycle Cheat Sheets)', () => {
    /* OoT songs now live in the OoT pack catalogue; see games/ship-of-harkinian/pack.test.ts */
    it("validates all 12 Majora's Mask songs and Termina cheat cards", async () => {
        const { MM_OCARINA_SONGS, MM_QUICK_REFERENCE_CARDS } =
            await import('../games/2ship2harkinian/schedule.js');
        expect(MM_OCARINA_SONGS).toHaveLength(12);
        expect(MM_QUICK_REFERENCE_CARDS.length).toBeGreaterThanOrEqual(3);

        const validNotes = new Set(['A', 'up', 'down', 'left', 'right']);
        for (const song of MM_OCARINA_SONGS) {
            expect(song.notes.length).toBeGreaterThanOrEqual(5);
            for (const n of song.notes) {
                expect(validNotes.has(n)).toBe(true);
            }
            expect(['utility', 'story']).toContain(song.category);
        }
    });
});
