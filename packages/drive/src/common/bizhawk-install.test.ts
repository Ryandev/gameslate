import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ensureBizhawk } from './bizhawk-install.js';
import { type BizhawkHost, windowsBizhawkHost } from './bizhawk-run.js';

let root = '';
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

/** A Windows whose GitHub release installs a fake EmuHawk.exe; the installs it made. */
function fakeHost() {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'bizhawk-install-'));
    const installs: string[] = [];
    const host: BizhawkHost = {
        ...windowsBizhawkHost,
        gameslateDir: () => path.join(root, 'GameSlate'),
        release: tag => ({
            tag_name: tag,
            assets: [
                {
                    name: `BizHawk-${tag}-win-x64.zip`,
                    browser_download_url: `https://example.com/${tag}.zip`,
                },
            ],
        }),
        install: (url, dir) => {
            installs.push(url);
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(path.join(dir, 'EmuHawk.exe'), 'MZ');
        },
    };
    return { host, installs };
}

describe("BizHawk's install for drive", () => {
    it('installs the BizHawk a movie needs once, with an unattended config', () => {
        const { host, installs } = fakeHost();
        const dir = ensureBizhawk(host, '2.2.1');
        ensureBizhawk(host, '2.2.1');
        expect(installs).toEqual(['https://example.com/2.2.1.zip']);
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
});
