import { osFor } from '@mabelguide/sources';
import { certificateResetAdvice } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { commandOf, usageFor } from './commands.js';
import { certificateUsage } from './certificate.js';
import { pairingUsage } from '../pairing/cli.js';
import { runUsage } from '../attach/start-game.js';

/* Mabel's command as the system a text is said on has it (LINUXINSTALL-80): a text never names the other
 * system's. */

describe('LINUXINSTALL-80: Mabel’s command on each system', () => {
    it('Linux names the folder a fresh install has off its PATH', () => {
        expect(osFor('linux').mabelCommand()).toBe('~/.local/bin/mabel');
    });

    it('Windows names the program the install runs, in quotes, and no Linux folder', () => {
        const command = osFor('win32').mabelCommand();
        expect(command).toBe(`"${process.execPath}"`);
        expect(command).not.toContain('.local/bin');
    });

    it.each(['linux', 'win32'] as const)(
        'every text said on %s names that system’s command and the other’s nowhere',
        platform => {
            const os = osFor(platform);
            const command = os.mabelCommand();
            const other = osFor(platform === 'linux' ? 'win32' : 'linux').mabelCommand();
            const commandOfPlatform = commandOf(['nonsense'], command);
            const texts = [
                usageFor(command),
                certificateUsage(command),
                pairingUsage(command),
                runUsage(command),
                certificateResetAdvice(command),
                typeof commandOfPlatform === 'string' ? '' : commandOfPlatform.message,
            ];
            for (const text of texts) {
                expect(text).toContain(command);
                expect(text).not.toContain(other);
                expect(text).not.toMatch(/(?<![\w/.@"-])mabel\s+(?!command\b)[\w<{$%-]/);
            }
        },
    );
});
