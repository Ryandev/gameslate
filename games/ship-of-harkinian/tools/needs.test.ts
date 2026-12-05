import { describe, expect, it } from 'vitest';
import { atomToNeed, exprToNeeds, humanize, parseLogicExpr, tokenize } from './needs.js';

describe('humanize', () => {
    it.each([
        ['SCENE_DEKU_TREE', 'Deku Tree'],
        ['LOGIC_SOME_FLAG', 'Some Flag'],
        ['CanDoThing', 'Can do thing'],
        ['RE_BIG_OCTO', 'Big Octo'],
        ['RG_X2', 'X2'],
        ['lower_case', 'lower case'],
        ['___', ''],
    ])('%s', (name, expected) => {
        expect(humanize(name)).toBe(expected);
    });
});

describe('atomToNeed', () => {
    it.each<[string, string | boolean | null]>([
        ['true', true],
        [' false ', false],
        ['ctx->GetOption(RSK_X)', false],
        ['logic->CallGossipFairy()', false],
        ['logic->GetTrickOption(RT_X)', false],
        ['logic->CanUse(RG_HOOKSHOT)', 'Hookshot'],
        ['logic->HasItem(RG_NEW_THING)', 'New Thing'],
        ['logic->CanUse(RG_HOOKSHOT) x', 'Can use'],
        ['logic->CanGetEnemyDrop(RE_GOLD_SKULLTULA)', true],
        ['logic->CanGetEnemyDrop(RE_GOLD_SKULLTULA, ED_BOOMERANG)', 'Hookshot or Boomerang'],
        ['logic->CanGetEnemyDrop(RE_GOLD_SKULLTULA, ED_LONGSHOT_HOOKSHOT)', 'Hookshot'],
        ['logic->SmallKeys(SCENE_X, 1)', '1 small key'],
        ['logic->SmallKeys(SCENE_X, 3)', '3 small keys'],
        ['logic->CanKillEnemy(RE_GOLD_SKULLTULA)', 'a weapon'],
        ['logic->CanKillEnemy(RE_STALFOS)', 'a way to defeat Stalfos'],
        ['logic->Get(LOGIC_WATER_LOW)', 'Water Low'],
        ['logic->Hearts() >= 3', '3+ hearts'],
        ['logic->Hearts() > 3', '4+ hearts'],
        ['logic->IsChild', 'Child'],
        ['logic->SomethingNew()', 'Something new'],
        ['== 3', null],
    ])('%s', (atom, expected) => {
        expect(atomToNeed(atom)).toBe(expected);
    });
});

describe('tokenize', () => {
    it.each<[string, string[]]>([
        ['a && b', ['a', '&&', 'b']],
        ['!(a||f(b, c))', ['!', '(', 'a', '||', 'f(b, c)', ')']],
        ['x >= 2 && y', ['x >= 2', '&&', 'y']],
        ['a != b', ['a != b']],
        ['  ', []],
    ])('%j', (expr, expected) => {
        expect(tokenize(expr)).toEqual(expected);
    });
});

describe('parseLogicExpr', () => {
    it('binds && tighter than || and tolerates a missing )', () => {
        expect(parseLogicExpr(tokenize('a || b && (c'))).toEqual({
            kind: 'or',
            left: { kind: 'atom', atom: 'a' },
            right: {
                kind: 'and',
                left: { kind: 'atom', atom: 'b' },
                right: { kind: 'atom', atom: 'c' },
            },
        });
    });
});

describe('exprToNeeds', () => {
    it.each<[string[], string[][] | null]>([
        [[], null],
        [['false'], null],
        [['true'], []],
        [
            ['logic->IsChild && logic->AtNight && logic->CanUse(RG_BOOMERANG)'],
            [['Child', 'Boomerang', 'at night']],
        ],
        [
            ['logic->CanUse(RG_HOOKSHOT) || (logic->IsAdult && logic->CanUse(RG_HOOKSHOT))'],
            [['Hookshot']],
        ],
        [
            ['logic->IsAdult || logic->IsChild', 'logic->CanUse(RG_BOW)'],
            [['Adult'], ['Bow'], ['Child']],
        ],
        [['a1 || a2 || a3 || a4'], [['a1'], ['a2'], ['a3']]],
        [['!ctx->GetOption(RSK_X) && logic->IsChild'], [['Child']]],
        [['!logic->IsChild'], []],
        [['!true'], null],
        [['logic->IsChild &&', 'logic->IsAdult'], [['Adult']]],
        [['(logic->IsChild || ctx->X) && logic->HasExplosives'], [['Child', 'explosives']]],
    ])('%j', (exprs, expected) => {
        expect(exprToNeeds(exprs)).toEqual(expected);
    });
});
