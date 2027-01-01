import { describe, expect, it } from 'vitest';
import { state } from '../testing/fixtures.js';
import { arrivalFloor } from './arrivalFloor.js';

/* MAP-639: a floor named on arrival is not opened where the level holds it back */

const layers = [{ id: 'f1' }, { id: 'f2', revealWhen: { flag: 'unlocked' } }];
const at = (level: 'found' | 'left' | 'all', flags: Record<string, boolean>) => ({
    level,
    state: state({ position: null, flags }),
    ctx: {},
});

describe('MAP-639: arrivalFloor', () => {
    it('opens the named floor where the level does not hold it back', () => {
        expect(arrivalFloor(layers, 'f2', at('left', { unlocked: true }))).toBe('f2');
        expect(arrivalFloor(layers, 'f2', at('all', {}))).toBe('f2');
    });

    it('opens the place on the floor it would choose where the named one is held back', () => {
        expect(arrivalFloor(layers, 'f2', at('left', {}))).toBeUndefined();
    });

    it('keeps the named floor when no other can be opened, and a floor the map lacks', () => {
        const all = [{ id: 'f2', revealWhen: { flag: 'unlocked' } }];
        expect(arrivalFloor(all, 'f2', at('left', {}))).toBe('f2');
        expect(arrivalFloor(layers, 'nope', at('left', {}))).toBe('nope');
        expect(arrivalFloor(layers, undefined, at('left', {}))).toBeUndefined();
    });
});
