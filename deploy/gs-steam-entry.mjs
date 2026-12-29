#!/usr/bin/env node
/*
 * Puts GameSlate's entry in Steam's own list of non-Steam games, and takes it out
 * (docs/specs/steam-entry.md, STEAMENTRY-07). That file, shortcuts.vdf, holds every other game the
 * player added, so: it is changed only while Steam is closed (Steam writes it whole when it
 * closes), copied first, spliced rather than rewritten, checked, and moved into place in one step.
 * A file this can't read to its last byte is left alone.
 * Its pictures (STEAMENTRY-23) are copies in Steam's `grid` folder beside that file, which Steam reads
 * by name. A record of ours holds the sha256 of each one written, so a picture the player put there
 * is never replaced or removed.
 *   gs-steam-entry.mjs <verb> <command> <name> <pictures' folder> <record of the pictures>
 *     check|add|remove          the entry in Steam's list, and its pictures
 *     picture|picture-chimera   only the pictures: of the entry in the list, or of ChimeraOS's to come
 *     unpicture                 only the pictures, taken out
 * Exit 0: done (check: it can be added); 1: refused, the reason said; 3 (check): nothing to offer.
 */
import { createHash } from 'node:crypto';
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
    /* skips a map's fields, handing each string and 32-bit number to `onField` */
    const skipMap = onField => {
        for (;;) {
            const type = byte();
            if (type === MAP_END) return;
            const key = text();
            const size = FIXED_BYTES.get(type);
            if (type === MAP) skipMap(() => undefined);
            else if (type === STRING) onField(key, text());
            else if (size !== undefined) {
                /* past the end, the next byte() says so */
                if (type === INT32 && at + size <= buf.length) onField(key, buf.readUInt32LE(at));
                at += size;
            } else throw unreadable(`a value of an unknown kind, ${type}`);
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
        let appid = null;
        skipMap((name, value) => {
            if (name.toLowerCase() === 'exe') exe = String(value);
            if (name.toLowerCase() === 'appid' && typeof value === 'number') appid = value;
        });
        entries.push({ key, exe, appid, body: buf.subarray(from, at) });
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

/** The names Steam looks for the pictures of the entry numbered `id` by, as ChimeraOS's shortcuts.py
 * has them; the long one is the old Big Picture's. */
function gridNames(id) {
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

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
/* Steam keeps other things there under the same names: `<id>.json` is where a logo was moved to */
const PICTURE = /\.(png|jpe?g|webp|gif|tga|bmp)$/i;
const stem = file => path.parse(file).name;

const isRecord = value =>
    typeof value === 'object' &&
    value !== null &&
    Object.values(value).every(
        files =>
            typeof files === 'object' &&
            files !== null &&
            Object.values(files).every(Array.isArray),
    );

/* what was written where: { grid folder: { file: [sha256, …] } } */
function readRecord(file) {
    const bytes = readOrNull(file);
    if (bytes === null) return {};
    let record = null;
    try {
        record = JSON.parse(bytes.toString('utf8'));
    } catch {
        /* Recovered: text that isn't JSON is refused below, as any other damage is */
    }
    if (!isRecord(record)) throw new Error(`${file}, the record of them, is damaged`);
    return record;
}

/* A record that can't be read is named once and moved aside, then every run goes on as with a lost
 * one (STEAMENTRY-25): left in place it would refuse every later run. */
export function setAsideDamagedRecord(file, say) {
    try {
        readRecord(file);
    } catch (e) {
        /* Reported: said on the run's own output, and the damaged file is kept beside it to look at */
        say(e instanceof Error ? e.message : String(e));
        /* straight over an older one: the rename replaces it in one step, so a rename that fails leaves the
         * older file where it was, and one that works loses only what a newer damage replaces */
        fs.renameSync(file, `${file}.damaged`);
    }
}

/* the record with `files` for this folder, written only when that changes it */
function saveRecord(file, record, grid, files) {
    const { [grid]: before, ...others } = record;
    if (JSON.stringify(before ?? {}) === JSON.stringify(files)) return;
    const after = Object.keys(files).length > 0 ? { ...others, [grid]: files } : others;
    writeWhole(file, Buffer.from(`${JSON.stringify(after, null, 2)}\n`), 0o600);
}

/* the names Steam looks for by an entry's number (gridNames): a file by one of these holding the
 * bytes of a picture we ship is ours even with no record of it (STEAMENTRY-24) */
const OUR_NAME = /^\d+(p|_hero|_logo)?\.png$/;

/* the sha256 of each picture present in `art`: what this version ships */
function shippedHashes(art) {
    const found = new Set();
    for (const name of fs.existsSync(art) ? fs.readdirSync(art) : [])
        if (name.endsWith('.png')) found.add(sha256(fs.readFileSync(path.join(art, name))));
    return found;
}

/* a file whose bytes are those we wrote or ship now, or a link an earlier version made into `art` */
function isOurPicture(file, written, { art, shipped }) {
    const stat = fs.lstatSync(file);
    if (stat.isSymbolicLink()) return path.dirname(fs.readlinkSync(file)) === art;
    if (!stat.isFile()) return false;
    const hash = sha256(fs.readFileSync(file));
    return (
        (written !== undefined && written.includes(hash)) ||
        (OUR_NAME.test(path.basename(file)) && shipped.has(hash))
    );
}

/**
 * Makes our pictures in one `grid` folder exactly `wanted` (file name → bytes): new ones written,
 * ours that aren't wanted taken out, and any the player put there left, ours under that name with it.
 */
function setPictures(grid, wanted, { art, recordFile }) {
    const record = readRecord(recordFile);
    const written = record[grid] ?? {};
    const there = fs.existsSync(grid) ? fs.readdirSync(grid) : [];
    const shipped = shippedHashes(art);
    const ours = there.filter(name =>
        isOurPicture(path.join(grid, name), written[name], { art, shipped }),
    );
    const theirs = there.filter(name => !ours.includes(name) && PICTURE.test(name)).map(stem);
    const due = [...wanted].filter(([name]) => !theirs.includes(stem(name)));
    const noted = due.map(([name, bytes]) => [
        name,
        [...new Set([...(written[name] ?? []), sha256(bytes)])],
    ]);
    /* noted first, beside what was there: a run cut short leaves no picture taken for the player's */
    saveRecord(recordFile, record, grid, { ...written, ...Object.fromEntries(noted) });
    if (due.length > 0) fs.mkdirSync(grid, { recursive: true });
    /* moved into place, so a link of ours is replaced and never written through */
    for (const [name, bytes] of due) writeWhole(path.join(grid, name), bytes, 0o644);
    for (const name of ours)
        if (!due.some(([kept]) => kept === name)) fs.unlinkSync(path.join(grid, name));
    saveRecord(recordFile, readRecord(recordFile), grid, Object.fromEntries(noted));
}

/* the numbers Steam's list has for our entry: they stay when its name changes */
function numbersInList(listFile, command) {
    const { entries } = scanShortcuts(readOrNull(realFile(listFile)) ?? EMPTY);
    return entries.filter(isOurs(command)).map(({ appid }) => {
        if (!appid) throw new Error("Steam's list has no number for the entry");
        return appid;
    });
}

/* Every account's pictures. They are an extra: one that can't be done is said, and neither stops
 * another account's nor fails the run. Steam only reads them, so it may be open. */
function pictureAll(files, numbersOf, { name, art, recordFile, say }) {
    for (const file of files) {
        try {
            const wanted = numbersOf(file).flatMap(id =>
                gridNames(id).map(([to, kind]) => [
                    to,
                    fs.readFileSync(path.join(art, `${kind}.png`)),
                ]),
            );
            setPictures(gridOf(file), new Map(wanted), { art, recordFile });
        } catch (e) {
            /* Recovered: the entry works without its pictures; the reason is said */
            const account = path.basename(path.dirname(path.dirname(file)));
            say(
                `${name}'s pictures were left as they are for the Steam account ${account}: ${e instanceof Error ? e.message : String(e)}`,
            );
        }
    }
}

const NOTHING_TO_OFFER = 3;
const VERBS = ['check', 'add', 'remove', 'picture', 'picture-chimera', 'unpicture'];

/** The command: says what it did through `say`, and returns the exit status. */
export function run([verb, command, name, art, recordFile], { home, procRoot, uid, say }) {
    if (!VERBS.includes(verb) || !command || !name || !art || !recordFile)
        throw new Error(
            `usage: gs-steam-entry.mjs ${VERBS.join('|')} <command> <name> <pictures' folder> <record of the pictures>`,
        );
    const files = shortcutFiles(home);
    const picture = numbersOf => {
        try {
            setAsideDamagedRecord(recordFile, say);
        } catch (e) {
            /* Recovered: pictures are an extra and never fail the run; a record that can't be moved aside
             * (or read) leaves every account's pictures as they are, and the reason is said */
            say(
                `${name}'s pictures were left as they are: ${e instanceof Error ? e.message : String(e)}`,
            );
            return;
        }
        pictureAll(files, numbersOf, { name, art, recordFile, say });
    };
    const numbers = {
        add: file => numbersInList(file, command),
        remove: () => [],
        picture: file => numbersInList(file, command),
        /* ChimeraOS adds the entry at Steam's next start, under the number it works out itself */
        'picture-chimera': () => [steamId(`"${command}"`, name)],
        unpicture: () => [],
    };
    if (verb.includes('picture')) {
        picture(numbers[verb]);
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
        picture(numbers[verb]);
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
    picture(numbers[verb]);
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
