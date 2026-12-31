/*
 * Mabel.exe (docs/specs/windows.md, WINDOWS-27, 28): the pinned Node for Windows made into a
 * single executable application (Node 24's documented route: a blob from
 * `node --experimental-sea-config`, put in the exe as the NODE_SEA_BLOB resource, and the fuse
 * flipped), whose own script runs the bundle beside it (deploy/windows/sea-main.cjs), with its
 * version resource and icon saying Mabel, so Windows' firewall prompt, Task Manager and the
 * tray name Mabel and not "Node.js JavaScript Runtime". resedit writes the resources, the
 * blob's included, in one pass, so no second tool can undo the first. Node's Authenticode
 * signature is dropped: it can't survive a changed file, and this build is unsigned (UPDATES-22).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { REMOVE_AFTER_EXIT } from './remove-after-exit.mjs';

/* loaded on first use, not imported: the release's sign and installer jobs install no packages
 * (a job holding the release key runs nothing from npm), yet run scripts that import this file's
 * neighbours (release-workflow.test.ts) */
const requireHere = createRequire(import.meta.url);
let resEditModule;
const resEdit = () => (resEditModule ??= requireHere('resedit'));

/** The fuse Node looks for, and its last character once a blob is in (Node's SEA docs). */
export const SEA_FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';
/** The resource Node reads the blob from: RT_RCDATA, by this name. */
export const SEA_RESOURCE = 'NODE_SEA_BLOB';
const RT_RCDATA = 10;
/* the launch flags every way of starting Mabel carries (MEMORY-01) */
const NODE_FLAGS = JSON.parse(
    fs.readFileSync(new URL('../deploy/node-flags.json', import.meta.url), 'utf8'),
);
/* Node's own blob config fields; none of the code cache or snapshot: import() needs no code
 * cache, and a blob made on Linux must run on Windows (Node's docs). `execArgv` is the launch
 * flags, which the exe has no command line to carry. */
export const SEA_CONFIG = {
    main: 'sea-main.cjs',
    output: 'sea.blob',
    disableExperimentalSEAWarning: true,
    useSnapshot: false,
    useCodeCache: false,
    execArgv: [`--max-semi-space-size=${NODE_FLAGS.maxSemiSpaceMb}`],
};

/** The four numbers of a version resource, from `x.y.z`. */
export function exeVersion(version) {
    const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
    if (!m) throw new Error(`Mabel.exe: version must be x.y.z, not ${version}`);
    return [Number(m[1]), Number(m[2]), Number(m[3]), 0];
}

/** What Mabel.exe's version resource says (every string Node's own carries, replaced). */
export function exeStrings(version, nodeVersion) {
    return {
        FileDescription: 'Mabel',
        ProductName: 'Mabel',
        CompanyName: 'Mabel',
        InternalName: 'Mabel',
        OriginalFilename: 'Mabel.exe',
        FileVersion: version,
        ProductVersion: version,
        LegalCopyright: 'GNU GPL, version 3 or later (app\\LICENSE)',
        Comments: `Runs on Node.js ${nodeVersion} (its licence: node.LICENSE)`,
    };
}

/** The SEA preparation blob for `mainFile`, made by `node` (it must be the Node the exe is
 * made from, at the same version: Node's docs). Throws with Node's own words when it fails. */
export function seaBlob(node, mainFile) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-sea-'));
    try {
        fs.copyFileSync(mainFile, path.join(dir, SEA_CONFIG.main));
        fs.writeFileSync(path.join(dir, 'sea-config.json'), JSON.stringify(SEA_CONFIG));
        try {
            execFileSync(node, ['--experimental-sea-config', 'sea-config.json'], {
                cwd: dir,
                stdio: ['ignore', 'pipe', 'pipe'],
            });
        } catch (e) {
            throw new Error(`Mabel.exe's blob: ${node} failed: ${String(e.stderr ?? e)}`);
        }
        return fs.readFileSync(path.join(dir, SEA_CONFIG.output));
    } finally {
        fs.rmSync(dir, REMOVE_AFTER_EXIT);
    }
}

/* the only fuse in the file, still unflipped; throws when there's none or more than one */
function fuseAt(bin) {
    const fuse = Buffer.from(`${SEA_FUSE}:0`);
    const at = bin.indexOf(fuse);
    if (at < 0) throw new Error(`Mabel.exe: no unflipped ${SEA_FUSE} (already a SEA?)`);
    if (bin.indexOf(fuse, at + 1) >= 0) throw new Error(`Mabel.exe: ${SEA_FUSE} twice`);
    return at + fuse.length - 1;
}

