#!/usr/bin/env node
/*
 * Steam's non-Steam shortcuts, read from its binary shortcuts.vdf, for gs-game on the PC (run
 * with Mabel's own Node). Its own file so the parsing has tests (tests/gs-shortcuts.test.ts).
 *   gs-shortcuts.mjs list             app id, name, Steam game id (tab separated), one per line;
 *                                     `headless-only` in place of the game id for one of ours
 *   gs-shortcuts.mjs command <appid>  the shortcut's start folder, then its shell command line
 * Beside Steam's, games of ours that Steam has no shortcut for, which only `gs-game headless` can
 * start: ~/.local/share/mabel-dev/headless-games.json, a list of
 * { appId, name, exe, startDir, launchOptions } (docs/emulator-driving.md).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/* binary VDF value types */
const MAP = 0x00;
const STRING = 0x01;
const INT32 = 0x02;
const FLOAT32 = 0x03;
const UINT64 = 0x07;
const MAP_END = 0x08;

/** Parses a binary VDF into nested objects; throws on a type it doesn't know or a cut-off file. */
export function parseBinaryVdf(buf) {
    let at = 0;
    const need = bytes => {
        if (at + bytes > buf.length) throw new Error(`shortcuts.vdf ends early at byte ${at}`);
    };
    const cstring = () => {
        const end = buf.indexOf(0, at);
        if (end < 0) throw new Error(`shortcuts.vdf: unterminated string at byte ${at}`);
        const text = buf.toString('utf8', at, end);
        at = end + 1;
        return text;
    };
    const map = () => {
        const out = {};
        for (;;) {
            need(1);
            const type = buf[at++];
            if (type === MAP_END) return out;
            const key = cstring();
            if (type === MAP) out[key] = map();
            else if (type === STRING) out[key] = cstring();
            else if (type === INT32 || type === FLOAT32) {
                need(4);
                out[key] = type === INT32 ? buf.readUInt32LE(at) : buf.readFloatLE(at);
                at += 4;
            } else if (type === UINT64) {
                need(8);
                out[key] = buf.readBigUInt64LE(at);
                at += 8;
            } else throw new Error(`shortcuts.vdf: unknown value type ${type} at byte ${at - 1}`);
        }
    };
    return map();
}

/* Steam writes some keys in different cases across versions (appid/AppId, exe/Exe) */
function field(entry, name) {
    const key = Object.keys(entry).find(k => k.toLowerCase() === name.toLowerCase());
    return key === undefined ? undefined : entry[key];
}

function text(entry, name) {
    const value = field(entry, name);
    return typeof value === 'string' ? value : '';
}

/** The shortcuts in a shortcuts.vdf's bytes. */
export function readShortcuts(buf) {
    const root = field(parseBinaryVdf(buf), 'shortcuts');
    if (root === undefined || typeof root !== 'object') {
        throw new Error('shortcuts.vdf has no "shortcuts" map');
    }
    return Object.values(root).map(entry => {
        const appId = field(entry, 'appid');
        if (typeof appId !== 'number') throw new Error('a shortcut has no appid');
        return {
            appId,
            name: text(entry, 'AppName'),
            exe: text(entry, 'Exe'),
            startDir: text(entry, 'StartDir'),
            launchOptions: text(entry, 'LaunchOptions'),
        };
    });
}

/** Steam's 64-bit game id for a shortcut, the one steam://rungameid/ takes. */
export function shortcutGameId(appId) {
    return ((BigInt(appId) << 32n) | 0x02000000n).toString();
}

const unquote = s => s.replace(/^"(.*)"$/, '$1');

/**
 * The shortcut's start folder and the shell command Steam would run for it: the exe (quoted, as
 * Steam stores it) with the launch options after it, or in place of `%command%` when they name
 * it. The launch options stay shell text, as Steam runs them.
 */
export function shortcutCommand(shortcut) {
    const exe = /^".*"$/.test(shortcut.exe) ? shortcut.exe : `"${shortcut.exe}"`;
    const options = shortcut.launchOptions.trim();
    const command = options.includes('%command%')
        ? options.replaceAll('%command%', exe)
        : `${exe} ${options}`.trim();
    const cwd = unquote(shortcut.startDir);
    if (/[\n\r]/.test(command) || /[\n\r]/.test(cwd)) {
        throw new Error(`shortcut ${shortcut.appId}'s command spans lines`);
    }
    return { cwd, command };
}

