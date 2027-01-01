import { guard } from '../guard.js';
import type { SandboxInputFile, SandboxMemoryInfo } from '../sandbox-protocol-schema.js';
import { readDigits, readList, readOffset, readRecord, readText } from './wire-read.js';

/* `SandboxMemoryInfoSchema` and `SandboxInputFilesSchema` (sandbox-protocol.ts) without zod
 * (TEMPLATE-31). */

/** What the core told the guest of the game it is attached to, as JSON already parsed. */
export function readSandboxMemoryInfo(value: unknown): SandboxMemoryInfo {
    const info = readRecord(value, 'the memory info');
    const { buildId } = info;
    guard(
        buildId === null || typeof buildId === 'string',
        "the memory info's buildId is neither text nor null",
    );
    return {
        buildId,
        commandLine: readList(info.commandLine, 'commandLine', readText),
        moduleBase: readDigits(info.moduleBase, 'moduleBase'),
    };
}

function readInputFile(value: unknown, at: string): SandboxInputFile {
    const file = readRecord(value, at);
    const { handle } = file;
    guard(
        typeof handle === 'number' && Number.isInteger(handle) && handle > 0,
        () => `${at}.handle is not a whole number above 0`,
    );
    return {
        handle,
        name: readText(file.name, `${at}.name`),
        size: readOffset(file.size, `${at}.size`),
    };
}

/** The player's files as the core listed them for an asset job, as JSON already parsed. */
export function readSandboxInputFiles(value: unknown): SandboxInputFile[] {
    return readList(value, 'the input files', readInputFile);
}
