import { afterEach, describe, expect, it, vi } from 'vitest';
import { PortTakenError } from '../network/listeners.js';
import { PORT_TAKEN_EXIT, startOrStop } from './start-notes.js';

afterEach(() => vi.restoreAllMocks());

describe('the start when the port is taken (LINUXINSTALL-38)', () => {
    it('LINUXINSTALL-38 (a): says one plain line and stops with exit 98, no stack', async () => {
        const lines: string[] = [];
        vi.spyOn(console, 'error').mockImplementation(
            (...a: unknown[]) => void lines.push(a.join(' ')),
        );
        const exits: number[] = [];
        await startOrStop(
            () => Promise.reject(new PortTakenError(4310)),
            code => void exits.push(code),
        );
        expect(PORT_TAKEN_EXIT).toBe(98);
        expect(exits).toEqual([98]);
        expect(lines).toEqual(['Another program is using port 4310.']);
    });

    it('LINUXINSTALL-38 (a): any other failure to start is still thrown', async () => {
        const boom = new Error('boom');
        await expect(
            startOrStop(
                () => Promise.reject(boom),
                () => undefined,
            ),
        ).rejects.toBe(boom);
    });

    it('LINUXINSTALL-38 (a): a start that works exits nothing', async () => {
        const exits: number[] = [];
        await startOrStop(
            () => Promise.resolve(),
            code => void exits.push(code),
        );
        expect(exits).toEqual([]);
    });
});
