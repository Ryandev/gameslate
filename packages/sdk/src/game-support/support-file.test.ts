import { describe, expect, it } from 'vitest';
import { GameSupportSchema } from './game-support-schema.js';
import { checkSupportFileExtras, supportFromFile, supportScore } from './support-file.js';
import { parseSupportFile } from './support-file-schema.js';
import { FEATURE_IDS, FEATURE_LIST, IDS_NOT_READ_FROM_PACK } from './support-features.js';
import { LEGACY_FLAGS } from './support-legacy.js';
import { sampleFile as sample } from './testing/sample-file.js';
import { SAMPLE_YAML } from './testing/sample-game.js';
import { parseSupportYaml } from './yaml.js';

const text = (file: unknown): string => JSON.stringify(file);
const withFeature = (id: string, entry: unknown) => {
    const file = sample();
    return text({ ...file, features: { ...file.features, [id]: entry } });
};
const without = (id: string) => {
    const file = sample();
    const { [id]: _gone, ...rest } = file.features;
    return text({ ...file, features: rest });
};

describe('the feature list', () => {
    it('SUPPORT-22: has 66 ids in five groups, the Map in four parts, each with a label, once', () => {
        expect(FEATURE_LIST).toHaveLength(66);
        expect(new Set(FEATURE_IDS).size).toBe(66);
        const count = (group: string) => FEATURE_LIST.filter(f => f.group === group).length;
        expect([
            count('map'),
            count('items'),
            count('missions'),
            count('ref'),
            count('chat'),
        ]).toEqual([32, 9, 8, 14, 3]);
        const subs = FEATURE_LIST.filter(f => f.group === 'map').map(f => f.subgroup);
        expect(subs.filter(x => x === 'looks')).toHaveLength(11);
        expect(subs.filter(x => x === 'live')).toHaveLength(5);
        expect(subs.filter(x => x === 'actors')).toHaveLength(8);
        expect(subs.filter(x => x === 'places')).toHaveLength(8);
        for (const f of FEATURE_LIST) expect(f.label.length, f.id).toBeGreaterThan(0);
    });

    it('SUPPORT-28: the Render view is labelled for what it is, "Picture of the rooms"', () => {
        const labels = Object.fromEntries(FEATURE_LIST.map(f => [f.id, f.label]));
        expect(labels['map.render']).toBe('Picture of the rooms');
        expect(Object.values(labels)).not.toContain('Map drawn');
        expect(labels['map.outline']).toBe('Outline map');
    });

    it('SUPPORT-29: one entry names both a timeline and a list of best results', () => {
        const timelines = FEATURE_LIST.filter(f => f.id.startsWith('missions.timeline'));
        expect(timelines.map(f => f.label)).toEqual(['Timeline or best results']);
    });

    it('SUPPORT-22: says which ids no pack can tell: the rest are read from the built code', () => {
        expect(FEATURE_LIST.filter(f => f.readFromPack).map(f => f.id)).toEqual([
            'map.tilt3d',
            'items.carried',
            'missions.main',
            'missions.side',
            'missions.collectibles',
            'missions.timeline',
            'chat.suggestions',
        ]);
        expect(IDS_NOT_READ_FROM_PACK).toHaveLength(59);
    });
});

