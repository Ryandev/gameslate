import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { goldTextMissed } from '../tools/ui-check-theme.mjs';

/* the page's gold and a grey that sits on it at about 1.4:1 (THEME-02) */
const onGold = { text: 'Cross: what it does', y: 10, top: '#c8a24a', bottom: '#c8a24a' };

describe('text on the gold page (THEME-02)', () => {
    it('fails seen text under 4.5:1', () => {
        const missed = goldTextMissed({ ...onGold, color: 'rgb(210, 175, 90)', hidden: false });
        expect(missed).toMatch(/under 4\.5:1/);
        expect(missed).toContain('Cross: what it does');
    });

    it('passes seen text over 4.5:1', () => {
        expect(goldTextMissed({ ...onGold, color: 'rgb(18, 19, 17)', hidden: false })).toBeNull();
    });

    it('passes text under 4.5:1 that is visually hidden, which nobody sees', () => {
        expect(goldTextMissed({ ...onGold, color: 'rgb(210, 175, 90)', hidden: true })).toBeNull();
    });
});

describe('a link written on the gold in a plugin page (THEME-02, SETTINGS-73)', () => {
    const css = readFileSync('packages/web/src/panels/settings-plugins.css', 'utf8');

    it('is in the page ink, which holds 4.5:1 on the default gold', () => {
        expect(css).toMatch(
            /\[data-frame='page'\] \.settings-group > \.plugin-job-note \.text-link-btn \{[^}]*color: var\(--page-ink\)/,
        );
        expect(
            goldTextMissed({
                ...onGold,
                text: 'Block reading',
                color: 'rgb(26, 23, 18)',
                hidden: false,
            }),
        ).toBeNull();
    });

    it('the trim it replaced is the 2.5:1 the demo measured', () => {
        expect(
            goldTextMissed({
                ...onGold,
                text: 'Block reading',
                color: 'rgb(210, 175, 90)',
                hidden: false,
            }),
        ).toMatch(/under 4\.5:1/);
    });
});
