/* Hand-written C++ in the shape of the SoH source (SoH has no licence: never paste its code here). */
import { describe, expect, it } from 'vitest';
import { calls, parseLocations, parseLogic, parseSceneTable, shape, splitArgs } from './parse.js';

describe('splitArgs', () => {
    it.each<[string, string[]]>([
        ['', []],
        ['a', ['a']],
        [' a , b ', ['a', 'b']],
        ['a,', ['a']],
        [' ', ['']],
        ['f(a, b), c', ['f(a, b)', 'c']],
        ['{1, 2}, x', ['{1, 2}', 'x']],
        ['"a, b", c', ['"a, b"', 'c']],
        ['"(", d', ['"("', 'd']],
        ['a,,b', ['a', '', 'b']],
        ['\x1ca\x85, b', ['a', 'b']],
    ])('%j', (input, expected) => {
        expect(splitArgs(input)).toEqual(expected);
    });
});

describe('calls', () => {
    it.each<[string, string, string[]]>([
        ['F(a) F(b, c)', 'F', ['a', 'b, c']],
        ['F(g(x), ")")', 'F', ['g(x), ")"']],
        ['XF(a)', 'F', ['a']],
        ['F(a', 'F', ['']],
        ['F(ab', 'F', ['a']],
        ['F(', 'F', ['']],
        ['nothing here', 'F', []],
        ['NS::F(1) F (2)', 'NS::F', ['1']],
    ])('%j', (text, fn, expected) => {
        expect(calls(text, fn)).toEqual(expected);
    });
});

describe('shape', () => {
    it.each<[string[], ReturnType<typeof shape>]>([
        [['RC_A', 'Q', 'SCENE_X', '3', '"Name"'], { scene: 'SCENE_X', flag: 3, name: 'Name' }],
        [['RC_A', 'SCENE_X', '0x1F', '""Quoted""'], { scene: 'SCENE_X', flag: 31, name: 'Quoted' }],
        [['RC_A', 'SCENE_X', '-2', '"N"'], { scene: 'SCENE_X', flag: -2, name: 'N' }],
        [['RC_A', 'SCENE_X', '1_0', '"N"'], { scene: 'SCENE_X', flag: 10, name: 'N' }],
        [['RC_A', 'SCENE_X', '08', '"N"'], undefined],
        [['RC_A', 'SCENE_X', 'FLAG', '"N"'], undefined],
        [['"N"', 'SCENE_X'], undefined],
        [['RC_A', '3', '"N"'], undefined],
        [['RC_A', 'SCENE_X', '3'], undefined],
    ])('%j', (args, expected) => {
        expect(shape(args)).toEqual(expected);
    });
});

describe('parseSceneTable', () => {
    it('numbers scenes in table order and keeps first position on redefinition', () => {
        const text = [
            '#define DEFINE_SCENE(name, title, enumValue)',
            'DEFINE_SCENE(alpha_scene, g_alpha, SCENE_ALPHA, A, 1)',
            '/* DEFINE_SCENE( beta_scene ,\n g_beta , SCENE_BETA) */',
            'DEFINE_SCENE(gamma_scene, g_gamma, SCENE_ALPHA)',
            'DEFINE_SCENE(bad, g_bad, NOT_A_SCENE)',
        ].join('\n');
        expect([...parseSceneTable(text)]).toEqual([
            ['SCENE_ALPHA', { key: 'gamma_scene', num: 2 }],
            ['SCENE_BETA', { key: 'beta_scene', num: 1 }],
        ]);
    });
});

describe('parseLocations', () => {
    const text = `
        locationTable[RC_C1] = Location::Chest(RC_C1, RCQUEST_VANILLA, RCTYPE_CHEST, ACTOR_EN_BOX, SCENE_ALPHA, 0x5, "Alpha Chest", RHT_X, RG_ARROWS);
        locationTable[RC_C2] = Location::Chest(RC_C2, RCQUEST_MQ, RCTYPE_CHEST, ACTOR_OTHER, SCENE_ALPHA, 1, "Not A Box", RHT_X);
        locationTable[RC_G1] = Location::GSToken(RC_G1, RCQUEST_BOTH, SCENE_BETA, 0x02, "GS Beta Wall", RHT_X, 0x13);
        locationTable[RC_P1] = Location::Collectable(RC_P1, RCQUEST_VANILLA, RCTYPE_X, ACTOR_ITEM, SCENE_BETA, 12, "Beta Heart", RG_PIECE_OF_HEART);
        locationTable[RC_P2] = Location::Collectable(RC_P2, RCQUEST_VANILLA, RCTYPE_X, ACTOR_ITEM, SCENE_BETA, 13, "Beta Rupee", RG_RUPEE);
        locationTable[RC_P3] = Location::Base(RC_P3, RCQUEST_VANILLA, RCTYPE_X, ACTOR_NPC, SCENE_BETA, 0, "Beta Npc", RG_PIECE_OF_HEART, ItemGetInf(7));
    `;
    it('keeps box chests, tokens and heart pieces in pass order', () => {
        expect(
            parseLocations(text).map(l => [l.rc, l.kind, l.quest, l.scene, l.flag, l.name]),
        ).toEqual([
            ['RC_C1', 'chest', 'RCQUEST_VANILLA', 'SCENE_ALPHA', 5, 'Alpha Chest'],
            ['RC_G1', 'gs', 'RCQUEST_BOTH', 'SCENE_BETA', 2, 'GS Beta Wall'],
            ['RC_P1', 'collect', 'RCQUEST_VANILLA', 'SCENE_BETA', 12, 'Beta Heart'],
            ['RC_P3', 'base', 'RCQUEST_VANILLA', 'SCENE_BETA', 0, 'Beta Npc'],
        ]);
    });
});

describe('parseLogic', () => {
    it('collects RC_ expressions across files with whitespace collapsed', () => {
        const a =
            'LOCATION(RC_A, logic->IsChild &&\n    logic->CanAttack()), LOCATION(NOT_RC, true)';
        const b = 'LOCATION(RC_A, true), LOCATION(RC_B), LOCATION(RC_C, f(1,  2),  x)';
        expect([...parseLogic([a, b])]).toEqual([
            ['RC_A', ['logic->IsChild && logic->CanAttack()', 'true']],
            ['RC_C', ['f(1, 2),x']],
        ]);
    });
});
