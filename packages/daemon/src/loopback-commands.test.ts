import { describe, expect, it } from 'vitest';
import { runLoopbackCommand } from './loopback-commands.js';

/* Which commands ask the GameSlate running on this computer, and which start one (cli.ts goes
 * on to start a daemon on null). */

describe('the commands that ask the running GameSlate', () => {
    it('PAIRING-35: `gameslate certificate …` is one: it never starts a second GameSlate', async () => {
        const lines: string[] = [];
        const terminal = {
            appDir: undefined,
            configDir: '/nowhere',
            say: (line: string) => lines.push(line),
        };
        expect(await runLoopbackCommand('certificate', ['bogus'], 4310, terminal)).toBe(2);
        expect(lines[0]).toMatch(/^Usage: gameslate certificate reset \[--yes\]/);
    });

    it.each([['daemon'], ['run'], ['extract-assets'], ['drive']] as const)(
        '%s is not: it runs here',
        async sub => {
            const terminal = { appDir: undefined, configDir: '/nowhere', say: () => undefined };
            expect(await runLoopbackCommand(sub, [], 4310, terminal)).toBeNull();
        },
    );
});
