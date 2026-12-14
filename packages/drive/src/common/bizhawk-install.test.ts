import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { BIZHAWK_WINDOWS_ZIP_SHA256, bizhawkVersionFlag, bizhawkVersionFor } from './bizhawk.js';
import { ensureBizhawk, installPinnedZip } from './bizhawk-install.js';
import type { BizhawkHost } from './bizhawk-run.js';
import { windowsBizhawkHost } from './windows-bizhawk-host.js';

let root = '';
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

/** A Windows whose GitHub release installs a fake EmuHawk.exe; the installs it made. */
function fakeHost() {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'bizhawk-install-'));
    const installs: string[] = [];
    const releases: string[] = [];
    const host: BizhawkHost = {
        ...windowsBizhawkHost,
        gameslateDir: () => path.join(root, 'GameSlate'),
        release: tag => {
            releases.push(tag);
            return {
                tag_name: tag,
                assets: [
                    {
                        name: `BizHawk-${tag}-win-x64.zip`,
                        browser_download_url: `https://example.com/${tag}.zip`,
                    },
                ],
            };
        },
        install: (url, dir, sha256) => {
            installs.push(`${url} ${sha256}`);
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(path.join(dir, 'EmuHawk.exe'), 'MZ');
        },
    };
    return { host, installs, releases };
}

describe("BizHawk's install for drive", () => {
    it('installs the BizHawk a movie needs once, with an unattended config', () => {
        const { host, installs } = fakeHost();
        const dir = ensureBizhawk(host, '2.2.1');
        ensureBizhawk(host, '2.2.1');
        expect(installs).toEqual([
            `https://example.com/2.2.1.zip ${BIZHAWK_WINDOWS_ZIP_SHA256['2.2.1']}`,
        ]);
        expect(JSON.parse(fs.readFileSync(path.join(dir, 'config.ini'), 'utf8'))).toMatchObject({
            DispMethod: 1,
        });
    });

    it('clears save RAM an earlier run left, so the movie starts from its own or none', () => {
        const { host } = fakeHost();
        const dir = ensureBizhawk(host, '2.11.1');
        const saveRam = path.join(dir, 'N64', 'SaveRAM');
        fs.mkdirSync(saveRam, { recursive: true });
        fs.writeFileSync(path.join(saveRam, 'Star Fox 64 (USA).SaveRAM'), 'medals');
        fs.writeFileSync(path.join(saveRam, 'Star Fox 64 (USA).SaveRAM.bak'), 'medals');
        ensureBizhawk(host, '2.11.1');
        expect(fs.readdirSync(saveRam)).toEqual([]);
    });

    it("adds a console's entries to the unattended config, given the BizHawk folder, and lets them win", () => {
        const { host } = fakeHost();
        const seen: string[] = [];
        const dir = ensureBizhawk(host, '2.9.1', bizhawkDir => {
            seen.push(bizhawkDir);
            return { X: 1, DispMethod: 7 };
        });
        expect(seen).toEqual([dir]);
        expect(JSON.parse(fs.readFileSync(path.join(dir, 'config.ini'), 'utf8'))).toMatchObject({
            X: 1,
            DispMethod: 7,
        });
    });

    it("never downloads a remote host's BizHawk (installed there by hand): only its config is written here", () => {
        const { host, installs, releases } = fakeHost();
        const remote = {
            push: () => {},
            pull: () => {},
            remove: () => {},
            machine: 'PC',
            stopHint: () => '',
        };
        const dir = ensureBizhawk({ ...host, remote }, '2.9.1');
        expect(releases).toEqual([]);
        expect(installs).toEqual([]);
        expect(fs.readdirSync(dir)).toEqual(['config.ini']);
    });

    /* security audit 2026-12-12, L8: the zip was unzipped and run unchecked */
    it('refuses a BizHawk with no pinned sha256 before fetching anything', () => {
        const { host, installs, releases } = fakeHost();
        expect(() => ensureBizhawk(host, '2.12')).toThrow(/BizHawk 2\.12 has no pinned sha256/);
        expect(releases).toEqual([]);
        expect(installs).toEqual([]);
    });

    it('pins every release from the oldest usable one, as sha256 hex', () => {
        expect(Object.keys(BIZHAWK_WINDOWS_ZIP_SHA256)).toContain(bizhawkVersionFor('1.0'));
        for (const [version, sha256] of Object.entries(BIZHAWK_WINDOWS_ZIP_SHA256)) {
            expect(bizhawkVersionFlag(version)).toBe(version);
            expect(sha256).toMatch(/^[0-9a-f]{64}$/);
        }
    });
});

describe('installing a pinned zip', () => {
    const bytes = Buffer.from('a BizHawk zip');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const setup = () => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'bizhawk-zip-'));
        const unpacked: string[] = [];
        const dir = path.join(root, 'BizHawk-2.9.1');
        const install = (pin: string) =>
            installPinnedZip('https://example.com/b.zip', dir, pin, {
                download: (_url, file) => fs.writeFileSync(file, bytes),
                unpack: (zip, to) => {
                    unpacked.push(`${fs.readFileSync(zip, 'utf8')} -> ${to}`);
                },
            });
        return { dir, unpacked, install };
    };

    it('unpacks a download that matches its pin, then deletes the download', () => {
        const { dir, unpacked, install } = setup();
        install(sha256);
        expect(unpacked).toEqual([`a BizHawk zip -> ${dir}`]);
        expect(fs.readdirSync(root)).toEqual(['BizHawk-2.9.1']);
    });

    it('refuses a download that does not match, unpacking nothing and keeping nothing', () => {
        const { unpacked, install } = setup();
        expect(() => install('0'.repeat(64))).toThrow(
            `https://example.com/b.zip has sha256 ${sha256}, not the pinned ${'0'.repeat(64)}`,
        );
        expect(unpacked).toEqual([]);
        expect(fs.readdirSync(root)).toEqual([]);
    });
});
