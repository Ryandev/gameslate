import { describe, expect, it } from 'vitest';
import { UpdateStatusSchema } from '@mabelguide/sdk';
import { UpdateStateSchema } from './update-state.js';

/*
 * A build put back reads the record the build that didn't start may have written, with the older
 * build's schema, which is strict (docs/specs/updates.md, UPDATES-25). A field or outcome kind
 * the release before doesn't know makes the record unreadable there, and updates stay off until
 * the tester looks (UPDATES-20). These lists change only with that checked: say in the commit
 * how the release before reads the new shape, or that it can't and why that's accepted.
 */
describe('update/state.json’s shape (UPDATES-25)', () => {
    it('UPDATES-25: the record’s fields are these', () => {
        expect(Object.keys(UpdateStateSchema.shape)).toEqual([
            'format',
            'on',
            'statement',
            'lastCheckAt',
            'outcome',
            'staged',
            'handedOver',
            'newestRun',
            'holdThrough',
        ]);
    });

    it('UPDATES-25: its outcomes are these kinds; put-back is new with UPDATES-21, and only a build that has it can be put back', () => {
        expect(UpdateStatusSchema.options.map(o => o.shape.kind.value)).toEqual([
            'no-key',
            'state-unreadable',
            'not-checked',
            'checking',
            'up-to-date',
            'available',
            'ready',
            'needs-yes',
            'discarded',
            'install-failed',
            'put-back',
            'refused',
            'failed',
        ]);
    });
});
