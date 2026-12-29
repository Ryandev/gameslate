#!/usr/bin/env node
/*
 * Puts GameSlate's entry in Steam's own list of non-Steam games, and takes it out
 * (docs/specs/steam-entry.md, STEAMENTRY-07). That file, shortcuts.vdf, holds every other game the
 * player added, so: it is changed only while Steam is closed (Steam writes it whole when it
 * closes), copied first, spliced rather than rewritten, checked, and moved into place in one step.
 * A file this can't read to its last byte is left alone.
 * Its pictures (STEAMENTRY-23) are links in Steam's `grid` folder beside that file, which Steam reads
 * by name: a link of ours is known by where it leads, and nothing else there is touched.
 *   gs-steam-entry.mjs check|add|remove|unpicture <command> <name> <pictures' folder>
 * Exit 0: done (check: it can be added); 1: refused, the reason said; 3 (check): nothing to offer.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

/* binary VDF value types; the number is a fixed value's size in bytes */
const MAP = 0x00;
const STRING = 0x01;
const INT32 = 0x02;
const MAP_END = 0x08;
const FIXED_BYTES = new Map([
    [INT32, 4],
    [0x03, 4],
    [0x07, 8],
]);

const unreadable = why => new Error(`Steam's list of games can't be read (${why})`);

/**
 * The entries of a shortcuts.vdf as byte ranges: `body` is what follows an entry's own key, so an
 * entry can be moved without its bytes being understood or changed. Throws on anything but one
 * `shortcuts` map that ends where the file does.
 */
export function scanShortcuts(buf) {
    let at = 0;
    const byte = () => {
        if (at >= buf.length) throw unreadable('it ends early');
        return buf[at++];
    };
    const text = () => {
        const end = buf.indexOf(0, at);
        if (end < 0) throw unreadable('it ends early');
        const value = buf.toString('utf8', at, end);
        at = end + 1;
        return value;
    };
    /* skips a map's fields, handing each string field to `onText` */
    const skipMap = onText => {
        for (;;) {
            const type = byte();
            if (type === MAP_END) return;
            const key = text();
            const size = FIXED_BYTES.get(type);
            if (type === MAP) skipMap(() => undefined);
            else if (type === STRING) onText(key, text());
            else if (size !== undefined) at += size; /* past the end, the next byte() says so */
            else throw unreadable(`a value of an unknown kind, ${type}`);
        }
    };
    if (byte() !== MAP || text().toLowerCase() !== 'shortcuts')
        throw unreadable('it has no list of shortcuts');
    const head = at;
    const entries = [];
    for (;;) {
        const type = byte();
        if (type === MAP_END) break;
        if (type !== MAP) throw unreadable("something in it isn't a shortcut");
        const key = text();
        const from = at;
        let exe = '';
        skipMap((name, value) => {
            if (name.toLowerCase() === 'exe') exe = value;
        });
        entries.push({ key, exe, body: buf.subarray(from, at) });
    }
    if (byte() !== MAP_END || at !== buf.length) throw unreadable('it goes on past its end');
    return { head: buf.subarray(0, head), entries };
}

const cstring = value => Buffer.from(`${value}\0`, 'utf8');
const field = (type, key, value) => Buffer.concat([Buffer.from([type]), cstring(key), value]);
const string = (key, value) => field(STRING, key, cstring(value));
const int = (key, value) => {
    const bytes = Buffer.alloc(4);
    bytes.writeUInt32LE(value);
    return field(INT32, key, bytes);
};

/* Steam's own way to number a non-Steam game: its Exe as written, quotes and all, and its name */
const steamId = (exe, name) => (zlib.crc32(exe + name) | 0x80000000) >>> 0;

/** The names Steam looks for an entry's pictures by, as ChimeraOS's shortcuts.py works them out; the
 * long one is the old Big Picture's. */
export function gridNames(command, name) {
    const id = steamId(`"${command}"`, name);
    const bigPicture = (BigInt(id) << 32n) | 0x02000000n;
    return [
        [`${bigPicture}.png`, 'banner'],
        [`${id}.png`, 'banner'],
        [`${id}p.png`, 'poster'],
        [`${id}_hero.png`, 'background'],
        [`${id}_logo.png`, 'logo'],
    ];
}

