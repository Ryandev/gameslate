#!/usr/bin/env node
/*
 * Builds koffi's native file for Windows x64 from the source yarn.lock pins
 * (node_modules/koffi, its install script off: dependenciesMeta), never from koffi's prebuilt
 * binaries (docs/specs/windows-memory.md, WINMEM-09). Run on Windows by CI and by the koffi
 * release workflow:
 *   node tools/build-koffi.mjs <out.node>
 * MSVC, as Node itself is built: the runner's MinGW, first on PATH, can't link Node's import
 * library. The result must load, call kernel32, and differ from koffi's own prebuilt file.
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KOFFI_DIR = path.join(ROOT, 'node_modules', 'koffi');
const BUILT = path.join(KOFFI_DIR, 'build', 'koffi', 'win32_x64', 'koffi.node');
const PREBUILT = path.join(ROOT, 'node_modules', '@koromix', 'koffi-win32-x64');

const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/* The environment vcvars64.bat sets up, read back from cmd. */
function msvcEnvironment() {
    const programs = process.env['ProgramFiles(x86)'];
    if (!programs) throw new Error('ProgramFiles(x86) is not set: not Windows?');
    const vswhere = path.join(programs, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
    const install = execFileSync(vswhere, ['-latest', '-property', 'installationPath'], {
        encoding: 'utf8',
    }).trim();
    if (!install) throw new Error('vswhere found no Visual Studio');
    const vcvars = path.join(install, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat');
    const out = execFileSync('cmd.exe', ['/d', '/s', '/c', `"call "${vcvars}" >nul && set"`], {
        encoding: 'utf8',
        windowsVerbatimArguments: true,
    });
    const env = {};
    for (const line of out.split(/\r?\n/)) {
        const at = line.indexOf('=');
        /* Git Bash's MSYSTEM makes cnoke take MinGW's road (link node.dll), which MSVC can't */
        if (at > 0 && line.slice(0, at).toUpperCase() !== 'MSYSTEM') {
            env[line.slice(0, at)] = line.slice(at + 1);
        }
    }
    return { ...env, CC: 'cl', CXX: 'cl' };
}

/* The prebuilt files koffi's optional packages carry, if yarn fetched them */
function prebuiltHashes() {
    if (!fs.existsSync(PREBUILT)) return [];
    return fs
        .readdirSync(PREBUILT, { recursive: true, withFileTypes: true })
        .filter(e => e.isFile() && e.name.endsWith('.node'))
        .map(e => sha256(path.join(e.parentPath, e.name)));
}

function main() {
    const [out] = process.argv.slice(2);
    if (!out) throw new Error('usage: node tools/build-koffi.mjs <out.node>');
    if (process.platform !== 'win32' || process.arch !== 'x64') {
        throw new Error('koffi.node for Windows x64 is built on Windows x64');
    }
    const { version } = JSON.parse(fs.readFileSync(path.join(KOFFI_DIR, 'package.json'), 'utf8'));
    fs.rmSync(path.join(KOFFI_DIR, 'build'), { recursive: true, force: true });
    /* no --prebuild: cnoke compiles, and never fetches or copies a prebuilt binary */
    execFileSync(process.execPath, ['cnoke.cjs', '-P', '.', '-D', 'src/koffi', '--release'], {
        cwd: KOFFI_DIR,
        env: msvcEnvironment(),
        stdio: 'inherit',
    });
    const hash = sha256(BUILT);
    if (prebuiltHashes().includes(hash)) throw new Error("the build is koffi's prebuilt file");
    const koffi = createRequire(import.meta.url)(BUILT);
    if (koffi.version !== version) {
        throw new Error(`built koffi ${koffi.version}, but node_modules has ${version}`);
    }
    const pid = koffi.load('kernel32.dll').func('uint32_t __stdcall GetCurrentProcessId()')();
    if (pid !== process.pid) throw new Error(`GetCurrentProcessId gave ${pid}, not ${process.pid}`);
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    fs.copyFileSync(BUILT, out);
    console.log(`koffi ${version} built from source: ${out} sha256 ${hash}`);
}

main();
