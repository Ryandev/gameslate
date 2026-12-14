#!/usr/bin/env node
/*
 * Steam's non-Steam shortcuts, read from its binary shortcuts.vdf, for gs-game on the PC (run
 * with GameSlate's own Node). Its own file so the parsing has tests (tests/gs-shortcuts.test.ts).
 *   gs-shortcuts.mjs list             app id, name, Steam game id (tab separated), one per line
 *   gs-shortcuts.mjs command <appid>  the shortcut's start folder, then its shell command line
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

function allShortcuts(home) {
    const userdata = path.join(home, '.local/share/Steam/userdata');
    const files = fs.existsSync(userdata)
        ? fs
              .readdirSync(userdata)
              .map(user => path.join(userdata, user, 'config/shortcuts.vdf'))
              .filter(f => fs.existsSync(f))
        : [];
    if (files.length === 0) throw new Error(`no shortcuts.vdf under ${userdata}`);
    return files.flatMap(f => readShortcuts(fs.readFileSync(f)));
}

/** The CLI: returns its output, or throws with the reason it can't. */
export function runCli(args, home) {
    const [verb, id] = args;
    const shortcuts = allShortcuts(home);
    if (verb === 'list') {
        return shortcuts.map(s => `${s.appId}\t${s.name}\t${shortcutGameId(s.appId)}\n`).join('');
    }
    if (verb === 'command' && id !== undefined) {
        const found = shortcuts.filter(s => String(s.appId) === id);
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