describe('the support record file', () => {
    it('SUPPORT-03: marks every feature yes, partial, no or na, and nothing else', () => {
        for (const state of ['yes', 'no']) {
            const parsed = parseSupportFile(withFeature('map.rotate', { state, seen: 'a test' }));
            expect(parsed.features['map.rotate']?.state).toBe(state);
        }
        for (const bad of [true, false, 'maybe', 'not_yet', 'not in this game', null]) {
            expect(
                () => parseSupportFile(withFeature('map.rotate', { state: bad })),
                String(bad),
            ).toThrow(/features\.map\.rotate\.state/);
        }
        const none = { ...sample(), map: { ...sample().map, status: 'puzzle_panel' } };
        expect(parseSupportFile(text(none)).map.status).toBe('puzzle_panel');
    });

    it('SUPPORT-22: every id is required: a record missing one fails, naming it', () => {
        for (const id of ['map.hybrid', 'ref.moves', 'chat.hints']) {
            expect(() => parseSupportFile(without(id)), id).toThrow(
                new RegExp(`features\\.${id.replace('.', '\\.')}: is required`),
            );
        }
        const { features: _none, ...bare } = sample();
        expect(() => parseSupportFile(text(bare))).toThrow(/features/);
    });

    it('SUPPORT-22: an id that is not in the list is refused, and a field of an entry that is not one', () => {
        expect(() => parseSupportFile(withFeature('map.madeUp', { state: 'yes' }))).toThrow(
            /features\.map\.madeUp: is not a feature/,
        );
        expect(() =>
            parseSupportFile(withFeature('map.rotate', { state: 'no', extra: 1 })),
        ).toThrow(/features\.map\.rotate/);
    });

    it('SUPPORT-22: what the app gives every game is filled in, and a file may not say otherwise', () => {
        const file = sample();
        const { 'map.notes': _a, 'map.follow': _b, ...rest } = file.features;
        const parsed = parseSupportFile(text({ ...file, features: rest }));
        expect(parsed.features['map.notes']).toEqual({ state: 'yes' });
        expect(parsed.features['map.follow']).toEqual({ state: 'yes' });
        for (const state of ['no', 'partial', 'na']) {
            expect(
                () => parseSupportFile(withFeature('map.follow', { state, note: 'x' })),
                state,
            ).toThrow(/features\.map\.follow/);
        }
    });

    it('SUPPORT-24: a partial needs a note in words, and a yes no pack can show needs a "seen"', () => {
        expect(() => parseSupportFile(withFeature('map.rotate', { state: 'partial' }))).toThrow(
            /features\.map\.rotate\.note/,
        );
        const ok = parseSupportFile(
            withFeature('map.rotate', { state: 'partial', note: 'Not on bosses' }),
        );
        expect(ok.features['map.rotate']?.note).toBe('Not on bosses');
        expect(() => parseSupportFile(withFeature('map.rotate', { state: 'yes' }))).toThrow(
            /features\.map\.rotate\.seen/,
        );
        /* an id the pack shows needs none: the check fails when the file disagrees */
        expect(parseSupportFile(withFeature('missions.main', { state: 'yes' })).gameId).toBe(
            'sample-game',
        );
    });

    it('SUPPORT-03: a score leaves na out of both sides', () => {
        const file = sample();
        const before = supportScore(file);
        expect(before.counted).toBe(66);
        const features = {
            ...file.features,
            'map.tilt3d': { state: 'na' },
            'map.rotate': { state: 'na' },
        };
        const parsed = parseSupportFile(
            text({
                ...file,
                features,
                notInGameReasons: { 'map.tilt3d': 'a flat board', 'map.rotate': 'a flat board' },
            }),
        );
        const after = supportScore(parsed);
        expect(after.notInGame).toBe(2);
        expect(after.counted).toBe(64);
        expect(after.yes).toBe(before.yes - 1);
    });

    it('SUPPORT-23: reads back as the old flags the code check compares (yes and partial are true)', () => {
        const legacy = GameSupportSchema.parse(parseSupportYaml(SAMPLE_YAML));
        const file = sample();
        const back = supportFromFile(file);
        /* the flags the YAML held come back as they were, but for the app's own pan and zoom */
        expect(back).toEqual({
            ...legacy,
            map: { ...legacy.map, pins: { ...legacy.map.pins, customNotes: true } },
        });
        const odd = parseSupportFile(
            text({
                ...file,
                features: {
                    ...file.features,
                    'missions.timeline': { state: 'na' },
                    'chat.suggestions': { state: 'no' },
                    'chat.hints': { state: 'partial', note: 'A few places' },
                },
                notInGameReasons: { 'missions.timeline': 'no timed events' },
            }),
        );
        const flags = supportFromFile(odd);
        expect(flags.panels.timelines).toBe(false);
        expect(flags.panels.ai.chips).toBe(false);
        expect(flags.panels.ai.curatedHints).toBe(true);
        expect(flags.panels.ai.stateFacts).toBe(true);
        expect(flags.panels.vitals).toEqual(['hp', 'gold']);
        expect(flags.title).toBe('Sample Game');
    });

    it('SUPPORT-23: every old flag has an id of the list, and the rest start as no', () => {
        for (const row of LEGACY_FLAGS) expect(FEATURE_IDS, row.id).toContain(row.id);
        const file = sample();
        const fromYaml = LEGACY_FLAGS.filter(r => r.writes !== false).map(r => r.id);
        const rest = FEATURE_LIST.filter(d => !fromYaml.includes(d.id) && !('appGives' in d));
        expect(rest.map(d => file.features[d.id]?.state)).toEqual(rest.map(() => 'no'));
    });

    it('SUPPORT-01: names the field of a record that is wrong, not just that it is', () => {
        const file = sample();
        expect(() => parseSupportFile(text({ ...file, builds: [] }))).toThrow(
            /invalid support\.json: builds/,
        );
        expect(() => parseSupportFile('{ not json')).toThrow(/support\.json is not JSON/);
    });
});

describe('the map', () => {
    it('SUPPORT-04: a map that tilts in 3D needs a 3D mesh, and not before', () => {
        const base = sample();
        const tilting = {
            ...base,
            features: { ...base.features, 'map.tilt3d': { state: 'yes' } },
        };
        const flat = parseSupportFile(text(tilting));
        expect(checkSupportFileExtras(flat)).toEqual([
            'map.tilt3d is "yes" but map.geometry is "vector_surfaces", not "3d_mesh"',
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

    it('SUPPORT-07: refuses any picture: the field stays empty', () => {
        expect(() => parseSupportFile(text({ ...sample(), pictures: [picture] }))).toThrow(
            /pictures\.0/,
        );
        expect(parseSupportFile(text({ ...sample(), pictures: [] })).pictures).toEqual([]);
        const { pictures: _none, ...without } = sample();
        expect(parseSupportFile(text(without)).pictures).toEqual([]);
    });
});
