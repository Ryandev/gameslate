import { describe, expect, it, vi } from 'vitest';
import { createRejectTracker, REJECT_LIMIT, typeOf } from './liveRejects.js';

describe('createRejectTracker', () => {
    it('SHELL-19: the limit is three', () => {
        expect(REJECT_LIMIT).toBe(3);
    });

    it('SHELL-19: counts a rejected message without saying anything yet', () => {
        const onIncompatible = vi.fn();
        const t = createRejectTracker(onIncompatible, vi.fn());
        t.reject('state:patch', 'timestamp');
        expect(t.count()).toBe(1);
        expect(onIncompatible).not.toHaveBeenCalled();
    });

    it('SHELL-19: logs the type and the path, nothing else', () => {
        const log = vi.fn();
        createRejectTracker(vi.fn(), log).reject('state:patch', 'timestamp');
        expect(JSON.stringify(log.mock.calls)).toContain('state:patch');
        expect(JSON.stringify(log.mock.calls)).toContain('timestamp');
    });

    it.each([
        'hello',
        'state:full',
        'game:stopped',
        'game:unsupported',
        'ui:completedPins',
        'ui:customPins',
        'pack:views',
        'event',
        'ui:spotlight',
        'daemon:shutdown',
    ])('SHELL-20: a rejected %s says so at once', type => {
        const onIncompatible = vi.fn();
        createRejectTracker(onIncompatible, vi.fn()).reject(type, 'gameId');
        expect(onIncompatible).toHaveBeenCalledOnce();
    });

    it.each(['state:patch', 'heartbeat', 'from-the-future', 'unknown', null])(
        'SHELL-20: one rejected %s alone says nothing',
        type => {
            const onIncompatible = vi.fn();
            createRejectTracker(onIncompatible, vi.fn()).reject(type, 'x');
            expect(onIncompatible).not.toHaveBeenCalled();
        },
    );

    it('SHELL-20: says so on the third reject, not the second, and once', () => {
        const onIncompatible = vi.fn();
        const t = createRejectTracker(onIncompatible, vi.fn());
        t.reject('state:patch', 'timestamp');
        t.reject(null, 'not JSON');
        expect(onIncompatible).not.toHaveBeenCalled();
        t.reject('state:patch', 'timestamp');
        expect(onIncompatible).toHaveBeenCalledOnce();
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
