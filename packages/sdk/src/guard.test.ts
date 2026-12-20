import { describe, expect, it } from 'vitest';
import { guard, guardNotNull } from './guard.js';

/* a value the compiler can't see through, so narrowing is the guard's doing */
const either = <T>(value: T): T => value;

describe('guard', () => {
    it.each([true, 1, 'a', {}, [], -1])('passes a truthy %j', value => {
        expect(() => guard(value, 'nope')).not.toThrow();
    });

    it.each([false, 0, '', null, undefined, NaN])('throws the message for a falsy %j', value => {
        expect(() => guard(value, 'the message')).toThrow(new Error('the message'));
    });

    it('builds a function message only when the guard fails', () => {
        let built = 0;
        const message = () => {
            built++;
            return 'lazy message';
        };
        guard(true, message);
        expect(built).toBe(0);
        expect(() => guard(false, message)).toThrow(new Error('lazy message'));
        expect(built).toBe(1);
    });

    it('narrows the type of what it checked', () => {
        const value = either<string | number>('abc');
        guard(typeof value === 'string', 'not a string');
        expect(value.length).toBe(3);
    });
});

describe('guardNotNull', () => {
    it.each([0, '', false, NaN, 'x', {}])(
        'passes %j: only null and undefined are absent',
        value => {
            expect(() => guardNotNull(value, 'nope')).not.toThrow();
        },
    );

    it.each([null, undefined])('throws the message for %j', value => {
        expect(() => guardNotNull(value, 'the message')).toThrow(new Error('the message'));
    });

    it('builds a function message only when the value is absent', () => {
        let built = 0;
        const message = () => {
            built++;
            return 'lazy message';
        };
        guardNotNull(0, message);
        expect(built).toBe(0);
        expect(() => guardNotNull(null, message)).toThrow(new Error('lazy message'));
        expect(built).toBe(1);
    });

    it('narrows null and undefined away', () => {
        const value = either<string | null | undefined>('abc');
        guardNotNull(value, 'absent');
        expect(value.length).toBe(3);
    });
});