/** Mabel.exe from Node's `node.exe`: the blob in, the fuse flipped, the version resource
 * and the icon Mabel's, Node's signature dropped. Throws when node.exe has no version
 * resource or icon to replace (not Node's), or no fuse. */
export function seaExe(nodeExe, blob, { version, nodeVersion, icon }) {
    const ResEdit = resEdit();
    const exe = ResEdit.NtExecutable.from(nodeExe, { ignoreCert: true });
    const res = ResEdit.NtExecutableResource.from(exe);
    if (res.entries.some(e => e.type === RT_RCDATA && e.id === SEA_RESOURCE))
        throw new Error(`Mabel.exe: node.exe already holds ${SEA_RESOURCE}`);
    const [info, ...more] = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
    if (info === undefined || more.length > 0)
        throw new Error('Mabel.exe: node.exe must have one version resource');
    const [a, b, c, d] = exeVersion(version);
    const strings = exeStrings(version, nodeVersion);
    const langs = info.getAllLanguagesForStringValues();
    if (langs.length === 0)
        throw new Error("Mabel.exe: node.exe's version resource has no strings");
    for (const lang of langs) {
        for (const key of Object.keys(info.getStringValues(lang)))
            info.removeStringValue(lang, key);
        /* before the strings: these write their own x.y.z.w FileVersion string */
        info.setFileVersion(a, b, c, d, lang.lang);
        info.setProductVersion(a, b, c, d, lang.lang);
        info.setStringValues(lang, strings);
    }
    info.outputToResourceEntries(res.entries);
    const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
    if (groups.length === 0) throw new Error('Mabel.exe: node.exe has no icon to replace');
    const icons = ResEdit.Data.IconFile.from(icon).icons.map(i => i.data);
    for (const g of groups)
        ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, g.id, g.lang, icons);
    res.entries.push({
        type: RT_RCDATA,
        id: SEA_RESOURCE,
        lang: 0,
        codepage: 0,
        bin: new Uint8Array(blob).buffer,
    });
    res.outputResource(exe);
    const out = Buffer.from(exe.generate());
    out[fuseAt(out)] = '1'.charCodeAt(0);
    return out;
}

/** What a built exe holds, for checks: its version strings, the blob, whether the fuse is
 * flipped, its icon count and whether it still carries a signature. */
export function readExe(bin) {
    const ResEdit = resEdit();
    const exe = ResEdit.NtExecutable.from(bin, { ignoreCert: true });
    const res = ResEdit.NtExecutableResource.from(exe);
    const [info] = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
    const [lang] = info?.getAllLanguagesForStringValues() ?? [];
    const blob = res.entries.find(e => e.type === RT_RCDATA && e.id === SEA_RESOURCE);
    const icons = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
    return {
        strings: info && lang ? info.getStringValues(lang) : {},
        fileVersion: info?.fixedInfo.fileVersionMS ?? 0,
        blob: blob ? Buffer.from(blob.bin) : null,
        fuseFlipped: bin.includes(Buffer.from(`${SEA_FUSE}:1`)),
        icons: icons.reduce((n, g) => n + g.icons.length, 0),
        signed: hasCertificate(bin),
    };
}

/* the PE's certificate table (data directory 4) is not empty */
function hasCertificate(bin) {
    const pe = bin.readUInt32LE(0x3c);
    const magic = bin.readUInt16LE(pe + 24);
    const dirs = pe + 24 + (magic === 0x20b ? 112 : 96);
    return bin.readUInt32LE(dirs + 4 * 8 + 4) !== 0;
}

/** One file's bytes from a .tar.gz (ustar names, as nodejs.org's tarballs have them). */
export function readTarGzFile(tgz, name) {
    const tar = zlib.gunzipSync(tgz);
    let at = 0;
    while (at + 512 <= tar.length && tar[at] !== 0) {
        const field = (from, length) =>
            tar
                .subarray(at + from, at + from + length)
                .toString('utf8')
                .replace(/\0.*$/s, '');
        const prefix = field(345, 155);
        const entry = prefix ? `${prefix}/${field(0, 100)}` : field(0, 100);
        const size = parseInt(field(124, 12).trim(), 8);
        if (!Number.isInteger(size) || at + 512 + size > tar.length)
            throw new Error(`the tarball is damaged at ${entry}`);
        const type = field(156, 1);
        if (entry === name && (type === '0' || type === ''))
            return Buffer.from(tar.subarray(at + 512, at + 512 + size));
        at += 512 + Math.ceil(size / 512) * 512;
    }
    throw new Error(`the tarball has no ${name}`);
}