/** One entry's bytes after its key, with the fields Steam itself writes. */
export function entryBody({ command, name, home, art }) {
    if (/["\0\n]/.test(command + home + art))
        throw new Error("a folder with a quote or a line break in its name can't be put in Steam");
    const exe = `"${command}"`;
    return Buffer.concat([
        int('appid', steamId(exe, name)),
        string('AppName', name),
        string('Exe', exe),
        string('StartDir', `"${home}"`),
        string('icon', path.join(art, 'icon.png')),
        string('ShortcutPath', ''),
        string('LaunchOptions', ''),
        int('IsHidden', 0),
        int('AllowDesktopConfig', 1),
        int('AllowOverlay', 1),
        int('OpenVR', 0),
        int('Devkit', 0),
        string('DevkitGameID', ''),
        int('DevkitOverrideAppID', 0),
        int('LastPlayTime', 0),
        string('FlatpakAppID', ''),
        field(MAP, 'tags', Buffer.from([MAP_END])),
        Buffer.from([MAP_END]),
    ]);
}

const EMPTY = Buffer.concat([
    field(MAP, 'shortcuts', Buffer.from([MAP_END])),
    Buffer.from([MAP_END]),
]);

/* the entry is known by its command, a file only GameSlate puts there: a player can rename an entry
 * in Steam, and the app's own name can change */
const isOurs = command => entry => entry.exe.replace(/^"(.*)"$/, '$1') === command;

/* Steam numbers its entries 0, 1, 2 …, so the ones after a removed entry move up a number; the
 * entry itself stays as it was, byte for byte */
function joinShortcuts(head, bodies) {
    return Buffer.concat([
        head,
        ...bodies.flatMap((body, i) => [Buffer.from([MAP]), cstring(String(i)), body]),
        Buffer.from([MAP_END, MAP_END]),
    ]);
}

/** The file with the entry added at its end, or null when it is there already. */
export function withEntry(buf, entry) {
    const { head, entries } = scanShortcuts(buf);
    if (entries.some(isOurs(entry.command))) return null;
    return joinShortcuts(head, [...entries.map(e => e.body), entryBody(entry)]);
}

/** The file without the entry, or null when it isn't there. */
export function withoutEntry(buf, command) {
    const { head, entries } = scanShortcuts(buf);
    const others = entries.filter(e => !isOurs(command)(e));
    if (others.length === entries.length) return null;
    return joinShortcuts(
        head,
        others.map(e => e.body),
    );
}

/** Throws unless every entry but ours has the same bytes, in the same order, in both files. */
export function checkOthersKept(before, after, command) {
    const others = buf =>
        scanShortcuts(buf)
            .entries.filter(e => !isOurs(command)(e))
            .map(e => e.body);
    const [was, is] = [others(before), others(after)];
    if (was.length !== is.length || !was.every((body, i) => body.equals(is[i])))
        throw new Error("the new list wouldn't keep every other game");
}

/** Whether this user's Steam runs, its window or only its updater: it writes the file at its end. */
export function steamRuns(procRoot, uid) {
    return fs.readdirSync(procRoot).some(pid => {
        if (!/^\d+$/.test(pid)) return false;
        try {
            const dir = path.join(procRoot, pid);
            if (fs.statSync(dir).uid !== uid) return false;
            const name = fs.readFileSync(path.join(dir, 'comm'), 'utf8').trim();
            return /^steam(\.sh|webhelper)?$/.test(name);
        } catch (e) {
            /* Recovered: a process that ended while it was looked at isn't running */
            if (e.code === 'ENOENT' || e.code === 'ESRCH') return false;
            throw e;
        }
    });
}

/* where a Steam that isn't a Flatpak keeps its files (the sdk's STEAM_INSTALLS_IN_HOME has the same) */
const STEAM_FOLDERS = [
    '.local/share/Steam',
    '.steam/steam',
    '.steam/root',
    '.steam/debian-installation',
];
const FLATPAK_STEAM = '.var/app/com.valvesoftware.Steam';

/** The shortcuts.vdf of each account that has signed in to Steam here; the file may not exist yet. */
export function shortcutFiles(home) {
    const found = new Set();
    for (const folder of STEAM_FOLDERS) {
        const userdata = path.join(home, folder, 'userdata');
        if (!fs.existsSync(userdata)) continue;
        for (const user of fs.readdirSync(userdata)) {
            const config = path.join(userdata, user, 'config');
            /* account 0 is Steam's own, before anyone signs in */
            if (!/^[1-9]\d*$/.test(user) || !fs.existsSync(config)) continue;
            found.add(path.join(fs.realpathSync(config), 'shortcuts.vdf'));
        }
    }
    return [...found];
}

const readOrNull = file => {
    try {
        return fs.readFileSync(file);
    } catch (e) {
        /* Recovered: an account with no non-Steam game has no file yet */
        if (e.code === 'ENOENT') return null;
        throw e;
    }
};

/* the bytes on the disk before the name points at them, so a power cut leaves the old or the new */
function writeWhole(file, bytes, mode) {
    const beside = `${file}.gameslate-new`;
    fs.rmSync(beside, { force: true });
    const fd = fs.openSync(beside, 'wx', mode);
    try {
        fs.writeFileSync(fd, bytes);
        fs.fchmodSync(fd, mode);
        fs.fsyncSync(fd);
    } finally {
        fs.closeSync(fd);
    }
    fs.renameSync(beside, file);
}

/* the file to read and replace: a link stays a link. One that points at nothing (a drive that isn't
 * there) hides a list that may come back, so it isn't taken for no list */
function realFile(link) {
    const isLink = fs.lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink() === true;
    if (!isLink) return link;
    if (!fs.existsSync(link)) throw unreadable('it is a link to a file that is not there');
    return fs.realpathSync(link);
}

/** Changes one shortcuts.vdf with `change` (its bytes → the new bytes, or null for no change). */
export function changeFile(link, change, { command, assertSteamClosed }) {
    const file = realFile(link);
    const before = readOrNull(file);
    const after = change(before ?? EMPTY);
    if (after === null) return false;
    checkOthersKept(before ?? EMPTY, after, command);
    const mode = before === null ? 0o644 : fs.statSync(file).mode & 0o777;
    if (before !== null) writeWhole(`${file}.gameslate-backup`, before, mode);
    /* asked again at the last moment: Steam may have started, or closed and written, meanwhile */
    assertSteamClosed();
    const now = readOrNull(file);
    if (before === null ? now !== null : now === null || !now.equals(before))
        throw new Error(
            "Steam's list of games changed while this ran, so it was left alone: run it again",
        );
    writeWhole(file, after, mode);
    return true;
}

const gridOf = listFile => path.join(path.dirname(listFile), 'grid');

/** Takes our pictures out of a `grid` folder: the links that lead into `art`, whatever their names
 * (the entry may have had another name); a picture the player chose is a file, or leads elsewhere. */
export function unlinkPictures(grid, art) {
    if (!fs.existsSync(grid)) return;
    for (const name of fs.readdirSync(grid)) {
        const file = path.join(grid, name);
        const ours =
            fs.lstatSync(file).isSymbolicLink() && path.dirname(fs.readlinkSync(file)) === art;
        if (ours) fs.unlinkSync(file);
    }
}

/** Puts our pictures in a `grid` folder, but where the player has one of their own there. */
export function linkPictures(grid, { command, name, art }) {
    unlinkPictures(grid, art);
    fs.mkdirSync(grid, { recursive: true });
    const taken = new Set(fs.readdirSync(grid).map(file => path.parse(file).name));
    for (const [file, kind] of gridNames(command, name)) {
        if (!taken.has(path.parse(file).name))
            fs.symlinkSync(path.join(art, `${kind}.png`), path.join(grid, file));
    }
}

const NOTHING_TO_OFFER = 3;

/* every account's pictures, after its list: Steam only reads them, so they need no closed Steam */
function picture(verb, files, entry) {
    for (const file of files) {
        if (verb === 'add') linkPictures(gridOf(file), entry);
        else unlinkPictures(gridOf(file), entry.art);
    }
}

/** The command: says what it did through `say`, and returns the exit status. */
export function run([verb, command, name, art], { home, procRoot, uid, say }) {
    if (!['check', 'add', 'remove', 'unpicture'].includes(verb) || !command || !name || !art)
        throw new Error(
            "usage: gs-steam-entry.mjs check|add|remove|unpicture <command> <name> <pictures' folder>",
        );
    const files = shortcutFiles(home);
    if (verb === 'unpicture') {
        for (const file of files) unlinkPictures(gridOf(file), art);
        return 0;
    }
    if (files.length === 0) {
        if (verb === 'check') return NOTHING_TO_OFFER;
        say(
            fs.existsSync(path.join(home, FLATPAK_STEAM))
                ? `Steam here is a Flatpak, which can't open ${name}: nothing was changed.`
                : 'No one has signed in to Steam on this PC: nothing was changed.',
        );
        return verb === 'add' ? 1 : 0;
    }
    const entry = { command, name, home, art };
    const change =
        verb === 'remove' ? buf => withoutEntry(buf, command) : buf => withEntry(buf, entry);
    /* every file read before any is written, so an unreadable one stops the whole run */
    const due = files.filter(file => change(readOrNull(realFile(file)) ?? EMPTY) !== null);
    if (due.length === 0) {
        if (verb === 'check') return NOTHING_TO_OFFER;
        picture(verb, files, entry);
        say(verb === 'add' ? `${name} is in Steam already.` : `${name} isn't in Steam.`);
        return 0;
    }
    const assertSteamClosed = () => {
        if (steamRuns(procRoot, uid))
            throw new Error(
                `Steam is open. Close it, then run: ${command} shortcut ${verb === 'remove' ? 'remove' : 'add'}`,
            );
    };
    assertSteamClosed();
    if (verb === 'check') return 0;
    for (const file of due) changeFile(file, change, { command, assertSteamClosed });
    picture(verb, files, entry);
    say(
        verb === 'add'
            ? `Added ${name} to Steam: it shows when Steam next opens.`
            : `Took ${name} out of Steam.`,
    );
    return 0;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        process.exitCode = run(process.argv.slice(2), {
            home: os.homedir(),
            /* the tests' stand-in for /proc: a real Steam may run where they do */
            procRoot: process.env.GS_STEAM_PROC ?? '/proc',
            uid: os.userInfo().uid,
            say: line => console.log(line),
        });
    } catch (e) {
        /* Recovered: the reason is said and the exit status tells the caller; nothing was replaced */
        console.error(e instanceof Error ? e.message : String(e));
        process.exitCode = 1;
    }
}
