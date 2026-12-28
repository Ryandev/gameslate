import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { deadlineIn } from '@gameslate/sources';
import {
    GameManifestSchema,
    mapPointToWorld,
    ServerWsMessageSchema,
    worldToMapPoint,
    type GameManifest,
    type GamePack,
    type GameState,
    type ServerWsMessage,
} from '@gameslate/sdk';
import { GameSlateDaemon, NO_MISSION_LABELS, PackCatalog } from '@gameslate/daemon';
import { encodeQrMatrix } from '../packages/web/src/qr.js';
import { cleanPersistedTurns, sanitizeChatHistoryForLlm } from '../packages/web/src/ai/llm.js';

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
/* Waits for the frame itself, not a fixed sleep: a 60 ms sleep missed a frame in a loaded full
 * check (2026-12-06). The timeout only bounds a frame that never comes. */
const FRAME_TIMEOUT_MS = 5000;
async function framesArrived(
    msgs: readonly WsMsg[],
    type: WsMsg['type'],
    count: number,
): Promise<void> {
    const passed = deadlineIn(FRAME_TIMEOUT_MS);
    while (framesOf(msgs, type).length < count) {
        if (passed()) throw new Error(`no ${type} frame received`);
        await new Promise(r => setTimeout(r, 5));
    }
}

/*
 * Hand-made game data: the daemon is game-agnostic, so these tests use made-up games. `test-game`
 * carries registry data (as its plugin would), `other-game` has local assets and player notes,
 * `third-game` has hand-marked pins.
 */
const GAME = 'test-game';
const OTHER = 'other-game';
const THIRD = 'third-game';
const calibration = (id: string, world: [number, number, number]) => ({
    id,
    label: id,
    world,
    kind: 'calibration' as const,
});
const TEST_MANIFEST: GameManifest = GameManifestSchema.parse({
    schemaVersion: 1,
    gameId: GAME,
    requiresStateSchema: 2,
    title: 'Test Game',
    capabilities: ['location', 'map_2d'],
    locations: {
        street: {
            name: 'Street',
            map: {
                viewBox: [800, 600],
                hysteresisMs: 500,
                layers: [
                    {
                        id: 'street-main',
                        name: 'Street',
                        priority: 0,
                        rooms: [103],
                        svg: `games/${GAME}/maps/street-main.svg`,
                        /* rotated, scaled and offset so the round trip below is not trivial */
                        affine: [0.08, 0.02, 380, -0.02, 0.08, 40],
                        headingOffsetDeg: 0,
                        headingSign: 1,
                        landmarks: [
                            calibration('ref_a', [0, 0, 0]),
                            calibration('ref_b', [1000, 0, 0]),
                            calibration('ref_c', [0, 0, 1000]),
                        ],
                    },
                ],
            },
        },
    },
    items: {},
});
/** A plugin's registry folder holding TEST_MANIFEST. */
function writeTestRegistry(dir: string): string {
    const root = path.join(dir, 'registry');
    fs.mkdirSync(path.join(root, 'games', GAME, 'maps'), { recursive: true });
    fs.writeFileSync(
        path.join(root, 'games', GAME, 'manifest.json'),
        JSON.stringify(TEST_MANIFEST),
    );
    return root;
}
const inStreet = (position: NonNullable<GameState['position']>): GameState => ({
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: Date.now() },
    locationId: 'street',
    difficulty: 'agent',
    position,
    inventory: ['falcon_2'],
    objectives: { obj_1: 'incomplete', obj_2: 'incomplete' },
    flags: {},
});

/* The test game's pack, from plugin `test-plugin` 1.0.0: a saved session is shown only with it. */
const TEST_PACK: GamePack = {
    id: GAME,
    title: 'Test Game',
    world: { unitsPerMeter: 1 },
    catalogue: {
        items: [],
        counters: [],
        flagSets: [],
        inventoryLayouts: [],
        missions: [],
        collectibles: [],
        reference: [],
        chips: [],
        pinRules: [],
    },
};
const testPacks = () =>
    new PackCatalog(
        /* pins may name only a game a pack provides (NETWORK-24): the two the test marks pins in */
        [TEST_PACK, { ...TEST_PACK, id: OTHER }, { ...TEST_PACK, id: THIRD }],
        [],
        NO_MISSION_LABELS,
        new Map([[GAME, { id: 'test-plugin', version: '1.0.0' }]]),
    );

