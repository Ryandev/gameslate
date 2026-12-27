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
