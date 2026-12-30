import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConsentDesk } from '../attach/consent-desk.js';
import { ReadingBlocks } from '../attach/reading-blocks.js';
import { ReadingConsents } from '../attach/reading-consents.js';
import type { PermissionsListing } from '../attach/permission-view.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { grantsFor, loaded } from '../testing/plugin-control.js';
import { routeServer } from '../testing/route-server.js';
import { PluginControl } from './control.js';

/* The Permissions page's routes (docs/specs/settings.md, SETTINGS-277 to 280, 283): a real control
 * with a real desk over files in a temporary home, and the routes served as they are. */

let home: string;
let lines: string[];
beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-perm-routes-'));
    vi.stubEnv('HOME', home);
    fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
    lines = [];
});
afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(home, { recursive: true, force: true });
});

const configDir = () => path.join(home, '.config');

function rig(
    withDesk: 'desk' | 'none' | 'none-for-tests' = 'desk',
    twoGames = false,
    twoBuilds: boolean | ReadonlyArray<{ id: string; name: string }> = false,
) {
    fs.mkdirSync(configDir(), { recursive: true });
    const l = loaded();
    const only = l.plugins[0];
    if (twoBuilds && only)
        l.plugins[0] = {
            ...only,
            manifest: {
                ...only.manifest,
                games: only.manifest.games.map(g => ({
                    ...g,
                    builds:
                        twoBuilds === true
                            ? [
                                  { id: 'b1', name: 'First' },
                                  { id: 'b2', name: 'Second' },
                              ]
                            : [...twoBuilds],
                })),
            },
        };
    const first = l.plugins[0];
    if (twoGames && first)
        l.plugins[0] = {
            ...first,
            manifest: {
                ...first.manifest,
                games: [
                    ...first.manifest.games,
                    ...first.manifest.games.map(g => ({ ...g, id: 'g2', title: 'Game two' })),
                ],
            },
        };
    const blocks = new ReadingBlocks(configDir(), () => {});
    const consents = new ReadingConsents(configDir(), () => {});
    const consent = new ConsentDesk({
        consents,
        blocks,
        plugins: () => l.plugins,
        pc: () => null,
        exePathOf: () => ({ kind: 'gone' }),
        log: () => {},
        say: () => {},
        readable: () => {},
        unreadable: () => {},
    });
    const control = new PluginControl({
        loaded: l,
        fileGrants: grantsFor(configDir(), l),
        startAssetJob: () => ({
            done: Promise.resolve({
                built: 1,
                upToDate: 0,
                failed: 0,
                cancelled: false,
                undeclaredPinCategories: [],
            }),
            cancel: () => {},
        }),
        downloads: { fileFor: () => Promise.reject(new Error('no downloads')) },
        blocks,
        consent: withDesk === 'desk' ? consent : undefined,
        buildsWithoutDesk: withDesk === 'none-for-tests',
        reading: () => ({ records: [], activeGame: null }),
        coreVersion: '2.0.0',
        entryFile: '/not-run-by-these-tests',
        localAssetsDir: path.join(home, 'local-assets'),
        onLiveSources: () => {},
        onAssetsUpdated: () => {},
        log: line => lines.push(line),
        gameFolders: () => gameFolderRoots(home, () => {}),
        refreshFolders: () => Promise.resolve(),
    });
    return { control };
}

async function served<T>(
    control: PluginControl,
    run: (
        call: (method: string, route: string, body?: unknown, origin?: string) => Promise<Response>,
    ) => Promise<T>,
): Promise<T> {
    const server = routeServer(control.routes());
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
    const address = server.address();
    const port = typeof address === 'object' && address !== null ? address.port : 0;
    try {
        return await run((method, route, body, origin) =>
            fetch(`http://127.0.0.1:${port}/api/permissions${route}`, {
                method,
                body: body === undefined ? undefined : JSON.stringify(body),
                headers: origin === undefined ? {} : { Origin: origin },
            }),
        );
    } finally {
        server.close();
    }
}

const listing = async (res: Response): Promise<PermissionsListing> =>
    (await res.json()) as PermissionsListing;
const allowG = () =>
    fs.writeFileSync(
        path.join(configDir(), 'reading-consents.json'),
        JSON.stringify({
            entries: [
                { pluginId: 'demo', gameId: 'g', builds: ['b1'], listed: ['b1'], answer: 'allow' },
            ],
        }),
    );

