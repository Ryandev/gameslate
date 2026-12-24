import { describe, expect, expectTypeOf, it } from 'vitest';
import { guardSuccess, type Failure, type Success } from './result.js';

type Save = { readonly slot: number };
type Loaded = Success<'loaded', Save> | Failure<'no-save'> | Failure<'corrupt'>;

/* a value the compiler can't see through, so narrowing is the guard's doing */
const either = <T>(value: T): T => value;

describe('guardSuccess', () => {
    it('RESULT-01: passes a success, with or without a value', () => {
        const loaded: Success<'loaded', Save> = {
            success: true,
            kind: 'loaded',
            value: { slot: 1 },
        };
        const done: Success<'done'> = { success: true, kind: 'done', value: undefined };
        expect(() => guardSuccess(loaded, 'nope')).not.toThrow();
        expect(() => guardSuccess(done, 'nope')).not.toThrow();
    });

    it.each<[string, Failure<string>]>([
        ['a failure with no cause', { success: false, kind: 'no-save' }],
        [
            'a failure whose cause is undefined',
            { success: false, kind: 'no-save', cause: undefined },
        ],
    ])('RESULT-02: throws the message for %s, and no cause', (_name, failure) => {
        let thrown: unknown;
        try {
            guardSuccess(failure, 'the message');
        } catch (e) {
            thrown = e;
        }
        expect(thrown).toBeInstanceOf(Error);
        expect(thrown).toHaveProperty('message', 'the message');
        expect(thrown).not.toHaveProperty('cause');
    });

    it("RESULT-03: keeps a failure's cause as the thrown error's cause", () => {
        const cause = new Error('disk said no');
        let thrown: unknown;
        try {
            guardSuccess({ success: false, kind: 'corrupt', cause }, 'the message');
        } catch (e) {
            thrown = e;
        }
        expect(thrown).toHaveProperty('message', 'the message');
        expect(thrown).toHaveProperty('cause', cause);
    });

    it('RESULT-04: narrows a union to its success, whose value is typed', () => {
        const r = either<Loaded>({ success: true, kind: 'loaded', value: { slot: 2 } });
        guardSuccess(r, 'no save');
        expectTypeOf(r).toEqualTypeOf<Success<'loaded', Save>>();
        expect(r.value.slot).toBe(2);
    });

    it('RESULT-04: leaves the failures typed as such before the guard', () => {
        const r = either<Loaded>({ success: false, kind: 'no-save' });
        if (!r.success) {
            expectTypeOf(r.kind).toEqualTypeOf<'no-save' | 'corrupt'>();
        }
        // @ts-expect-error a failure has no value
        const value = r.success ? r.value : (r as Failure<'no-save'>).value;
        expect(value).toBeUndefined();
    });

    it('RESULT-05: Success and Failure fields are readonly', () => {
        const ok: Success<'loaded', Save> = { success: true, kind: 'loaded', value: { slot: 1 } };
        const bad: Failure<'no-save'> = { success: false, kind: 'no-save' };
        // Each assignment has the field's own type, so only `readonly` can refuse it.
        // @ts-expect-error readonly success (Success)
        ok.success = true;
        // @ts-expect-error readonly kind (Success)
        ok.kind = 'loaded';
        // @ts-expect-error readonly value
        ok.value = { slot: 1 };
        // @ts-expect-error readonly success (Failure)
        bad.success = false;
        // @ts-expect-error readonly kind (Failure)
        bad.kind = 'no-save';
        // @ts-expect-error readonly cause
        bad.cause = new Error('why');
        expectTypeOf<Failure<'no-save'>['cause']>().toEqualTypeOf<Error | undefined>();
        expect(bad.cause).toBeInstanceOf(Error);
    });
});
