import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runLoopbackCommand } from '../loopback-commands.js';
import { runApplyUpdate, type ApplyUpdatePc } from './apply-update.js';
import type { Command } from './commands.js';
import { runDriveCommand } from './drive-command.js';

/** What those commands are told of this Mabel: `bundle` is the running bundle's own URL. */
export interface ThisMabel extends Omit<ApplyUpdatePc, 'bundleDir'> {
    bundle: string;
    terminal: Parameters<typeof runLoopbackCommand>[3];
}

/** The commands that need no plugin loaded: their exit code, or null for another. */
export async function runWithoutPlugins(
    sub: Command,
    rest: readonly string[],
    mabel: ThisMabel,
): Promise<number | null> {
    const { bundle, terminal, ...pc } = mabel;
    if (sub === 'drive') return runDriveCommand(bundle, [...rest]);
    if (sub !== 'apply-update') return runLoopbackCommand(sub, rest, pc.port, terminal);
    /* the install this bundle is part of */
    return runApplyUpdate({ ...pc, bundleDir: path.dirname(fileURLToPath(bundle)) });
}
