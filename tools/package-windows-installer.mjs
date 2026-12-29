#!/usr/bin/env node
/*
 * Builds the Windows installer (docs/specs/windows-installer.md, INSTALLER-01) from the tester's
 * zip `yarn package:windows` made: the zip's GameSlate-<version>/ folder unpacked into
 * release/installer/, then Inno Setup's compiler run on deploy/windows/GameSlate.iss, giving
 * release/GameSlate-<version>-Setup.exe and its .sha256. Inno Setup is the version pinned in
 * deploy/windows/innosetup.json, downloaded from its GitHub release, checked by sha256 and
 * installed portable (nothing registered) under release/cache/. Windows only:
 *   node tools/package-windows-installer.mjs
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pinnedDownload, readZip, sha256Of } from './package-windows-tester.mjs';

const INNO_URL =
    /^https:\/\/github\.com\/jrsoftware\/issrc\/releases\/download\/is-[\d_]+\/innosetup-[\d.]+-x64\.exe$/;

/** The pin in deploy/windows/innosetup.json, checked: a version, its x64 installer on Inno's own
 * GitHub release, and a sha256. */
export function readInnoPin(text) {
    const pin = JSON.parse(text);
    if (typeof pin.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(pin.version))
        throw new Error(`innosetup.json: version must be x.y.z, not ${pin.version}`);
    const file = `innosetup-${pin.version}-x64.exe`;
    if (pin.file !== file) throw new Error(`innosetup.json: file must be ${file}`);
    const url = `https://github.com/jrsoftware/issrc/releases/download/is-${pin.version.replaceAll('.', '_')}/${file}`;
    if (pin.url !== url || !INNO_URL.test(pin.url))
        throw new Error(`innosetup.json: url must be ${url}`);
    if (typeof pin.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(pin.sha256))
        throw new Error('innosetup.json: sha256 must be 64 lower-case hex digits');
    return { version: pin.version, file, url, sha256: pin.sha256 };
}

export const installerName = version => `GameSlate-${version}-Setup.exe`;

/** The zip's files under `GameSlate-<version>/`, by their path below it. Throws when the zip
 * holds none, or a name that would land outside the folder. */
export function folderFiles(zip, version) {
    const root = `GameSlate-${version}/`;
    const files = new Map();
    for (const [name, data] of readZip(zip)) {
        if (!name.startsWith(root)) throw new Error(`the zip holds ${name}, outside ${root}`);
        const rel = name.slice(root.length);
        if (rel.split('/').some(part => part === '' || part === '.' || part === '..'))
            throw new Error(`the zip holds ${name}, not a plain path`);
        files.set(rel, data);
    }
    if (files.size === 0) throw new Error(`the zip holds nothing under ${root}`);
    return files;
}

/** The compiler's arguments: the version and folder as defines, the plugin page's include, the
 * output folder, the script. */
export const isccArgs = ({ version, sourceDir, outDir, script, pluginsInclude }) => [
    '/Q',
    `/DAppVersion=${version}`,
    `/DSourceDir=${sourceDir}`,
    ...(pluginsInclude === undefined ? [] : [`/DPluginsInclude=${pluginsInclude}`]),
    `/O${outDir}`,
    script,
];

const PLUGIN_ID = /^[a-z0-9][a-z0-9-]*$/;
/* what would end a Pascal string or line, or open the preprocessor's `{#`, in the include */
const isControl = char => char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f;

const isText = value =>
    typeof value === 'string' && !value.includes('{#') && ![...value].some(isControl);

const BYTE_ORDER_MARK = String.fromCharCode(0xfeff);

/** The offer `gameslate installer-offer` prints (PLUGINS-84), checked: plugin ids, no id twice,
 * and text that can't break out of the include's strings. */
export function readOffer(text) {
    const offer = JSON.parse(text);
    if (!Array.isArray(offer)) throw new Error('the plugin offer is not a list');
    const seen = new Set();
    for (const p of offer) {
        if (typeof p?.id !== 'string' || !PLUGIN_ID.test(p.id))
            throw new Error(`the plugin offer holds ${JSON.stringify(p?.id)}, not a plugin id`);
        if (seen.has(p.id)) throw new Error(`the plugin offer holds ${p.id} twice`);
        seen.add(p.id);
        const lists = [p.games, p.permissions, p.files ?? []];
        if (!isText(p.name) || lists.some(l => !Array.isArray(l) || !l.every(isText)))
            throw new Error(`the plugin offer's text for ${p.id} can't go in the installer`);
    }
    return offer;
}

