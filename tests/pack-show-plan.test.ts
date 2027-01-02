import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SPOILER_LEVELS } from '@mabelguide/sdk';
import { afterEach, describe, expect, it } from 'vitest';
import { openDaemonEnv } from '../tools/demo-open-daemon.mjs';
import { stageMaps } from '../tools/pack-show-maps.mjs';
import {
    absoluteOptions,
    buildRecordFor,
    dataFolderProblem,
    folderProblems,
    notEmptyProblem,
    parseArgs,
    parseStatesFile,
    playerFolders,
    SHOW_LEVELS,
    sheetHtml,
    sheetPlan,
    slugOf,
} from '../tools/pack-show-plan.mjs';

const madeFolders: string[] = [];
afterEach(() => {
    for (const dir of madeFolders.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/* a made-up maps folder in a temporary place, and where to stage its copy */
function fakeFolders() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-maps-test-'));
    madeFolders.push(root);
    const maps = path.join(root, 'maps');
    fs.mkdirSync(path.join(maps, 'maps'), { recursive: true });
    fs.writeFileSync(path.join(maps, 'maps', 'a.svg'), '<svg/>');
    fs.writeFileSync(path.join(maps, 'manifest.json'), '{}');
    return { root, maps, staged: path.join(root, 'staged') };
}

/* every file of a folder by its path below it, with its text */
function snapshotOf(dir: string): Record<string, string> {
    const found: Record<string, string> = {};
    for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const file = path.join(entry.parentPath, entry.name);
        found[path.relative(dir, file)] = fs.readFileSync(file, 'utf8');
    }
    return found;
}

const WHOLE = [
    '--plugin',
    'dist/resident-evil-3',
    '--states',
    'states.json',
    '--maps',
    'maps',
    '--tabs',
    'map,inventory',
    '--spoilers',
    'left',
    '--out',
    'sheets',
];

const withFlag = (argv: string[], flag: string, value: string) => {
    const at = argv.indexOf(flag);
    return [...argv.slice(0, at), flag, value, ...argv.slice(at + 2)];
};

const without = (argv: string[], flag: string) => {
    const at = argv.indexOf(flag);
    return [...argv.slice(0, at), ...argv.slice(at + 2)];
};

const problemsOf = (result: { kind: string; problems?: string[] }) => {
    expect(result.kind).toBe('bad');
    return result.problems ?? [];
};

describe('pack-show: asking', () => {
    it('PACKSHOW-01: takes the plugin, states, maps, tabs, level and out folder', () => {
        expect(parseArgs(WHOLE)).toEqual({
            kind: 'ok',
            options: {
                plugin: 'dist/resident-evil-3',
                states: 'states.json',
                maps: 'maps',
                tabs: ['map', 'inventory'],
                level: 'left',
                out: 'sheets',
                data: undefined,
                engine: 'webkit',
            },
        });
    });

    it('PACKSHOW-01: names everything missing at once, a flag given twice and one unknown', () => {
        const problems = problemsOf(parseArgs(['--out', 'a', '--out', 'b', '--what', 'x']));
        expect(problems).toContain('--plugin is missing');
        expect(problems).toContain('--states is missing');
        expect(problems).toContain('--maps is missing');
        expect(problems).toContain('--tabs is missing');
        expect(problems).toContain('--spoilers is missing');
        expect(problems).toContain('--out is given twice');
        expect(problems).toContain('--what is not a flag');
        expect(problems).not.toContain('--out is missing');
    });

    it('PACKSHOW-01: a flag with no value is named', () => {
        expect(problemsOf(parseArgs([...without(WHOLE, '--out').slice(0, 10), '--out']))).toEqual([
            '--out has no value',
        ]);
    });

    it('PACKSHOW-01: a flag whose value is the next flag has no value', () => {
        expect(problemsOf(parseArgs(withFlag(WHOLE, '--maps', '--out')))).toContain(
            '--maps has no value',
        );
    });

    it('PACKSHOW-02: tabs keep the order asked; chat and other words are refused, duplicates named', () => {
        const ask = (tabs: string) => parseArgs(withFlag(WHOLE, '--tabs', tabs));
        expect(ask('reference,map,missions,inventory')).toMatchObject({
            options: { tabs: ['reference', 'map', 'missions', 'inventory'] },
        });
        expect(problemsOf(ask('map,chat'))).toEqual([
            "chat isn't offered: no AI is set up in a daemon of its own",
        ]);
        expect(problemsOf(ask('map,Map,cog,'))).toEqual([
            'map is given twice in --tabs',
            '"cog" is not a tab (map, inventory, missions, reference)',
            '"" is not a tab (map, inventory, missions, reference)',
        ]);
    });

    it('PACKSHOW-03: the spoiler level is one of the three, and the list is the sdk’s', () => {
        expect([...SHOW_LEVELS]).toEqual([...SPOILER_LEVELS]);
        for (const level of SPOILER_LEVELS)
            expect(parseArgs(withFlag(WHOLE, '--spoilers', level))).toMatchObject({
                options: { level },
            });
        expect(problemsOf(parseArgs(withFlag(WHOLE, '--spoilers', 'most')))).toEqual([
            '"most" is not a spoiler level (found, left, all)',
        ]);
    });

    it('PACKSHOW-01: the engine is WebKit unless chromium is asked for, and any other is named', () => {
        expect(parseArgs([...WHOLE, '--engine', 'chromium'])).toMatchObject({
            options: { engine: 'chromium' },
        });
        expect(parseArgs([...WHOLE, '--engine', 'webkit'])).toMatchObject({
            options: { engine: 'webkit' },
        });
        expect(problemsOf(parseArgs([...WHOLE, '--engine', 'gecko']))).toEqual([
            '"gecko" is not an engine (webkit, chromium)',
        ]);
    });

    it('PACKSHOW-08: --data is carried into the options', () => {
        expect(parseArgs([...WHOLE, '--data', 'mine'])).toMatchObject({
            options: { data: 'mine' },
        });
    });
});

const state = { phase: 'in_stage', provenance: { source: 'ram', asOf: 0 }, flags: {} };
const fileOf = (states: unknown[]) => JSON.stringify({ gameId: 'resident-evil-3', states });

describe('pack-show: the states file', () => {
    it('PACKSHOW-04: gives each state as a frame the wrapper streams, with a file-name form of its label', () => {
        const result = parseStatesFile(
            fileOf([
                { label: 'New game', state },
                { label: 'After the clock tower', state: { ...state, locationId: 'tower' } },
            ]),
        );
        expect(result).toMatchObject({ kind: 'ok', gameId: 'resident-evil-3' });
        if (result.kind !== 'ok') throw new Error('not ok');
        expect(result.states.map(entry => [entry.label, entry.slug])).toEqual([
            ['New game', 'new-game'],
            ['After the clock tower', 'after-the-clock-tower'],
        ]);
        expect(result.states[1]?.frame).toMatchObject({
            type: 'bridge:state',
            gameId: 'resident-evil-3',
            stateSchemaVersion: 1,
            state: { locationId: 'tower' },
        });
    });

    it('PACKSHOW-04: says it is not JSON', () => {
        expect(problemsOf(parseStatesFile('{ nope'))).toEqual(['the states file is not JSON']);
    });

    it('PACKSHOW-04: lists every fault by place, at once', () => {
        const problems = problemsOf(
            parseStatesFile(
                JSON.stringify({
                    states: [
                        { label: 'fine', state },
                        { state },
                        { label: '  ', state },
                        { label: 'no state' },
                        { label: 'a list', state: [] },
                    ],
                }),
            ),
        );
        expect(problems).toEqual([
            'gameId is missing or not text',
            'states[1].label is missing or empty',
            'states[2].label is missing or empty',
            'states[3].state is not an object',
            'states[4].state is not an object',
        ]);
    });

    it('PACKSHOW-04: no states at all is named, and so is a file that is not an object', () => {
        expect(problemsOf(parseStatesFile(fileOf([])))).toEqual(['states has none']);
        expect(problemsOf(parseStatesFile('[]'))).toEqual([
            'the states file is not an object with gameId and states',
        ]);
    });

    it('PACKSHOW-05: a state with no phase or no provenance is refused by place, and nothing is filled in', () => {
        const problems = problemsOf(
            parseStatesFile(
                fileOf([
                    { label: 'a', state: { provenance: state.provenance } },
                    { label: 'b', state: { phase: 'in_stage' } },
                    { label: 'c', state },
                ]),
            ),
        );
        expect(problems).toEqual([
            'states[0].state.phase is missing',
            'states[1].state.provenance is missing',
        ]);
    });

    it('PACKSHOW-06: two labels with one file-name form are refused, naming both', () => {
        const problems = problemsOf(
            parseStatesFile(
                fileOf([
                    { label: 'Tower 1', state },
                    { label: 'tower-1', state },
                    { label: 'TOWER   1!', state },
                    { label: 'Tower 2', state },
                ]),
            ),
        );
        expect(problems).toEqual([
            'states[1].label "tower-1" makes the name tower-1, as "Tower 1" does',
            'states[2].label "TOWER   1!" makes the name tower-1, as "Tower 1" does',
        ]);
    });

    it('PACKSHOW-06: a label with no letters or digits has no file-name form', () => {
        expect(problemsOf(parseStatesFile(fileOf([{ label: '!!!', state }])))).toEqual([
            'states[0].label "!!!" has no letters or digits',
        ]);
    });

    it('PACKSHOW-06: the file-name form is lower case, letters and digits, single dashes', () => {
        expect(slugOf('  Ada’s -- Café 2!  ')).toBe('ada-s-caf-2');
    });
});

describe('pack-show: a game id is a plain name', () => {
    const idProblems = (gameId: string) =>
        problemsOf(parseStatesFile(JSON.stringify({ gameId, states: [{ label: 'a', state }] })));

    it.each(['../x', 'a/b', 'a\\b', '..', '.hidden', '/abs', 'a b'])(
        'PACKSHOW-04: refuses the game id %s, which names no plain folder',
        gameId => {
            expect(idProblems(gameId)).toEqual([`gameId "${gameId}" is not a plain name`]);
        },
    );

    it('PACKSHOW-04: takes ids with dots, dashes and underscores inside', () => {
        expect(
            parseStatesFile(JSON.stringify({ gameId: 'a.b-c_3', states: [{ label: 'a', state }] })),
        ).toMatchObject({ kind: 'ok', gameId: 'a.b-c_3' });
    });
});

describe('pack-show: never the player’s', () => {
    const home = '/home/user';
    const folders = playerFolders(home, {});

    it('PACKSHOW-07: the player’s folders are the data, config and cache under home', () => {
        expect(folders).toEqual([
            '/home/user/.local/share/mabel',
            '/home/user/.config/mabel',
            '/home/user/.cache/mabel',
        ]);
    });

    it('PACKSHOW-07: a folder the environment moves them to is the player’s too', () => {
        expect(
            playerFolders(home, {
                MABEL_INSTALLED_DIR: '/srv/installed',
                MABEL_LOCAL_ASSETS_DIR: '/srv/assets',
                MABEL_PLUGINS_DIR: '/srv/plugins',
                PATH: '/bin',
            }),
        ).toEqual([...folders, '/srv/installed', '/srv/assets', '/srv/plugins']);
    });

    it('PACKSHOW-07: refuses a folder that is one of theirs, inside one, or holding one', () => {
        expect(dataFolderProblem('/home/user/.local/share/mabel', folders)).toBe(
            '/home/user/.local/share/mabel is the player’s own folder',
        );
        expect(dataFolderProblem('/home/user/.config/mabel/deep/er', folders)).toBe(
            '/home/user/.config/mabel/deep/er is inside the player’s folder /home/user/.config/mabel',
        );
        expect(dataFolderProblem('/home/user/.local/share', folders)).toBe(
            '/home/user/.local/share holds the player’s folder /home/user/.local/share/mabel',
        );
        expect(dataFolderProblem('/home/user', folders)).toBe(
            '/home/user holds the player’s folder /home/user/.local/share/mabel',
        );
    });

    it('PACKSHOW-07: a dotted or relative path is read as the folder it names, and a sibling is fine', () => {
        expect(dataFolderProblem('/home/user/x/../.cache/mabel', folders)).toBe(
            '/home/user/.cache/mabel is the player’s own folder',
        );
        expect(dataFolderProblem('/home/user/.local/share/mabel-show', folders)).toBeUndefined();
        expect(dataFolderProblem('/tmp/pack-show-1', folders)).toBeUndefined();
    });

    it('PACKSHOW-07: a relative folder is refused against the same absolute folders', () => {
        const here = path.resolve('.');
        expect(dataFolderProblem('.', [here])).toBe(`${here} is the player’s own folder`);
    });

    it('PACKSHOW-08: a folder that holds anything is refused, a new or empty one is not', () => {
        expect(notEmptyProblem('/tmp/x', undefined)).toBeUndefined();
        expect(notEmptyProblem('/tmp/x', [])).toBeUndefined();
        expect(notEmptyProblem('/tmp/x', ['a.txt', 'b'])).toBe(
            '/tmp/x is not empty (2 things in it): the command writes only into a new or empty folder',
        );
    });

    it('PACKSHOW-07: the folder MABEL_APP_DIR names is the player’s too', () => {
        expect(playerFolders(home, { MABEL_APP_DIR: '/opt/mabel' })).toEqual([
            ...folders,
            '/opt/mabel',
        ]);
    });

    it('PACKSHOW-07: on Windows the folders are Windows paths under the user’s folder', () => {
        const windows = playerFolders('C:\\Users\\Me', {}, 'win32');
        expect(windows).toEqual([
            'C:\\Users\\Me\\.local\\share\\mabel',
            'C:\\Users\\Me\\.config\\mabel',
            'C:\\Users\\Me\\.cache\\mabel',
        ]);
        expect(
            dataFolderProblem('c:\\users\\me\\.CONFIG\\Mabel\\x', windows, { platform: 'win32' }),
        ).toBe(
            'c:\\users\\me\\.CONFIG\\Mabel\\x is inside the player’s folder C:\\Users\\Me\\.config\\mabel',
        );
    });

    /* a fake disk: these paths exist, and a link reads as its target */
    const disk = (links: Record<string, string>) => (place: string) => {
        if (place in links) return links[place];
        return ['/', '/tmp'].includes(place) ? place : undefined;
    };

    it('PACKSHOW-07: a symbolic link into the player’s folder is refused as the folder it is', () => {
        const realpath = disk({ '/tmp/mine': '/home/user/.local/share/mabel' });
        expect(dataFolderProblem('/tmp/mine', folders, { realpath })).toBe(
            '/tmp/mine (really /home/user/.local/share/mabel) is the player’s own folder',
        );
    });

    it('PACKSHOW-07: a link above a folder that is not made yet is followed too', () => {
        const realpath = disk({ '/tmp/mine': '/home/user/.config/mabel' });
        expect(dataFolderProblem('/tmp/mine/new/deeper', folders, { realpath })).toBe(
            '/tmp/mine/new/deeper (really /home/user/.config/mabel/new/deeper) is inside the player’s folder /home/user/.config/mabel',
        );
    });

    it('PACKSHOW-07: a link that is the player’s own folder is followed from their side too', () => {
        const realpath = disk({ '/home/user/.cache/mabel': '/srv/cache' });
        expect(dataFolderProblem('/srv/cache/x', folders, { realpath })).toBe(
            '/srv/cache/x is inside the player’s folder /home/user/.cache/mabel (really /srv/cache)',
        );
    });

    it('PACKSHOW-07: capitals tell folders apart on Linux only', () => {
        const shouted = '/Home/User/.Local/Share/Mabel';
        expect(dataFolderProblem(shouted, folders, { platform: 'linux' })).toBeUndefined();
        for (const platform of ['darwin', 'win32'])
            expect(dataFolderProblem(shouted, folders, { platform }), platform).toMatch(
                /is the player’s own folder$/,
            );
    });

    it('PACKSHOW-07: relative options are made absolute from the working folder, --data and --out included', () => {
        const options = {
            plugin: 'dist/x',
            states: 's.json',
            maps: 'maps',
            tabs: ['map'],
            level: 'all',
            out: 'sheets',
            data: '.',
            engine: 'webkit' as const,
        };
        expect(absoluteOptions(options, '/work')).toMatchObject({
            plugin: '/work/dist/x',
            states: '/work/s.json',
            maps: '/work/maps',
            out: '/work/sheets',
            data: '/work',
        });
        expect(absoluteOptions({ ...options, data: undefined }, '/work').data).toBeUndefined();
    });

    const asked = (out: string, data?: string) => ({ out, data });
    const around = {
        home,
        env: {},
        realpath: disk({}),
        platform: 'linux',
        entriesOf: () => undefined,
    };

    it('PACKSHOW-07: --out in, over or holding the player’s folders is refused, and a fresh one is not', () => {
        expect(
            folderProblems({ ...around, options: asked('/home/user/.config/mabel/sheets') }),
        ).toEqual([
            '--out: /home/user/.config/mabel/sheets is inside the player’s folder /home/user/.config/mabel',
        ]);
        expect(folderProblems({ ...around, options: asked('/home/user') })).toEqual([
            '--out: /home/user holds the player’s folder /home/user/.local/share/mabel',
        ]);
        expect(folderProblems({ ...around, options: asked('/tmp/sheets') })).toEqual([]);
    });

    it('PACKSHOW-07, 08: --data is refused by place and when it holds anything', () => {
        expect(
            folderProblems({
                ...around,
                options: asked('/tmp/sheets', '/home/user/.cache/mabel'),
                entriesOf: () => ['a'],
            }),
        ).toEqual([
            '--data: /home/user/.cache/mabel is the player’s own folder',
            '--data: /home/user/.cache/mabel is not empty (1 thing in it): the command writes only into a new or empty folder',
        ]);
    });
});

describe('pack-show: the daemon’s environment', () => {
    const player = {
        PATH: '/usr/bin',
        HOME: '/home/user',
        XDG_RUNTIME_DIR: '/run/user/1000',
        XDG_DATA_HOME: '/home/user/d',
        MABEL_INSTALLED_DIR: '/home/user/installed',
        MABEL_APP_DIR: '/opt/mabel',
        MABEL_ALLOWED_HOSTS: 'evil.example',
        MABEL_NETWORK_ACCESS: '1',
        MABEL_REQUIRE_TOKEN: 'off-for-the-player',
        MABEL_DISC: '/home/user/disc.iso',
        MABEL_NETCMD_PORT: '55355',
        MABEL_LOCAL_ASSETS_DIR: '/home/user/assets',
    };
    const asking = {
        callers: player,
        home: '/tmp/ps-home',
        port: 4999,
        socket: '/tmp/ps-home/mabel.sock',
        plugins: '/tmp/ps-home/plugins',
        webDir: '/repo/packages/web/dist',
    };
    const made = openDaemonEnv({ ...asking, localAssetsDir: undefined });

    it('PACKSHOW-15: none of the player’s MABEL_ or XDG_ values reach the daemon, and every folder is under its home', () => {
        const values = Object.values(made);
        const theirs = Object.entries(player).filter(([key]) => key !== 'PATH');
        for (const [key, value] of theirs) expect(values, key).not.toContain(value);
        for (const key of [
            'HOME',
            'XDG_CONFIG_HOME',
            'XDG_DATA_HOME',
            'XDG_CACHE_HOME',
            'MABEL_INSTALLED_DIR',
            'MABEL_LOCAL_ASSETS_DIR',
            'MABEL_PLUGINS_DIR',
            'MABEL_SOCK',
        ])
            expect(made[key], key).toMatch(/^\/tmp\/ps-home(\/|$)/);
        expect(made.MABEL_APP_DIR).toBeUndefined();
        expect(made.XDG_RUNTIME_DIR).toBeUndefined();
        expect(made.MABEL_ALLOWED_HOSTS).toBeUndefined();
        expect(made.MABEL_PORT).toBe('4999');
        expect(made.PATH).toBe('/usr/bin');
    });

    it('PACKSHOW-15: a folder of maps the caller names is used, inside the home', () => {
        const own = openDaemonEnv({ ...asking, localAssetsDir: '/tmp/ps-home/local-assets' });
        expect(own.MABEL_LOCAL_ASSETS_DIR).toBe('/tmp/ps-home/local-assets');
    });
});

const screens = (tabs: string[], labels: string[]) =>
    sheetPlan({ gameId: 'resident-evil-3', level: 'left', tabs, labels });

describe('pack-show: the sheets', () => {
    it('PACKSHOW-09: one sheet per screen size, named by game, screen and level', () => {
        const sheets = screens(['map', 'inventory'], ['New game', 'Later']);
        expect(sheets.map(sheet => [sheet.screen, sheet.file])).toEqual([
            ['phone', 'resident-evil-3-phone-left.png'],
            ['ipad', 'resident-evil-3-ipad-left.png'],
        ]);
        expect(sheets.map(sheet => [sheet.screenSize.width, sheet.screenSize.height])).toEqual([
            [390, 844],
            [820, 1180],
        ]);
    });

    it('PACKSHOW-09: rows are the states in order, columns the tabs in the order asked', () => {
        const [phone] = screens(['reference', 'map'], ['B', 'A', 'C']);
        expect(phone?.rows.map(row => row.label)).toEqual(['B', 'A', 'C']);
        expect(phone?.columns.map(column => column.tab)).toEqual(['reference', 'map']);
        expect(phone?.cells.map(cell => [cell.row, cell.column])).toEqual([
            [0, 0],
            [0, 1],
            [1, 0],
            [1, 1],
            [2, 0],
            [2, 1],
        ]);
    });

    it('PACKSHOW-10: no picture is wider than 480, the phone’s stay whole and the iPad’s keep their shape', () => {
        const [phone, ipad] = screens(['map'], ['A']);
        expect(phone?.picture).toEqual({ width: 390, height: 844 });
        expect(ipad?.picture.width).toBeLessThanOrEqual(480);
        expect(ipad?.picture.width).toBe(480);
        expect(ipad?.picture.height).toBe(Math.round((1180 * 480) / 820));
    });

    it('PACKSHOW-10: the sheet is what the parts add up to, and nothing lies on another', () => {
        for (const sheet of screens(['map', 'inventory', 'missions'], ['A', 'B'])) {
            const boxes = sheet.cells.map(cell => ({
                left: cell.x,
                top: cell.y,
                right: cell.x + sheet.picture.width,
                bottom: cell.y + sheet.picture.height,
            }));
            for (const [at, one] of boxes.entries()) {
                expect(one.left).toBeGreaterThanOrEqual(0);
                expect(one.top).toBeGreaterThanOrEqual(0);
                expect(one.right).toBeLessThanOrEqual(sheet.width);
                expect(one.bottom).toBeLessThanOrEqual(sheet.height);
                for (const other of boxes.slice(at + 1)) {
                    const apart =
                        one.right <= other.left ||
                        other.right <= one.left ||
                        one.bottom <= other.top ||
                        other.bottom <= one.top;
                    expect(apart).toBe(true);
                }
            }
            /* the sheet ends where its last picture ends, and its margin */
            const last = sheet.cells.at(-1);
            expect(sheet.height).toBe((last?.y ?? 0) + sheet.picture.height + sheet.margin);
            expect(sheet.width).toBe(Math.max(...boxes.map(box => box.right)) + sheet.margin);
            /* a row's label and each tab's name sit above their pictures, not over them */
            for (const row of sheet.rows)
                expect(row.y + sheet.labelHeight).toBeLessThanOrEqual(
                    sheet.cells.find(cell => sheet.rows[cell.row] === row)!.y - sheet.tabHeight,
                );
        }
    });

    it('PACKSHOW-10: one row and one column still make a sheet', () => {
        const [phone] = screens(['map'], ['A']);
        expect(phone?.cells).toHaveLength(1);
        expect(phone?.width).toBe(390 + 2 * (phone?.margin ?? 0));
    });

    const pictureOf = (text: string) => ({ kind: 'note' as const, text });

    it('PACKSHOW-11: labels, tab names and the game id are written as text, never as markup', () => {
        const [phone] = sheetPlan({
            gameId: 'a<b>&c',
            level: 'all',
            tabs: ['map'],
            labels: ['<img src=x onerror=alert(1)> & "q" \'s\''],
        });
        if (phone === undefined) throw new Error('no sheet');
        const html = sheetHtml(phone, [pictureOf('no map tab in this pack <b>')]);
        expect(html).not.toContain('<img src=x');
        expect(html).not.toContain('<b>');
        expect(html).toContain(
            '&lt;img src=x onerror=alert(1)&gt; &amp; &quot;q&quot; &#39;s&#39;',
        );
        expect(html).toContain('a&lt;b&gt;&amp;c');
        expect(html).toContain('no map tab in this pack &lt;b&gt;');
    });

    it('PACKSHOW-11: a picture is placed by its cell and sized by the plan', () => {
        const [phone] = screens(['map', 'inventory'], ['A']);
        if (phone === undefined) throw new Error('no sheet');
        const html = sheetHtml(phone, [
            { kind: 'picture', url: 'data:image/png;base64,AAAA' },
            pictureOf('x'),
        ]);
        const second = phone.cells[1];
        expect(html).toContain(`left:${second?.x}px;top:${second?.y}px`);
        expect(html).toContain('<img src="data:image/png;base64,AAAA"');
        expect(html).toContain(`width:${phone.picture.width}px;height:${phone.picture.height}px`);
    });

    it('PACKSHOW-11: a picture cell count that is not the plan’s is refused', () => {
        const [phone] = screens(['map'], ['A', 'B']);
        if (phone === undefined) throw new Error('no sheet');
        expect(() => sheetHtml(phone, [pictureOf('x')])).toThrow(/2 cells.*1 pictures/);
    });
});

const MAPS_MANIFEST = {
    id: 'resident-evil',
    name: 'Resident Evil',
    version: '1.4.2',
    games: [{ id: 'resident-evil-3' }],
    assets: { sha256: 'a'.repeat(64) },
    wasm: [
        { file: 'z.wasm', sha256: 'c'.repeat(64) },
        { file: 'b.wasm', sha256: 'b'.repeat(64) },
    ],
};
const BUILT_AT = '2027-01-02T10:00:00.000Z';
const RECORD_NAME = '.last-build.json';

describe('pack-show: the build record of the maps', () => {
    const stage = (maps: string, staged: string) =>
        stageMaps({
            maps,
            assetsDir: staged,
            gameId: 'resident-evil-3',
            manifest: MAPS_MANIFEST,
            builtAt: BUILT_AT,
        });

    it('PACKSHOW-18: the record names the given plugin and its asset code, in the daemon’s form', () => {
        const modules = [`b.wasm:${'b'.repeat(64)}`, `z.wasm:${'c'.repeat(64)}`];
        const codeHash = createHash('sha256')
            .update(JSON.stringify(['a'.repeat(64), modules]))
            .digest('hex');
        expect(buildRecordFor(MAPS_MANIFEST, BUILT_AT)).toEqual({
            kind: 'record',
            record: {
                schemaVersion: 1,
                builtAt: BUILT_AT,
                builtWith: {
                    pluginId: 'resident-evil',
                    name: 'Resident Evil',
                    version: '1.4.2',
                    sha256: codeHash,
                },
            },
        });
    });

    it('PACKSHOW-18: a plugin with no asset code gets no record', () => {
        const { assets: _assets, ...plain } = MAPS_MANIFEST;
        expect(buildRecordFor(plain, BUILT_AT)).toEqual({ kind: 'none' });
    });

    it('PACKSHOW-18: the staged copy holds the maps and a record naming the plugin', () => {
        const { maps, staged } = fakeFolders();
        stage(maps, staged);
        const copy = path.join(staged, 'resident-evil-3');
        const record = JSON.parse(fs.readFileSync(path.join(copy, RECORD_NAME), 'utf8'));
        expect(record.builtWith.pluginId).toBe('resident-evil');
        expect(fs.readFileSync(path.join(copy, 'maps', 'a.svg'), 'utf8')).toBe('<svg/>');
    });

    it('PACKSHOW-18: a record the copy held is replaced', () => {
        const { maps, staged } = fakeFolders();
        fs.writeFileSync(path.join(maps, RECORD_NAME), '{"old":true}');
        stage(maps, staged);
        const record = JSON.parse(
            fs.readFileSync(path.join(staged, 'resident-evil-3', RECORD_NAME), 'utf8'),
        );
        expect(record.old).toBeUndefined();
        expect(record.schemaVersion).toBe(1);
    });

    it('PACKSHOW-19: the folder given is byte for byte as it was', () => {
        const { maps, staged } = fakeFolders();
        const before = snapshotOf(maps);
        stage(maps, staged);
        expect(snapshotOf(maps)).toEqual(before);
    });

    it('PACKSHOW-19: a record that is a link out of the folder leaves what it pointed at as it was', () => {
        const { root, maps, staged } = fakeFolders();
        const outside = path.join(root, 'outside.json');
        fs.writeFileSync(outside, '{"keep":1}');
        fs.symlinkSync(outside, path.join(maps, RECORD_NAME));
        stage(maps, staged);
        expect(fs.readFileSync(outside, 'utf8')).toBe('{"keep":1}');
        const written = path.join(staged, 'resident-evil-3', RECORD_NAME);
        expect(fs.lstatSync(written).isSymbolicLink()).toBe(false);
    });

    it('PACKSHOW-19: a folder given as a link is copied as files, and left without a record', () => {
        const { root, maps, staged } = fakeFolders();
        const link = path.join(root, 'maps-link');
        fs.symlinkSync(maps, link);
        stage(link, staged);
        expect(fs.lstatSync(path.join(staged, 'resident-evil-3')).isSymbolicLink()).toBe(false);
        expect(fs.existsSync(path.join(maps, RECORD_NAME))).toBe(false);
    });
});
