import { describe, expect, it, vi } from 'vitest';
import { createRejectTracker, REJECT_LIMIT, typeOf } from './liveRejects.js';

describe('createRejectTracker', () => {
    it('SHELL-19: counts a rejected message without saying anything yet', () => {
        const onIncompatible = vi.fn();
        const t = createRejectTracker(onIncompatible);
        t.reject('state:patch', 'timestamp');
        expect(t.count()).toBe(1);
        expect(onIncompatible).not.toHaveBeenCalled();
    });

    it.each(['hello', 'state:full'])('SHELL-20: a rejected %s says so at once', type => {
        const onIncompatible = vi.fn();
        createRejectTracker(onIncompatible).reject(type, 'gameId');
        expect(onIncompatible).toHaveBeenCalledOnce();
    });

    it('SHELL-20: says so on the limit-th reject, once', () => {
        const onIncompatible = vi.fn();
        const t = createRejectTracker(onIncompatible);
        for (let i = 0; i < REJECT_LIMIT - 1; i++) t.reject('state:patch', 'timestamp');
        expect(onIncompatible).not.toHaveBeenCalled();
        t.reject(null, 'not JSON');
        t.reject('state:patch', 'timestamp');
        expect(onIncompatible).toHaveBeenCalledOnce();
    });
});

describe('typeOf', () => {
    it.each([
        [{ type: 'hello', secret: 1 }, 'hello'],
        [{ type: 3 }, 'unknown'],
        [null, 'unknown'],
        ['text', 'unknown'],
    ])('names %j as %s', (raw, name) => {
        expect(typeOf(raw)).toBe(name);
    });
});