describe('the Permissions routes', () => {
    it('SETTINGS-283: the listing carries ids, titles, statuses and switch states, and nothing else', async () => {
        const { control } = rig();
        await served(control, async call => {
            const body = await listing(await call('GET', ''));
            expect(body).toEqual({
                problem: null,
                games: [
                    {
                        gameId: 'g',
                        title: 'Game',
                        plugin: { id: 'demo', name: 'Demo plugin' },
                        status: 'asks-first',
                        problem: null,
                        filesAgain: false,
                        switches: {
                            read: { on: true, usable: true },
                            live: { on: true, usable: true },
                            folders: [
                                { folder: '~/Games/g', on: true, usable: true, sharedWith: [] },
                            ],
                        },
                    },
                ],
            });
            expect(JSON.stringify(body)).not.toContain(home);
        });
    });

    it('SETTINGS-255: an Allow that covers one of the game’s two builds is Partly allowed, and Allowed once both are covered', async () => {
        const { control } = rig('desk', false, true);
        /* answered for the build that was running, with both builds listed at the time */
        fs.writeFileSync(
            path.join(configDir(), 'reading-consents.json'),
            JSON.stringify({
                entries: [
                    {
                        pluginId: 'demo',
                        gameId: 'g',
                        builds: ['b1'],
                        listed: ['b1', 'b2'],
                        answer: 'allow',
                    },
                ],
            }),
        );
        await served(control, async call => {
            const one = await listing(await call('GET', ''));
            expect(one.games[0]?.status).toBe('partly-allowed');
            fs.writeFileSync(
                path.join(configDir(), 'reading-consents.json'),
                JSON.stringify({
                    entries: [
                        {
                            pluginId: 'demo',
                            gameId: 'g',
                            builds: ['b1', 'b2'],
                            listed: ['b1', 'b2'],
                            answer: 'allow',
                        },
                    ],
                }),
            );
            const both = await listing(await call('GET', ''));
            expect(both.games[0]?.status).toBe('allowed');
        });
    });

    describe('SETTINGS-255, SETTINGS-610: a Windows program an update adds', () => {
        const entry = (builds: string[], listed: string[]) => ({
            pluginId: 'demo',
            gameId: 'g',
            builds,
            listed,
            answer: 'allow',
        });
        const status = async (
            builds: ReadonlyArray<{ id: string; name: string }>,
            entries: unknown[],
        ) => {
            const { control } = rig('desk', false, builds);
            fs.writeFileSync(
                path.join(configDir(), 'reading-consents.json'),
                JSON.stringify({ entries }),
            );
            let word: string | undefined;
            await served(control, async call => {
                word = (await listing(await call('GET', ''))).games[0]?.status;
            });
            return word;
        };
        const LINUX = { id: 'b1', name: 'First' };
        const EXE = { id: 'b2', name: 'soh.exe' };

        it('stays Allowed after an update that only adds the .exe', async () => {
            expect(await status([LINUX, EXE], [entry(['b1'], ['b1'])])).toBe('allowed');
        });

        it('is Partly allowed when a Linux build was added as well', async () => {
            const third = { id: 'b3', name: 'Third' };
            expect(await status([LINUX, EXE, third], [entry(['b1'], ['b1', 'b3'])])).toBe(
                'partly-allowed',
            );
        });

        it('counts a .exe that has an answer of its own, like any build', async () => {
            expect(
                await status([LINUX, EXE], [entry(['b1'], ['b1']), entry(['b2'], ['b1', 'b2'])]),
            ).toBe('allowed');
            const third = { id: 'b3', name: 'Third' };
            expect(
                await status(
                    [LINUX, EXE, third],
                    [entry(['b1'], ['b1', 'b3']), entry(['b2'], ['b1', 'b2', 'b3'])],
                ),
            ).toBe('partly-allowed');
        });
    });

    it('SETTINGS-278, 279: an unknown game answers 404 and nothing is written, a bad body 400', async () => {
        const { control } = rig();
        await served(control, async call => {
            const unknown = [
                ['/read', { gameId: 'nobody', on: true }],
                ['/read', { gameId: 'nobody', on: false }],
                ['/live', { gameId: 'nobody', on: false }],
                ['/folder', { gameId: 'nobody', folder: '~/Games/g', on: false }],
            ] as const;
            for (const [route, body] of unknown) {
                expect((await call('POST', route, body)).status, route).toBe(404);
            }
            expect((await call('POST', '/remove', { gameId: 'nobody' })).status).toBe(404);
            expect(fs.existsSync(path.join(configDir(), 'permissions.json'))).toBe(false);
            const bad = [
                ['/read', { gameId: 'g' }],
                ['/read', { gameId: 'g', on: 'yes' }],
                ['/read', { gameId: 'g', on: false, path: '/etc' }],
                ['/read', { gameId: 'g'.repeat(201), on: false }],
                ['/live', { on: true }],
                ['/remove', { gameId: '' }],
            ] as const;
            for (const [route, body] of bad) {
                expect((await call('POST', route, body)).status, JSON.stringify(body)).toBe(400);
            }
            expect(fs.existsSync(path.join(configDir(), 'permissions.json'))).toBe(false);
        });
    });

    it('SETTINGS-279: a folder the cog does not offer this game is refused, never a path', async () => {
        const { control } = rig();
        await served(control, async call => {
            for (const folder of ['/etc', '~/Games/other', '../../etc']) {
                const res = await call('POST', '/folder', { gameId: 'g', folder, on: false });
                expect(res.status, folder).toBe(409);
            }
            expect(fs.existsSync(path.join(configDir(), 'permissions.json'))).toBe(false);
        });
    });

    it("SETTINGS-278: a switch is written, answered with the page's listing, and a site's post is refused", async () => {
        const { control } = rig();
        await served(control, async call => {
            const live = await call('POST', '/live', { gameId: 'g', on: false });
            expect(live.status).toBe(200);
            const game = (await listing(live)).games[0];
            expect(game?.switches.live.on).toBe(false);
            const read = await call('POST', '/read', { gameId: 'g', on: false });
            expect((await listing(read)).games[0]).toMatchObject({ status: 'blocked' });
            const folder = await call('POST', '/folder', {
                gameId: 'g',
                folder: '~/Games/g',
                on: false,
            });
            expect((await listing(folder)).games[0]?.switches.folders[0]?.on).toBe(false);
            const refused = await call(
                'POST',
                '/read',
                { gameId: 'g', on: true },
                'http://evil.example',
            );
            expect(refused.status).toBe(403);
            expect((await listing(await call('GET', ''))).games[0]?.switches.read.on).toBe(false);
        });
    });

    it('SETTINGS-292: the files answer clears the mark of the game it is given for, and no sibling’s', () => {
        const { control } = rig('desk', true);
        const manifest = control.manifests()[0]?.manifest;
        if (!manifest) throw new Error('no plugin');
        fs.writeFileSync(
            path.join(configDir(), 'permissions.json'),
            JSON.stringify({
                version: 1,
                games: {
                    g: { read: true, live: true, filesAgain: true },
                    g2: { read: true, live: true, filesAgain: true },
                },
                held: {},
            }),
        );
        expect(control.filesProblem(manifest, 'g')).toMatch(/files/);
        expect(control.filesProblem(manifest, 'g2')).toMatch(/files/);
        expect(control.acceptFiles('demo', [], 'g')).toBeNull();
        expect(control.filesProblem(manifest, 'g')).toBeNull();
        /* the sibling was marked by its own Remove and asks at its own next build */
        expect(control.filesProblem(manifest, 'g2')).toMatch(/files/);
        /* a game this plugin doesn't offer clears nothing and says so */
        expect(control.acceptFiles('demo', [], 'elsewhere')).toMatch(/doesn't offer/);
        expect(control.filesProblem(manifest, 'g2')).toMatch(/files/);
    });

    it('SETTINGS-415: the paired listing says, for each game, that it must agree to the files again: left by its Remove, cleared by its own files answer, and no sibling’s', async () => {
        const { control } = rig('desk', true);
        await served(control, async call => {
            const filesAgain = async () =>
                (await listing(await call('GET', ''))).games.map(g => [g.gameId, g.filesAgain]);
            expect(await filesAgain()).toEqual([
                ['g', false],
                ['g2', false],
            ]);
            /* what a Remove leaves on a game that has maps (SETTINGS-276) */
            fs.writeFileSync(
                path.join(configDir(), 'permissions.json'),
                JSON.stringify({
                    version: 1,
                    games: {
                        g: { read: true, live: true, filesAgain: true },
                        g2: { read: true, live: true, filesAgain: true },
                    },
                    held: {},
                }),
            );
            expect(await filesAgain()).toEqual([
                ['g', true],
                ['g2', true],
            ]);
            expect(control.acceptFiles('demo', [], 'g')).toBeNull();
            expect(await filesAgain()).toEqual([
                ['g', false],
                ['g2', true],
            ]);
        });
    });

    it('SETTINGS-292: the question names the game it is asked for', () => {
        const { control } = rig('desk', true);
        const manifest = control.manifests()[0]?.manifest;
        if (!manifest) throw new Error('no plugin');
        fs.writeFileSync(
            path.join(configDir(), 'permissions.json'),
            JSON.stringify({
                version: 1,
                games: { g2: { read: true, live: true, filesAgain: true } },
                held: {},
            }),
        );
        expect(control.filesProblem(manifest, 'g2')).toContain('Game two');
        expect(control.filesProblem(manifest, 'g')).toBeNull();
    });

    it('SETTINGS-290: with the answers file damaged the readers and a running wrapper are refused, and again allowed once it is fixed', () => {
        const { control } = rig();
        const answers = path.join(configDir(), 'reading-consents.json');
        expect(control.gameBlocked('g')).toBe(false);
        expect(control.liveSources().map(s => s.gameId)).toEqual(['g']);
        fs.writeFileSync(answers, '{ nope');
        expect(control.gameBlocked('g')).toBe(true);
        expect(control.liveSources()).toEqual([]);
        expect(control.blockedSources().map(s => s.gameId)).toEqual(['g']);
        expect(control.gate().problem()).toMatch(/reading-consents\.json is damaged/);
        fs.rmSync(answers);
        expect(control.gameBlocked('g')).toBe(false);
        expect(control.liveSources().map(s => s.gameId)).toEqual(['g']);
    });

    it('SETTINGS-289: a fault inside a change answers 500 and logs a fixed line, never the error text', async () => {
        const { control } = rig();
        vi.spyOn(control.permissions, 'setLive').mockImplementation(() => {
            throw new Error('EACCES: permission denied, open /home/user/.config/permissions.json');
        });
        await served(control, async call => {
            const res = await call('POST', '/live', { gameId: 'g', on: false });
            expect(res.status).toBe(500);
            const body = JSON.stringify(await res.json());
            expect(body).not.toContain('/home/user');
            expect(body).not.toContain('EACCES');
        });
        expect(lines).toEqual(['[permissions] a change failed unexpectedly']);
    });

    it('SETTINGS-280: a change logs the game and the switch, and nothing else', async () => {
        const { control } = rig();
        await served(control, async call => {
            await call('POST', '/live', { gameId: 'g', on: false });
            await call('POST', '/remove', { gameId: 'g' });
        });
        expect(lines.filter(l => l.startsWith('[permissions]'))).toEqual([
            '[permissions] g: live off',
            '[permissions] g: permissions removed',
        ]);
    });

    it('SETTINGS-272, 274: Remove puts a game back to Asks first, and pressing it again is not an error', async () => {
        const { control } = rig();
        allowG();
        await served(control, async call => {
            await call('POST', '/live', { gameId: 'g', on: false });
            const first = await call('POST', '/remove', { gameId: 'g' });
            expect(first.status).toBe(200);
            expect((await listing(first)).games[0]).toMatchObject({ status: 'asks-first' });
            expect((await call('POST', '/remove', { gameId: 'g' })).status).toBe(200);
        });
    });

    it('SETTINGS-281, SETTINGS-293: the old routes write through the same function, so the page sees their change', async () => {
        const { control } = rig();
        const old = (route: string, body: object) => {
            const server = routeServer(control.routes());
            return new Promise<number>(resolve => {
                server.listen(0, '127.0.0.1', () => {
                    const address = server.address();
                    const port = typeof address === 'object' && address !== null ? address.port : 0;
                    void fetch(`http://127.0.0.1:${port}/api/plugins/${route}`, {
                        method: 'POST',
                        body: JSON.stringify(body),
                    }).then(res => {
                        server.close();
                        resolve(res.status);
                    });
                });
            });
        };
        expect(await old('block-game', { gameId: 'g', blocked: true })).toBe(200);
        expect(await old('feature', { pluginId: 'demo', feature: 'live', on: false })).toBe(200);
        const written = JSON.parse(
            fs.readFileSync(path.join(configDir(), 'permissions.json'), 'utf8'),
        ) as { games: Record<string, unknown> };
        expect(written.games.g).toEqual({ read: false, live: false, filesAgain: false });
        await served(control, async call => {
            expect((await listing(await call('GET', ''))).games[0]).toMatchObject({
                status: 'blocked',
            });
        });
        expect(lines.filter(l => l.startsWith('[permissions]'))).toEqual([
            '[permissions] g: read off',
            '[permissions] g: live off',
        ]);
    });

    it('SETTINGS-299: Remove and a Never forgotten log one line each, a Remove rolled back none, and an old folder route names the game', async () => {
        const { control } = rig();
        allowG();
        await served(control, async call => {
            await call('POST', '/remove', { gameId: 'g' });
        });
        expect(lines.filter(l => l.startsWith('[permissions]'))).toEqual([
            '[permissions] g: permissions removed',
        ]);
        lines.length = 0;
        fs.writeFileSync(
            path.join(configDir(), 'reading-consents.json'),
            JSON.stringify({
                entries: [
                    {
                        pluginId: 'demo',
                        gameId: 'g',
                        builds: ['b1'],
                        listed: ['b1'],
                        answer: 'never',
                    },
                ],
            }),
        );
        expect(control.permissions.setRead('g', true)).toBeNull();
        expect(lines.filter(l => l.startsWith('[permissions]'))).toEqual([
            '[permissions] g: read on',
        ]);
        lines.length = 0;
        const folder = control.permissions.setFolderNamed('~/Games/g', true, true);
        expect(folder).toBeNull();
        expect(lines.filter(l => l.startsWith('[permissions]'))).toEqual([
            '[permissions] g: folder off',
        ]);
    });

    it('SETTINGS-257: what anyone sees gains no field: the status is only on the paired route', () => {
        const { control } = rig();
        const view = control.listing();
        expect(Object.keys(view).sort()).toEqual(
            [
                'blocks',
                'foldersError',
                'hidden',
                'installError',
                'job',
                'known',
                'plugins',
                'reading',
                'refused',
                'switchesProblem',
                /* PLUGINS-95, the one exception to SETTINGS-257: a single word (coming, failed or null) for the
                 * front page's line, never an id: an unpaired device has no use for which plugins were chosen */
                'chosen',
            ].sort(),
        );
        const game = view.plugins[0]?.games[0];
        expect(game).toBeDefined();
        expect(Object.keys(game ?? {})).not.toContain('status');
        expect(Object.keys(game ?? {})).not.toContain('switches');
    });

    it('SETTINGS-277: a game that Asks first has nothing built by itself, and the player still can build', () => {
        const { control } = rig();
        expect(control.startJob('g', '~/Games/g', 'launch')).toMatch(/nothing is built by itself/);
        expect(control.currentJob()).toBeNull();
        /* the player's own press goes on to its files question, which is agreed here */
        expect(control.startJob('g', '~/Games/g', 'player')).toBeNull();
    });

    it('SETTINGS-288: with no desk nothing is built by itself, unless a test control says it may', () => {
        const production = rig('none').control;
        expect(production.startJob('g', '~/Games/g', 'launch')).toMatch(
            /nothing is built by itself/,
        );
        expect(production.currentJob()).toBeNull();
        /* the player's own press still works */
        expect(production.startJob('g', '~/Games/g', 'player')).toBeNull();
        expect(rig('none-for-tests').control.startJob('g', '~/Games/g', 'launch')).toBeNull();
    });

    it('SETTINGS-277: once it is allowed it builds by itself again, and blocked again it does not', async () => {
        const { control } = rig();
        allowG();
        expect(control.startJob('g', '~/Games/g', 'launch')).toBeNull();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(control.permissions.setRead('g', false)).toBeNull();
        expect(control.startJob('g', '~/Games/g', 'launch')).not.toBeNull();
    });
});
