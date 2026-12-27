import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* Rules that only a browser lays out, held so they can't vanish unseen (ticket #753). The real
 * landing is checked in a browser: tools/ui-check-pad-phone.mjs, in a manual's Pad. */

const css = readFileSync(path.resolve(__dirname, 'pad.css'), 'utf8');

/** The declarations of the rule whose selector is exactly `selector`. */
const declarationsOf = (selector: string): string => {
    const escaped = selector.replace(/[.[\]()*+?^$|\\]/g, '\\$&');
    const match = new RegExp(
        `(?:^|\\})(?:\\s|/\\*[\\s\\S]*?\\*/)*${escaped}\\s*\\{([^}]*)\\}`,
        'm',
    ).exec(css);
    expect(match, `a rule for ${selector}`).not.toBeNull();
    return match?.[1] ?? '';
};

describe('PADREF-92: a box brought to its heading clears the manual bar', () => {
    it("keeps a manual's box below the sticky bar (44px entries, its 1px rule, 8px gap)", () => {
        expect(declarationsOf('.ref-manual .pad-box')).toMatch(/scroll-margin-top:\s*53px/);
    });
});

describe('SHELL-10: the live region is placed against the pad, not the page', () => {
    it('positions the set that holds the visually hidden region', () => {
        expect(declarationsOf('.pad-set')).toMatch(/position:\s*relative/);
    });
});
