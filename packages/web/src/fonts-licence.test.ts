import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* The OFL requires its text and each font's copyright notice to travel with the files (issue #1). */
const FONTS = path.resolve(__dirname, '../public/fonts');

describe('bundled fonts', () => {
    it('are each listed in OFL.txt, which carries the licence text', () => {
        const licence = fs.readFileSync(path.join(FONTS, 'OFL.txt'), 'utf8');
        expect(licence).toContain('SIL OPEN FONT LICENSE Version 1.1');
        const families = new Set(
            fs
                .readdirSync(FONTS)
                .filter(f => f.endsWith('.woff2'))
                .map(f => f.replace(/-\d{3}-latin(-ext)?\.woff2$/, '')),
        );
        expect(families.size).toBeGreaterThan(0);
        for (const family of families) expect(licence).toContain(`(${family}-*.woff2)`);
    });
});
