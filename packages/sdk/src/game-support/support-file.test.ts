import { describe, expect, it } from 'vitest';
import { GameSupportSchema } from './game-support.js';
import {
    checkSupportFileExtras,
    fileFromSupport,
    parseSupportFile,
    supportFromFile,
    supportScore,
    type SupportFile,
} from './support-file.js';
import { parseSupportYaml } from './yaml.js';
import { SAMPLE_YAML } from './testing/sample-game.js';

const sample = (): SupportFile =>
    fileFromSupport(GameSupportSchema.parse(parseSupportYaml(SAMPLE_YAML)));
const text = (file: unknown): string => JSON.stringify(file);

describe('the support record file', () => {
    it('SUPPORT-03: marks every feature yes, not_yet or not_in_this_game, and nothing else', () => {
        const ok = sample();
        expect(parseSupportFile(text(ok)).map.controls.panZoom).toBe('yes');
        for (const bad of [true, false, 'maybe', 'no', 'not in this game', null]) {
            const file = {
                ...ok,
                map: { ...ok.map, controls: { ...ok.map.controls, panZoom: bad } },
            };
            expect(() => parseSupportFile(text(file)), String(bad)).toThrow(
                /map\.controls\.panZoom/,
            );
        }
        const none = { ...ok, map: { ...ok.map, status: 'puzzle_panel' } };
        expect(parseSupportFile(text(none)).map.status).toBe('puzzle_panel');
    });

    it('SUPPORT-03: a score leaves not_in_this_game out of both sides', () => {
        const file = sample();
        expect(supportScore(file)).toEqual({ yes: 12, counted: 23, notInGame: 0 });
        const puzzle = {
            ...file,
            map: {
                ...file.map,
                controls: {
                    panZoom: 'not_in_this_game',
                    rotate2d: 'not_in_this_game',
                    tilt3d: 'not_in_this_game',
                },
            },
            fogOfWar: 'not_in_this_game',
            notInGameReasons: {
                'map.controls.panZoom': 'a single screen',
                'map.controls.rotate2d': 'a single screen',
                'map.controls.tilt3d': 'a single screen',
                fogOfWar: 'a single screen',
            },
        };
        const parsed = parseSupportFile(text(puzzle));
        /* two of the three controls were yes; the three leave the count, and so do their yes */
        expect(supportScore(parsed)).toEqual({ yes: 10, counted: 20, notInGame: 4 });
    });

    it('SUPPORT-01: reads back as the legacy shape the code check compares (yes is true, the rest false)', () => {
        const legacy = GameSupportSchema.parse(parseSupportYaml(SAMPLE_YAML));
        const file = parseSupportFile(text(fileFromSupport(legacy)));
        expect(supportFromFile(file)).toEqual(legacy);
        const odd = {
            ...file,
            panels: {
                ...file.panels,
                timelines: 'not_in_this_game',
                ai: { ...file.panels.ai, chips: 'not_yet' },
            },
            notInGameReasons: { 'panels.timelines': 'no timed events' },
        };
        const back = supportFromFile(parseSupportFile(text(odd)));
        expect(back.panels.timelines).toBe(false);
        expect(back.panels.ai.chips).toBe(false);
        expect(back.panels.ai.stateFacts).toBe(true);
        expect(back.panels.vitals).toEqual(['hp', 'gold']);
        expect(back.title).toBe('Sample Game');
    });

    it('SUPPORT-01: names the field of a record that is wrong, not just that it is', () => {
        const file = sample();
        expect(() => parseSupportFile(text({ ...file, builds: [] }))).toThrow(
            /invalid support\.json: builds/,
        );
        expect(() => parseSupportFile('{ not json')).toThrow(/support\.json is not JSON/);
    });
});

describe('map type and fog of war', () => {
    it('SUPPORT-04: takes the three map types and fog of war, each in the three words', () => {
        const file = {
            ...sample(),
            mapType: { outline: 'yes', flatColour: 'not_yet', tilt3d: 'not_in_this_game' },
            fogOfWar: 'not_yet',
            notInGameReasons: { 'mapType.tilt3d': 'a flat board' },
        };
        const parsed = parseSupportFile(text(file));
        expect(parsed.mapType?.flatColour).toBe('not_yet');
        expect(parsed.fogOfWar).toBe('not_yet');
        expect(() => parseSupportFile(text({ ...file, fogOfWar: true }))).toThrow(/fogOfWar/);
        expect(() =>
            parseSupportFile(text({ ...file, mapType: { outline: 'yes', flatColour: 'yes' } })),
        ).toThrow(/mapType\.tilt3d/);
    });

    it('SUPPORT-04: a map that tilts in 3D needs a 3D mesh, and not before', () => {
        const base = sample();
        const tilting = {
            ...base,
            mapType: { outline: 'not_yet', flatColour: 'not_yet', tilt3d: 'yes' },
        };
        const flat = parseSupportFile(text(tilting));
        expect(checkSupportFileExtras(flat)).toEqual([
            'mapType.tilt3d is "yes" but map.geometry is "vector_surfaces", not "3d_mesh"',
        ]);
        const mesh = parseSupportFile(
            text({ ...tilting, map: { ...base.map, geometry: '3d_mesh' } }),
        );
        expect(checkSupportFileExtras(mesh)).toEqual([]);
        expect(checkSupportFileExtras(base)).toEqual([]);
    });
});

