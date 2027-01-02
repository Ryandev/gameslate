import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { portPicker } from '../tools/demo-daemon.mjs';
import { EXIT_CODES } from '../tools/stop-on-signals.mjs';
import {
    isListening,
    isRunning,
    madeFolder,
    noteOf,
    removeMadeFoldersAfterEach,
    startTool,
    until,
} from './killed-tools-helpers';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURES = path.join(ROOT, 'tests/fixtures');
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

removeMadeFoldersAfterEach();

/* a made-up root: a stand-in for the daemon's bundle, and a plugin built into dist/plugins */
function standInRoot() {
    const root = madeFolder();
    fs.mkdirSync(path.join(root, 'dist', 'plugins', 'stand-in'), { recursive: true });
    fs.copyFileSync(
        path.join(FIXTURES, 'pack-show', 'stand-in-daemon.mjs'),
        path.join(root, 'dist', 'mabel-demo.mjs'),
    );
    fs.writeFileSync(
        path.join(root, 'dist', 'plugins', 'stand-in', 'manifest.json'),
        JSON.stringify({ id: 'stand-in', games: [] }),
    );
    return { root, note: path.join(root, 'daemon-note.json') };
}

const GONE_MS = 15_000;

/* runs a tool until its daemon is up, kills it with `signal`, and says what is left of it */
async function killedTool({
    signal,
    script,
    args,
    env,
    note,
}: {
    signal: (typeof SIGNALS)[number];
    script: string;
    args: string[];
    env: Record<string, string>;
    note: string;
}) {
    const run = startTool(script, args, { ...env, STAND_IN_NOTE: note });
    try {
        await until('the daemon to write its note', () => fs.existsSync(note));
        const { pid, env: given } = noteOf(note);
        const port = Number(given.MABEL_PORT);
        await until('the daemon to listen', () => isListening(port));
        const home = given.HOME ?? '';
        const homeWasThere = home !== '' && fs.existsSync(home);
        run.tool.kill(signal);
        const code = await run.ended;
        const daemonLeft = await stillRunning(pid);
        return {
            homeWasThere,
            code,
            daemonLeft,
            homeLeft: fs.existsSync(home),
            portLeft: await isListening(port),
        };
    } finally {
        run.stop();
    }
}

/* whether `pid` still runs once it has had time to end: false as soon as it is gone */
async function stillRunning(pid: number) {
    const startedAt = Date.now();
    while (isRunning(pid) && Date.now() - startedAt < GONE_MS)
        await new Promise(resolve => setTimeout(resolve, 50));
    return isRunning(pid);
}

const nothingLeft = (signal: (typeof SIGNALS)[number]) => ({
    homeWasThere: true,
    code: EXIT_CODES[signal],
    daemonLeft: false,
    homeLeft: false,
    portLeft: false,
});

describe('killed tools leave no daemon, port or temporary home', () => {
    it.each(SIGNALS)('DEMO-86: the game parts of ui:demo, killed with %s', async signal => {
        const { root, note } = standInRoot();
        const port = await portPicker()();
        const left = await killedTool({
            signal,
            script: path.join(FIXTURES, 'killed-tools', 'every-game-tool.mjs'),
            args: [root, String(port)],
            env: {},
            note,
        });
        expect(left).toEqual(nothingLeft(signal));
    });

    it.each(SIGNALS)('DEMO-87: yarn demo (the session), killed with %s', async signal => {
        const { root, note } = standInRoot();
        const tools = path.join(root, 'tools');
        fs.mkdirSync(tools);
        for (const file of fs.readdirSync(path.join(ROOT, 'tools')))
            if (file.endsWith('.mjs'))
                fs.copyFileSync(path.join(ROOT, 'tools', file), path.join(tools, file));
        const port = await portPicker()();
        const left = await killedTool({
            signal,
            script: path.join(tools, 'demo-session.mjs'),
            args: ['no-such-game'],
            env: { MABEL_PORT: String(port) },
            note,
        });
        expect(left).toEqual(nothingLeft(signal));
    });

    it.each(SIGNALS)('DEMO-88: the daemon measuring tool, killed with %s', async signal => {
        const { root, note } = standInRoot();
        const left = await killedTool({
            signal,
            script: path.join(ROOT, 'tools', 'measure-daemon.mjs'),
            args: ['--plugins', 'none', '--bundle', path.join(root, 'dist', 'mabel-demo.mjs')],
            env: {},
            note,
        });
        expect(left).toEqual(nothingLeft(signal));
    });
});
