import { describe, expect, it } from 'vitest';
import { PluginFault, SwitchedOffError, type AssetSandbox } from '@mabelguide/sdk/host';
import { PLUGIN_FAULT_KINDS } from '@mabelguide/sdk';
import type { AssetJob } from './job.js';
import {
    errorFromWorker,
    errorToWorker,
    LISTING_FAILED,
    listAssets,
    plainForLog,
    isControl,
    isListingFailed,
} from './job-listing.js';

/* SETTINGS-149: only the plugin's own throw from its listing says "isn't this game's file"; what the
 * host stopped (a limit, a refused file, a switched-off sandbox) keeps its own words. */

const job = { gameId: 'g', pick: 'all' } as unknown as AssetJob;
const throwing = (e: unknown) =>
    ({
        list: () => {
            throw e;
        },
    }) as unknown as AssetSandbox;
const outcome = (e: unknown): unknown => {
    try {
        listAssets(throwing(e), job);
    } catch (caught) {
        return caught;
    }
    return null;
};

describe('SETTINGS-149: which listing failures read as "not this game\u2019s file"', () => {
    it('is the plugin\u2019s own throw', () => {
        const failure = outcome(new PluginFault('p: listAssets: not a zip', 'threw'));
        expect(isListingFailed(failure)).toBe(true);
        expect(failure instanceof Error && failure.message).toBe(LISTING_FAILED);
    });

    it.each(PLUGIN_FAULT_KINDS.filter(k => k !== 'threw'))(
        'is not a host stop: %s keeps its own words',
        kind => {
            const fault = new PluginFault(`p: listAssets: stopped (${kind})`, kind);
            expect(outcome(fault)).toBe(fault);
            expect(isListingFailed(fault)).toBe(false);
        },
    );

    it('is not a switched-off sandbox, nor a refused file (a plain host error)', () => {
        const off = new SwitchedOffError('p is switched off: out of memory');
        const refused = new Error('that folder leads somewhere else');
        expect(outcome(off)).toBe(off);
        expect(outcome(refused)).toBe(refused);
        expect(isListingFailed(refused)).toBe(false);
    });
});

describe('the failure crosses the worker as a code, not as its words', () => {
    it('keeps the code, and a failure with no code stays plain', () => {
        const listing = errorFromWorker(errorToWorker(outcome(new PluginFault('x', 'threw'))));
        expect(isListingFailed(listing)).toBe(true);
        const plain = errorFromWorker(errorToWorker(new Error('the disk is full')));
        expect(isListingFailed(plain)).toBe(false);
        expect(plain.message).toBe('the disk is full');
    });

    it('is not fooled by another error saying the same words', () => {
        expect(isListingFailed(new Error(LISTING_FAILED))).toBe(false);
    });
});

describe('what is logged of a failure is one short plain line', () => {
    it('drops newlines and control characters, and caps its length', () => {
        const said = plainForLog(`bad\nFAKE LOG LINE\u001b[31m\r\ttext${'x'.repeat(1000)}`);
        expect([...said].some(isControl)).toBe(false);
        expect(said.length).toBeLessThanOrEqual(300);
        expect(said.startsWith('bad FAKE LOG LINE')).toBe(true);
    });
});
