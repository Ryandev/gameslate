import { RuleTester } from 'eslint';
import { afterAll, describe, expect, it } from 'vitest';
import plugin from '../tools/eslint-plugin-mabel.mjs';

/* RuleTester finds the test runner's globals; vitest's are imports, so hand them over */
Object.assign(RuleTester, { afterAll, describe, it });

const tester = new RuleTester({ languageOptions: { ecmaVersion: 2022, sourceType: 'module' } });
const rule = plugin.rules['no-bare-min-max'];
const bare = (name: string, method: string) => ({
    messageId: 'bare',
    data: { name, method },
});

describe('mabel/no-bare-min-max', () => {
    it('STRICT-02: the plugin has the rule', () => {
        expect(rule).toBeDefined();
    });

    tester.run('no-bare-min-max', rule, {
        valid: [
            'list.reduce((all, one) => Math.min(all, one), Infinity);',
            'Math.min(...list);',
            'Math.max.apply(null, list);',
            'list.map(Math.round);',
            'list.map(Math.max.bind(Math, 1));',
            'list.reduce(min, Infinity);',
            'list.reduce(Other.min);',
            'list["reduce"](Math.min);',
            'list[reduce](Math.min);',
            'list.forEach(Math.min);',
            'list.map(fn, Math.min);',
            'list.reduce(Math[name]);',
            'reduce(Math.min);',
        ],
        invalid: [
            { code: 'list.reduce(Math.min, Infinity);', errors: [bare('min', 'reduce')] },
            { code: 'list.reduce(Math.max);', errors: [bare('max', 'reduce')] },
            { code: 'list.reduceRight(Math.max, 0);', errors: [bare('max', 'reduceRight')] },
            { code: 'list.map(Math.max);', errors: [bare('max', 'map')] },
            { code: 'rows.flatMap(Math.min);', errors: [bare('min', 'flatMap')] },
            { code: 'a.b.c.reduce(Math.min, 9);', errors: [bare('min', 'reduce')] },
        ],
    });
});