describe('what was tested', () => {
    const row = {
        version: '1.2.0',
        system: 'linux',
        runsIn: 'RetroArch, mupen64plus-next',
        how: 'live_played',
        testedBy: 'human',
    };
    const withTested = (...tested: unknown[]) => text({ ...sample(), tested });

    it('SUPPORT-05: holds a row per version, system and program, by a human or an AI', () => {
        const parsed = parseSupportFile(
            withTested(
                row,
                { ...row, system: 'windows' },
                { ...row, runsIn: 'RPCS3', testedBy: 'AI', how: 'tas_verified' },
            ),
        );
        expect(parsed.tested?.map(t => `${t.system}/${t.runsIn}/${t.testedBy}`)).toEqual([
            'linux/RetroArch, mupen64plus-next/human',
            'windows/RetroArch, mupen64plus-next/human',
            'linux/RPCS3/AI',
        ]);
    });

    it('SUPPORT-05: refuses a second row for the same version, system and program', () => {
        expect(() =>
            parseSupportFile(withTested(row, { ...row, how: 'attract_only', testedBy: 'AI' })),
        ).toThrow(/tested\.1: .*1\.2\.0.*linux.*already/);
    });

    it('SUPPORT-05: refuses a system but linux and windows, a label that is not a verification, and a made-up tester', () => {
        for (const bad of [
            { ...row, system: 'macos' },
            { ...row, how: 'trust_me' },
            { ...row, testedBy: 'robot' },
            { ...row, testedBy: 'ai' },
        ]) {
            expect(() => parseSupportFile(withTested(bad))).toThrow(/tested\.0/);
        }
    });

    it('SUPPORT-05: marks human only where a person played it: live_played alone', () => {
        for (const how of [
            'live_route',
            'tas_verified',
            'shared_save',
            'attract_only',
            'unit_only',
        ]) {
            expect(() => parseSupportFile(withTested({ ...row, how })), how).toThrow(
                /tested\.0.*human/,
            );
        }
        expect(
            parseSupportFile(withTested({ ...row, how: 'live_route', testedBy: 'AI' })).tested,
        ).toHaveLength(1);
    });
});

describe('the name and links', () => {
    const withLinks = (...links: unknown[]) =>
        text({ ...sample(), displayName: 'Sample Port', links });
    const page = { label: 'Sample Port', url: 'https://example.org/sample-port' };

    it('SUPPORT-06: carries the name to show and an official page, as given', () => {
        const parsed = parseSupportFile(
            withLinks(page, { label: 'Emulator', url: 'https://example.org/emu/index.html?x=1' }),
        );
        expect(parsed.displayName).toBe('Sample Port');
        expect(parsed.links.map(l => l.url)).toEqual([
            page.url,
            'https://example.org/emu/index.html?x=1',
        ]);
        expect(parseSupportFile(text(sample())).links).toEqual([]);
    });

    it.each([
        'http://example.org/sample-port',
        'ftp://example.org/sample-port',
        'javascript:alert(1)',
        'https://user:secret@example.org/sample-port',
        'not a url',
        '//example.org/sample-port',
        'https:///nohost',
        'https://localhost/page',
        'https://intranet/page',
        'https://192.168.1.250/page',
        'https://[::1]/page',
        'https://exa mple.org/page',
    ])('SUPPORT-06: refuses the link %s', url => {
        expect(() => parseSupportFile(withLinks({ ...page, url }))).toThrow(/links\.0\.url/);
    });

    it.each([
        'https://example.org/files/game.zip',
        'https://example.org/files/GAME.Z64',
        'https://example.org/files/game.rom',
        'https://example.org/files/disc.iso',
        'https://example.org/files/pack.7z',
        'https://example.org/files/game.nes',
        'https://example.org/files/game.sfc',
        'https://example.org/files/game.bin',
        'https://example.org/files/game.zip?token=1',
        'https://example.org/files/game.zip#top',
    ])('SUPPORT-06: refuses a link to a game or an archive: %s', url => {
        expect(() => parseSupportFile(withLinks({ ...page, url }))).toThrow(
            /links\.0\.url.*game or archive/,
        );
    });

    it('SUPPORT-06: lets a page through whose name only looks like one, a download page among them', () => {
        for (const url of [
            'https://example.org/zip',
            'https://example.org/downloads/',
            'https://example.org/downloads/index.html',
            'https://example.org/binary',
        ]) {
            expect(parseSupportFile(withLinks({ ...page, url })).links).toHaveLength(1);
        }
    });
});

describe('pictures', () => {
    const picture = { file: 'map.png', tab: 'Map', caption: 'The map', alt: 'The map tab' };

    it('SUPPORT-07: has a pictures field that a record starts with empty', () => {
        expect(sample().pictures).toEqual([]);
        expect(parseSupportFile(text(sample())).pictures).toEqual([]);
    });

    it('SUPPORT-07: names a picture by file, tab, caption and text alternative, all required', () => {
        const parsed = parseSupportFile(text({ ...sample(), pictures: [picture] }));
        expect(parsed.pictures).toEqual([picture]);
        for (const key of ['file', 'tab', 'caption', 'alt']) {
            const { [key]: _gone, ...rest } = picture as Record<string, string>;
            expect(() => parseSupportFile(text({ ...sample(), pictures: [rest] })), key).toThrow(
                new RegExp(`pictures\\.0\\.${key}`),
            );
        }
    });
});