/* undefined when Steam has no list on this PC */
function steamShortcuts(userdata) {
    const files = fs.existsSync(userdata)
        ? fs
              .readdirSync(userdata)
              .map(user => path.join(userdata, user, 'config/shortcuts.vdf'))
              .filter(f => fs.existsSync(f))
        : [];
    return files.length === 0 ? undefined : files.flatMap(f => readShortcuts(fs.readFileSync(f)));
}

/* What each field of a game of ours must be: the words for it, and the check. By hand, for plain
 * node has no zod. Paths are whole, since the shell command quotes them and `~` would stay as is. */
const HEADLESS_GAME_FIELDS = {
    appId: [
        'a whole number from 1 to 4294967295',
        v => Number.isInteger(v) && v > 0 && v < 2 ** 32,
    ],
    name: [
        'text on one line with no tab',
        v => typeof v === 'string' && v.trim() !== '' && !/[\t\n\r]/.test(v),
    ],
    exe: ['a full path', v => typeof v === 'string' && path.isAbsolute(v)],
    startDir: ['a full path', v => typeof v === 'string' && path.isAbsolute(v)],
    launchOptions: ['text ("" for none)', v => typeof v === 'string'],
};

/* what is wrong with one entry of the file, or undefined */
function headlessGameFault(entry) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
        return "isn't an object";
    }
    const unknown = Object.keys(entry).find(k => !Object.hasOwn(HEADLESS_GAME_FIELDS, k));
    if (unknown !== undefined) return `has a field nothing reads: ${unknown}`;
    for (const [name, [what, holds]] of Object.entries(HEADLESS_GAME_FIELDS)) {
        if (!holds(entry[name])) return `needs ${name} to be ${what}`;
    }
    return undefined;
}

/* gs-game finds a game by its name in any case */
const sameName = (a, b) => a.name.toLowerCase() === b.name.toLowerCase();

/* the games of ours; undefined when there is no such file */
function headlessGames(file, steam) {
    if (!fs.existsSync(file)) return undefined;
    let games;
    try {
        games = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
        throw new Error(`${file} can't be read as JSON: ${e.message}`, { cause: e });
    }
    if (!Array.isArray(games)) throw new Error(`${file} isn't a list of games`);
    games.forEach((game, i) => {
        const fault = headlessGameFault(game);
        if (fault !== undefined) throw new Error(`${file}: entry ${i + 1} ${fault}`);
        for (const [others, where] of [
            [steam, "is in Steam's list too"],
            [games.slice(0, i), 'is there twice'],
        ]) {
            if (others.some(o => o.appId === game.appId)) {
                throw new Error(`${file}: app id ${game.appId} (${game.name}) ${where}`);
            }
            if (others.some(o => sameName(o, game))) {
                throw new Error(`${file}: the name "${game.name}" ${where}`);
            }
        }
    });
    return games;
}

/* Steam's shortcuts and the games of ours, apart */
function allShortcuts(home) {
    const userdata = path.join(home, '.local/share/Steam/userdata');
    const steam = steamShortcuts(userdata);
    const ours = headlessGames(
        path.join(home, '.local/share/mabel-dev/headless-games.json'),
        steam ?? [],
    );
    if (steam === undefined && ours === undefined) {
        throw new Error(`no shortcuts.vdf under ${userdata}`);
    }
    return { steam: steam ?? [], ours: ours ?? [] };
}

/** The CLI: returns its output, or throws with the reason it can't. */
export function runCli(args, home) {
    const [verb, id] = args;
    const { steam, ours } = allShortcuts(home);
    if (verb === 'list') {
        return [
            ...steam.map(s => `${s.appId}\t${s.name}\t${shortcutGameId(s.appId)}\n`),
            ...ours.map(s => `${s.appId}\t${s.name}\theadless-only\n`),
        ].join('');
    }
    if (verb === 'command' && id !== undefined) {
        const found = [...steam, ...ours].filter(s => String(s.appId) === id);
        if (found.length !== 1) throw new Error(`${found.length} shortcuts have app id ${id}`);
        const { cwd, command } = shortcutCommand(found[0]);
        return `${cwd}\n${command}\n`;
    }
    throw new Error('usage: gs-shortcuts.mjs list | command <appid>');
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        process.stdout.write(runCli(process.argv.slice(2), os.homedir()));
    } catch (e) {
        process.stderr.write(`gs-shortcuts: ${e instanceof Error ? e.message : String(e)}\n`);
        process.exit(1);
    }
}
