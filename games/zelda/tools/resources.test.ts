import type { InputFile } from '@gameslate/sdk';
import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { ZeldaResources } from './resources.js';

/* Which archive a resource comes from, as the Python renderer (and the game) picks it. */

const file = (name: string, bytes: Uint8Array): InputFile => ({
    name,
    size: bytes.length,
    read: (offset, length) => bytes.slice(offset, offset + length),
});
const zip = (entries: Record<string, string>) =>
    zipSync(
        Object.fromEntries(
            Object.entries(entries).map(([k, v]) => [k, new TextEncoder().encode(v)]),
        ),
    );
const text = (r: { raw: Uint8Array } | null) => (r ? new TextDecoder().decode(r.raw) : null);

const base = file(
    'oot.o2r',
    zip({
        'tex/bow': 'base bow',
        'tex/sword': 'base sword',
        'alt/tex/nut': 'base alt nut',
        'tex/nut': 'base nut',
    }),
);
const packA = file(
    'mods/a.o2r',
    zip({ 'tex/bow': 'pack a bow', 'alt/tex/sword': 'pack a alt sword' }),
);
const packB = file('mods/b.o2r', zip({ 'tex/bow': 'pack b bow' }));
const legacy = file('mods/old.otr', new TextEncoder().encode('MPQ\x1a not a zip'));
const settings = (cvars: object) =>
    file('shipofharkinian.json', new TextEncoder().encode(JSON.stringify({ CVars: cvars })));

describe('ZeldaResources', () => {
    it('takes packs first in name order, each alt/ first, then the base; skips MPQ packs', () => {
        const r = ZeldaResources.open([packB, legacy, base, packA], 'oot', base);
        expect([text(r.read('tex/bow')), r.read('tex/bow')?.fromMod]).toEqual(['pack a bow', true]);
        expect(text(r.read('tex/sword'))).toBe('pack a alt sword');
        expect([text(r.read('tex/nut')), r.read('tex/nut')?.fromMod]).toEqual([
            'base alt nut',
            false,
        ]);
        expect(r.read('tex/missing')).toBeNull();
    });

    it("follows the port's settings: alternate assets off, a pack switched off", () => {
        const off = settings({ gSettings: { AltAssets: 0 }, gEnhancements: { Mods: { a: 0 } } });
        const r = ZeldaResources.open([off, base, packA, packB], 'oot', base);
        expect(text(r.read('tex/bow'))).toBe('pack b bow');
        expect(text(r.read('tex/sword'))).toBe('base sword');
        expect(text(r.read('tex/nut'))).toBe('base nut');
    });

    it('treats an unreadable settings file as none, as the Python does', () => {
        const broken = file('shipofharkinian.json', new TextEncoder().encode('{ half written'));
        expect(text(ZeldaResources.open([broken, base], 'oot', base).read('tex/nut'))).toBe(
            'base alt nut',
        );
    });
});
