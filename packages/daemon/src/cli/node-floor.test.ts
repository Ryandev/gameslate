import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NODE_FLOOR, nodeTooOldMessage } from './node-floor.js';
import { runCli } from './run-cli.js';

describe('nodeTooOldMessage', () => {
    it.each([
        ['v22.14.0', 'Mabel needs Node 22.19 or newer; this is 22.14'],
        ['22.18.9', 'Mabel needs Node 22.19 or newer; this is 22.18'],
        ['v20.11.1', 'Mabel needs Node 22.19 or newer; this is 20.11'],
        ['v18.0.0', 'Mabel needs Node 22.19 or newer; this is 18.0'],
        ['v22.19.0', undefined],
        ['v22.20.1', undefined],
        ['v24.24.0', undefined],
        ['v23.0.0', undefined],
    ])('LINUXINSTALL-77: %s gives %s', (version, expected) => {
        expect(nodeTooOldMessage(version)).toBe(expected);
    });

    it.each(['', 'node', 'v22', 'v22.x.1', '22.19'])(
        'LINUXINSTALL-77: a version it cannot read (%j) throws, naming it',
        version => {
            expect(() => nodeTooOldMessage(version)).toThrow(JSON.stringify(version));
        },
    );
});

describe('engines', () => {
    it.each(['../../../../package.json', '../../package.json'])(
        'LINUXINSTALL-77: %s says the same floor',
        file => {
            const text = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
            expect(JSON.parse(text)).toMatchObject({ engines: { node: `>=${NODE_FLOOR}` } });
        },
    );
});

describe('the entry on an old Node', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('LINUXINSTALL-77: says one line, exits non-zero and starts nothing', () => {
        const realVersion = process.version;
        Object.defineProperty(process, 'version', { value: 'v22.14.0', configurable: true });
        const errors: unknown[][] = [];
        vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
            errors.push(args);
        });
        const exit = vi.spyOn(process, 'exit').mockImplementation(code => {
            throw new Error(`exit ${String(code)}`);
        });
        try {
            expect(() => runCli()).toThrow('exit 1');
        } finally {
            Object.defineProperty(process, 'version', { value: realVersion, configurable: true });
        }
        expect(errors).toEqual([['Mabel needs Node 22.19 or newer; this is 22.14']]);
        expect(exit).toHaveBeenCalledTimes(1);
    });
});