const quoted = text => `'${text.replaceAll("'", "''")}'`;

/** The Pascal routine `LoadOffer` the installer script includes (PLUGINS-82): a call for each
 * plugin and one for each of its permission lines. UTF-8 with a byte order mark, which Inno
 * Setup reads as such, so a name outside ASCII stays true. */
export function pluginsInclude(offer) {
    const calls = offer.flatMap(p => [
        `  AddOffered(${quoted(p.id)}, ${quoted(p.name)}, ${quoted(p.games.join(', '))});`,
        ...[...p.permissions, ...(p.files ?? [])].map(
            line => `  AddOfferedPermission(${quoted(line)});`,
        ),
    ]);
    return `${BYTE_ORDER_MARK}procedure LoadOffer();\r\nbegin\r\n${calls.map(c => `${c}\r\n`).join('')}end;\r\n`;
}

/** Asks the unpacked build for its offer: the zip's own `app/gameslate.mjs` is run with this
 * Node, and prints the index's plugins in the core's words (so the installer fetches nothing). */
export function readPluginOffer(sourceDir, exec) {
    const bundle = path.join(sourceDir, 'app', 'gameslate.mjs');
    return readOffer(exec(process.execPath, [bundle, 'installer-offer'], { encoding: 'utf8' }));
}

/* Inno Setup's compiler, installed portable from the pinned download (its own installer's
 * /PORTABLE=1 registers nothing), into a fresh folder each build: the download is checked against
 * its sha256 every time, a compiler left installed in the cache never would be */
async function innoCompiler(pin, cacheDir, dir) {
    const iscc = path.join(dir, 'ISCC.exe');
    await pinnedDownload(pin, pin.url, cacheDir);
    execFileSync(
        path.join(cacheDir, pin.file),
        [
            '/VERYSILENT',
            '/SUPPRESSMSGBOXES',
            '/NORESTART',
            '/CURRENTUSER',
            '/PORTABLE=1',
            '/NOICONS',
            `/DIR=${dir}`,
        ],
        { stdio: 'inherit' },
    );
    if (!fs.existsSync(iscc)) throw new Error(`Inno Setup ${pin.version} installed no ${iscc}`);
    return iscc;
}

async function main() {
    if (process.platform !== 'win32')
        throw new Error('the installer is built on Windows (Inno Setup is a Windows program)');
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const { version } = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    const pin = readInnoPin(
        fs.readFileSync(path.join(repoRoot, 'deploy/windows/innosetup.json'), 'utf8'),
    );
    const outDir = path.join(repoRoot, 'release');
    const zipPath = path.join(outDir, `GameSlate-${version}-windows.zip`);
    if (!fs.existsSync(zipPath)) throw new Error(`no ${zipPath}: run yarn package:windows first`);
    const sourceDir = path.join(outDir, 'installer', `GameSlate-${version}`);
    fs.rmSync(path.join(outDir, 'installer'), { recursive: true, force: true });
    for (const [rel, data] of folderFiles(fs.readFileSync(zipPath), version)) {
        const to = path.join(sourceDir, ...rel.split('/'));
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.writeFileSync(to, data);
    }
    const innoDir = fs.mkdtempSync(path.join(os.tmpdir(), `innosetup-${pin.version}-`));
    try {
        const iscc = await innoCompiler(pin, path.join(outDir, 'cache'), innoDir);
        const script = path.join(repoRoot, 'deploy', 'windows', 'GameSlate.iss');
        /* beside the unpacked folder, so it is never an installed file */
        const include = path.join(outDir, 'installer', 'plugins-offer.inc');
        fs.writeFileSync(include, pluginsInclude(readPluginOffer(sourceDir, execFileSync)));
        execFileSync(
            iscc,
            isccArgs({ version, sourceDir, outDir, script, pluginsInclude: include }),
            { stdio: 'inherit' },
        );
    } finally {
        fs.rmSync(innoDir, { recursive: true, force: true });
    }
    const name = installerName(version);
    const sha = sha256Of(fs.readFileSync(path.join(outDir, name)));
    fs.writeFileSync(path.join(outDir, `${name}.sha256`), `${sha}  ${name}\n`);
    console.log(`release/${name} ${sha}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
