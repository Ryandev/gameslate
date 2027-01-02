import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach } from 'vitest';

export const WAIT_MS = 30_000;

const madeFolders: string[] = [];
/** Removes every folder `madeFolder` made, after each test: call once at the top of a test file. */
export function removeMadeFoldersAfterEach() {
    afterEach(() => {
        for (const dir of madeFolders.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
    });
}
export const madeFolder = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'killed-tools-test-'));
    madeFolders.push(dir);
    return dir;
};

export const isListening = (port: number) =>
    new Promise<boolean>(resolve => {
        const client = net.connect(port, '127.0.0.1');
        client.once('connect', () => {
            client.destroy();
            resolve(true);
        });
        client.once('error', () => resolve(false));
    });

export const isRunning = (pid: number) => {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false; /* Recovered: no such process is what was asked */
    }
};

export async function until(what: string, check: () => boolean | Promise<boolean>) {
    const startedAt = Date.now();
    while (!(await check())) {
        if (Date.now() - startedAt > WAIT_MS) throw new Error(`gave up waiting for ${what}`);
        await new Promise(resolve => setTimeout(resolve, 50));
    }
}

/** What the stand-in daemon wrote about itself (tests/fixtures/pack-show/stand-in-daemon.mjs). */
export const noteOf = (file: string) =>
    JSON.parse(fs.readFileSync(file, 'utf8')) as { pid: number; env: Record<string, string> };

/** Starts `script` with `args` as a child: `ended` is its exit code, `stop` kills it by SIGKILL if it still
 * runs (for a `finally`), `tool` is the child to signal. */
export function startTool(script: string, args: string[], env: Record<string, string>) {
    const tool = spawn(process.execPath, [script, ...args], {
        /* a short temporary folder for the tool's own home: a daemon's socket path must stay under macOS's 104 */
        env: { ...process.env, TMPDIR: '/tmp', ...env },
        stdio: ['ignore', 'ignore', 'inherit'],
    });
    const ended = new Promise<number | null>(resolve => tool.once('exit', resolve));
    return {
        tool,
        ended,
        stop() {
            if (tool.exitCode === null && tool.signalCode === null) tool.kill('SIGKILL');
        },
    };
}

/** `ended` or, when the tool has not ended in `ms`, a failure saying so: a tool that ignores a signal fails its test. */
export async function endedWithin(ended: Promise<number | null>, ms = 20_000) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
        timer = setTimeout(
            () => reject(new Error(`the tool had not ended ${ms} ms after the signal`)),
            ms,
        );
    });
    try {
        return await Promise.race([ended, late]);
    } finally {
        clearTimeout(timer);
    }
}
