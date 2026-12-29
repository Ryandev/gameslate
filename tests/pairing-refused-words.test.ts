import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CODE_REFUSED_WORDS } from '../packages/web/src/connection/pairing-link.js';

/* PAIRING-133: the web compares the PC's refusal to its own copy of the words */
describe('the PC’s refusal of a code', () => {
    it('PAIRING-133: the web’s copy is the daemon’s CODE_REFUSED', () => {
        const daemon = readFileSync('packages/daemon/src/pairing/pairing.ts', 'utf8');
        expect(daemon).toContain(JSON.stringify(CODE_REFUSED_WORDS).replace(/^"|"$/g, ''));
    });
});
