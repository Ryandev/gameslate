import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { portPicker } from '../tools/demo-daemon.mjs';
import { EXIT_CODES } from '../tools/stop-on-signals.mjs';
import {
    isListening,
    endedWithin,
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

/* the repo's tools in the made-up root, so that a script there finds its stand-in bundle beside it */
function copiedTools(root: string) {
    const tools = path.join(root, 'tools');
    fs.mkdirSync(tools);
    for (const file of fs.readdirSync(path.join(ROOT, 'tools')))
        if (file.endsWith('.mjs'))
            fs.copyFileSync(path.join(ROOT, 'tools', file), path.join(tools, file));
    return tools;
}

/* runs a tool until its daemon is up, kills it with `signal`, and says what is left of it */
async function killedTool({
    signal,
    script,
    args,
    env,
    note,
    ready = [],
    times = 1,
}: {
    signal: (typeof SIGNALS)[number];
    script: string;
    args: string[];
    env: Record<string, string>;
    note: string;
    /** files the tool writes once it is ready to be killed, as a browser open */
    ready?: string[];
    /** how many times the signal is sent, 200 ms apart */
    times?: number;
}) {
    const run = startTool(script, args, { ...env, STAND_IN_NOTE: note });
    try {
        await until('the daemon to write its note', () => fs.existsSync(note));
        for (const file of ready) await until(`${file} to be written`, () => fs.existsSync(file));
        const { pid, env: given } = noteOf(note);
        const port = Number(given.MABEL_PORT);
        await until('the daemon to listen', () => isListening(port));
        const home = given.HOME ?? '';
        const homeWasThere = home !== '' && fs.existsSync(home);
        for (let sent = 0; sent < times; sent++) {
            if (sent > 0) await new Promise(resolve => setTimeout(resolve, 200));
            run.tool.kill(signal);
        }
        const code = await endedWithin(run.ended);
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
        const tools = copiedTools(root);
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

    it('DEMO-90: a game part of ui:demo stops its session, daemon and home when killed with SIGTERM', async () => {
        const { root, note } = standInRoot();
        copiedTools(root);
        const port = await portPicker()();
        const left = await killedTool({
            signal: 'SIGTERM',
            script: path.join(FIXTURES, 'killed-tools', 'part-tool.mjs'),
            args: [root, String(port)],
            env: {},
            note,
        });
        expect(left).toEqual(nothingLeft('SIGTERM'));
    });

    it('DEMO-91: Ctrl-C with a real Chromium open still stops the daemon and removes its home first', async () => {
        const { root, note } = standInRoot();
        const opened = path.join(root, 'browser-open');
        const port = await portPicker()();
        const left = await killedTool({
            signal: 'SIGINT',
            script: path.join(FIXTURES, 'killed-tools', 'browser-tool.mjs'),
            args: [root, String(port), opened],
            env: {},
            note,
            ready: [opened],
        });
        expect(left).toEqual(nothingLeft('SIGINT'));
    });

    it('DEMO-89: a second signal ends a tool whose daemon will not stop, by killing that daemon', async () => {
        const { root, note } = standInRoot();
        const port = await portPicker()();
        const left = await killedTool({
            signal: 'SIGINT',
            script: path.join(FIXTURES, 'killed-tools', 'every-game-tool.mjs'),
            args: [root, String(port)],
            env: { STAND_IN_DEAF: '1' },
            note,
            times: 2,
        });
        expect(left).toEqual(nothingLeft('SIGINT'));
    });

    it.each(SIGNALS)(
        'DEMO-93: measure-daemon --each-plugin, killed in the middle of a run with %s',
        async signal => {
            const { root, note } = standInRoot();
            const tools = copiedTools(root);
            const left = await killedTool({
                signal,
                script: path.join(tools, 'measure-daemon.mjs'),
                args: ['--each-plugin', '--bundle', path.join(root, 'dist', 'mabel-demo.mjs')],
                env: {},
                note,
            });
            expect(left).toEqual(nothingLeft(signal));
        },
    );

    it.each(SIGNALS)(
        'DEMO-94: yarn demo, killed the moment its temporary home exists, with %s',
        async signal => {
            const { root, note } = standInRoot();
            const tools = copiedTools(root);
            const tmp = madeFolder();
            const port = String(await portPicker()());
            /* the signal is sent from the watch's own callback: the tool has made nothing but the folder */
            let sent = false;
            const watching = fs.watch(tmp, () => {
                /* macOS reports the folder's own making late: send only once something is in it */
                if (sent || fs.readdirSync(tmp).length === 0) return;
                run.tool.kill(signal);
                sent = true;
            });
            const run = startTool(path.join(tools, 'demo-session.mjs'), ['no-such-game'], {
                STAND_IN_NOTE: note,
                TMPDIR: tmp,
                MABEL_PORT: port,
            });
            try {
                await until('the signal to be sent', () => sent);
                expect(await endedWithin(run.ended)).toBe(EXIT_CODES[signal]);
                expect(fs.readdirSync(tmp)).toEqual([]);
                if (fs.existsSync(note)) {
                    const { pid } = noteOf(note);
                    await until('the daemon to end', () => !isRunning(pid));
                }
            } finally {
                watching.close();
                run.stop();
            }
        },
    );
});