describe('Daemon Integration: CSP, Sequenced Patches & Event Debounce (C4, H4, H7)', () => {
    it('serves CSP, and streams sequenced state:full / state:patch', async () => {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-test-'));
        fs.writeFileSync(
            path.join(tmpDir, 'index.html'),
            '<!doctype html><html><head></head><body>ok</body></html>',
        );

        const localAssetsDir = path.join(tmpDir, 'local-assets');
        fs.mkdirSync(path.join(localAssetsDir, `${OTHER}/icons`), { recursive: true });
        fs.writeFileSync(
            path.join(localAssetsDir, `${OTHER}/assets-manifest.json`),
            JSON.stringify({
                schemaVersion: 1,
                gameId: OTHER,
                icons: ['mask'],
                maps: [],
            }),
        );
        fs.writeFileSync(path.join(localAssetsDir, `${OTHER}/icons/mask.webp`), 'RIFFwebp');

        const daemon = new GameSlateDaemon({
            port: 0,
            webDistDir: tmpDir,
            localAssetsDir,
            configDir: tmpDir,
            ipcSocketPath: null,
            network: { saved: false, fixed: false },
        });
        daemon.setRegistry(
            new Map([[GAME, writeTestRegistry(tmpDir)]]),
            new Map([[GAME, TEST_MANIFEST]]),
        );
        daemon.setPacks(testPacks());

        await daemon.start();
        const port = daemon.port;
        try {
            // 1. Verify strict CSP header on HTML + /local-assets/ WebP & path-traversal protection
            const htmlResp = await fetch(`http://127.0.0.1:${port}/`);
            expect(htmlResp.status).toBe(200);
            expect(htmlResp.headers.get('content-security-policy')).toContain("default-src 'self'");

            const assetManifestResp = await fetch(
                `http://127.0.0.1:${port}/local-assets/${OTHER}/assets-manifest.json`,
            );
            expect(assetManifestResp.status).toBe(200);
            const assetWebpResp = await fetch(
                `http://127.0.0.1:${port}/local-assets/${OTHER}/icons/mask.webp`,
            );
            expect(assetWebpResp.status).toBe(200);
            expect(assetWebpResp.headers.get('content-type')).toBe('image/webp');
            const assetTravResp = await fetch(
                `http://127.0.0.1:${port}/local-assets/%2e%2e/%2e%2e/etc/passwd`,
            );
            expect(assetTravResp.status).toBe(404);

            // 2. Verify bundled /registry/ serves manifest cleanly and blocks path traversal (both normalized and %2e%2e encoded)
            const regResp = await fetch(
                `http://127.0.0.1:${port}/registry/games/${GAME}/manifest.json`,
            );
            expect(regResp.status).toBe(200);
            expect(GameManifestSchema.parse(await regResp.json())).toEqual(TEST_MANIFEST);
            const travResp1 = await fetch(`http://127.0.0.1:${port}/registry/../../etc/passwd`);
            expect(travResp1.status).toBe(404);
            const travResp2 = await fetch(
                `http://127.0.0.1:${port}/registry/%2e%2e/%2e%2e/etc/passwd`,
            );
            expect(travResp2.status).toBe(404);

            // 3. A screen is welcomed at once (no token since 2026-12-12): sequenced state:full -> patch
            const goodWs = new WebSocket(`ws://127.0.0.1:${port}/ws`);
            const received: WsMsg[] = [];
            await new Promise<void>(resolve => {
                goodWs.on('message', d => {
                    const m = wsJson(d);
                    received.push(m);
                    if (m.type === 'hello') resolve();
                });
            });

            const baseState = inStreet({ x: 528, y: 77, z: 3494, headingDeg: 180, roomId: 103 });

            daemon.ingestGameState(GAME, 1, ['location', 'map_2d'], baseState);
            daemon.ingestGameState(GAME, 1, ['location', 'map_2d'], {
                ...baseState,
                position: { x: 528, y: 77, z: 3450, headingDeg: 180, roomId: 103 },
            });

            await framesArrived(received, 'state:patch', 1);
            await framesArrived(received, 'event', 1);

            // 5. Connect a second screen (Phone joining mid-session alongside Tablet):
            //    - receives `connectedClients: 2` and daemon-buffered `recentEvents`
            //    - sending `spotlight` on Phone broadcasts `ui:spotlight` to Tablet!
            const phoneWs = new WebSocket(`ws://127.0.0.1:${port}/ws`);
            const phoneReceived: WsMsg[] = [];
            await new Promise<void>(resolve => {
                phoneWs.on('message', d => {
                    const m = wsJson(d);
                    phoneReceived.push(m);
                    if (m.type === 'hello') resolve();
                });
            });

            const phoneHello = firstMsg(phoneReceived, 'hello');
            expect(phoneHello.connectedClients).toBe(2);
            /* SHELL-28: a screen joining mid-run is told the state is the player's */
            expect(firstMsg(received, 'state:full').played).toBe(true);
            await framesArrived(phoneReceived, 'state:full', 1);
            expect(firstMsg(phoneReceived, 'state:full').played).toBe(true);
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
            await framesArrived(received, 'ui:spotlight', 1);
            await framesArrived(received, 'ui:trail', 1);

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
                    gameId: THIRD,
                    pinKey: 'tower:act_r2_9',
                    done: true,
                }),
            );
            await framesArrived(received, 'ui:completedPins', 1);

            const tabletPins = firstMsg(received, 'ui:completedPins');
            expect(tabletPins).toBeDefined();
            expect(tabletPins.completedPins[THIRD]).toEqual(['tower:act_r2_9']);

            // 5b. Verify Custom User Map Notes ("Breadcrumb Pins"): inverse mapPointToWorld + cross-screen upsert/delete sync!
            const streetLayer = TEST_MANIFEST.locations.street?.map?.layers[0];
            if (!streetLayer) throw new Error('TEST_MANIFEST has no street layer');
            const [invX, invY, invZ] = mapPointToWorld(streetLayer, 420, 310, 77);
            const roundtripUv = worldToMapPoint(streetLayer, {
                x: invX,
                y: invY,
                z: invZ,
                headingDeg: 0,
            });
            expect(roundtripUv.u).toBeCloseTo(420, 0);
            expect(roundtripUv.v).toBeCloseTo(310, 0);

            const customBefore = framesOf(received, 'ui:customPins').length;
            phoneWs.send(
                JSON.stringify({
                    type: 'pin:custom:upsert',
                    gameId: OTHER,
                    pin: {
                        id: 'note_hookshot_1',
                        locationId: 'cliffs',
                        layerId: 'cliffs-main',
                        u: 420,
                        v: 310,
                        world: [invX, invY, invZ],
                        label: 'Need Hookshot here',
                        note: 'High cliff ledge above waterfall',
                        createdAt: 1795700000000,
                    },
                }),
            );
            await framesArrived(received, 'ui:customPins', customBefore + 1);

            const tabletCustom = lastMsg(received, 'ui:customPins');
            expect(tabletCustom).toBeDefined();
            expect(tabletCustom.customPins[OTHER]).toHaveLength(1);
            expect(tabletCustom.customPins[OTHER][0].label).toBe('Need Hookshot here');
            expect(fs.existsSync(path.join(tmpDir, 'custom-pins.json'))).toBe(true);

            phoneWs.send(
                JSON.stringify({
                    type: 'pin:custom:delete',
                    gameId: OTHER,
                    pinId: 'note_hookshot_1',
                }),
            );
            await framesArrived(received, 'ui:customPins', customBefore + 2);

            const tabletCustomAfterDel = lastMsg(received, 'ui:customPins');
            expect(tabletCustomAfterDel.customPins[OTHER]).toBeUndefined();

            /* the game quitting tells every screen that no game runs now */
            daemon.ingestGameStopped(GAME);
            await framesArrived(received, 'game:stopped', 1);
            expect(lastMsg(received, 'game:stopped').gameId).toBe(GAME);

            phoneWs.close();
            goodWs.close();

            // 6. Verify zero-dependency QR encoder generates valid ISO/IEC 18004 finder patterns
            const qr = encodeQrMatrix(
                'http://192.168.1.20:4310/#carry=deadbeefcafebabe0123456789abcdef&role=map-kiosk',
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

    it('welcomes any LAN screen with Origin protection and hydrates idle screens from persisted lastSession', async () => {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-lan-test-'));
        fs.writeFileSync(
            path.join(tmpDir, 'index.html'),
            '<!doctype html><html><head></head><body>ok</body></html>',
        );

        const sample: GameState = {
            ...inStreet({ x: 0, y: 0, z: 0, headingDeg: 0 }),
            locationId: 'tree',
        };

        // Start the daemon, ingest OoT state, then stop game (persisting last-session.json)
        const daemon1 = new GameSlateDaemon({
            port: 0,
            webDistDir: tmpDir,
            configDir: tmpDir,
            ipcSocketPath: null,
            network: { saved: false, fixed: false },
        });
        daemon1.setPacks(testPacks());
        await daemon1.start();
        const port = daemon1.port;
        try {
            daemon1.ingestGameState(GAME, 1, ['location', 'map_2d'], sample);
            daemon1.ingestGameStopped(GAME);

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

        // Restart the daemon cold and connect (simulating fresh iPad Home Screen WebClip)
        const daemon2 = new GameSlateDaemon({
            port,
            webDistDir: tmpDir,
            configDir: tmpDir,
            ipcSocketPath: null,
            network: { saved: false, fixed: false },
        });
        daemon2.setPacks(testPacks());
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
            expect(hello.lastSession?.gameId).toBe(GAME);
            expect(hello.lastSession?.state.locationId).toBe('tree');
            ws.close();
        } finally {
            await daemon2.stop();
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    });

    it("SHELL-28: a screen that joins during a game's boot is told it is not the player's", async () => {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-boot-test-'));
        fs.writeFileSync(
            path.join(tmpDir, 'index.html'),
            '<!doctype html><html><head></head></html>',
        );
        const daemon = new GameSlateDaemon({
            port: 0,
            webDistDir: tmpDir,
            configDir: tmpDir,
            ipcSocketPath: null,
            network: { saved: false, fixed: false },
        });
        daemon.setPacks(testPacks());
        await daemon.start();
        try {
            const boot: GameState = {
                ...inStreet({ x: 0, y: 0, z: 0, headingDeg: 0 }),
                phase: 'loading',
                locationId: 'menus',
            };
            daemon.ingestGameState(GAME, 1, ['location'], boot);
            const ws = new WebSocket(`ws://127.0.0.1:${daemon.port}/ws`);
            const received: WsMsg[] = [];
            ws.on('message', d => received.push(wsJson(d)));
            await framesArrived(received, 'state:full', 1);
            expect(firstMsg(received, 'state:full').played).toBe(false);
            ws.close();
        } finally {
            await daemon.stop();
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    });

    it('sanitizes poisoned (Empty response), Error, consecutive same-role, and >8 turns in cleanPersistedTurns & sanitizeChatHistoryForLlm', () => {
        /* typed questions, sent as written (CHAT-10) */
        const cleaned = sanitizeChatHistoryForLlm([
            { role: 'assistant', content: 'Orphan assistant turn' },
            { role: 'user', content: 'Who is the witch?', asked: 'typed' },
            { role: 'assistant', content: '(Empty response)' },
            { role: 'user', content: 'Where do I go?', asked: 'typed' },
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
            { role: 'user' as const, content: 'Q2', asked: 'typed' as const },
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
});
