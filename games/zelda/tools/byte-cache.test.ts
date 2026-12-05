import { describe, expect, it } from 'vitest';
import { ByteBoundedCache } from './byte-cache.js';

const cache = () => new ByteBoundedCache<Uint8Array>(100, v => v.byteLength);

describe('ByteBoundedCache', () => {
    it('evicts the least recently used values once over its budget', () => {
        const c = cache();
        c.set('a', new Uint8Array(40));
        c.set('b', new Uint8Array(40));
        expect(c.get('a')).toBeDefined(); /* a is now the most recent */
        c.set('c', new Uint8Array(40));
        expect(c.get('b')).toBeUndefined();
        expect(c.get('a')).toBeDefined();
        expect(c.get('c')).toBeDefined();
        expect(c.bytes).toBe(80);
    });

    it('keeps a value bigger than the budget until the next one, and counts replacements once', () => {
        const c = cache();
        c.set('huge', new Uint8Array(150));
        expect(c.get('huge')).toBeDefined();
        c.set('small', new Uint8Array(10));
        expect(c.get('huge')).toBeUndefined();
        c.set('small', new Uint8Array(20));
        expect(c.bytes).toBe(20);
    });
});
