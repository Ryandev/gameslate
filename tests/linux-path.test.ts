import { execFile } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import vm from 'node:vm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { z } from 'zod';
import { checkStatement } from '../packages/daemon/src/updates/signed-files.js';
import { checkLinuxEntry } from '../packages/daemon/src/updates/linux-entry.js';
import { mabelPart } from '../packages/web/src/connection/updates-mabel.js';
import { guardNotNull, type LinuxOutcome, type UpdaterView } from '@mabelguide/sdk';
import { ARCH_IMAGE, ASLEEP_MS, refuseOutsideLinuxActions } from '../tools/linux-path-arch.mjs';
import {
    BEHAVIOURS,
    publishLinux,
    SLOW_SECONDS,
    withFirstWords,
} from '../tools/linux-path-builds.mjs';
import * as pages from '../tools/linux-path-pages.mjs';
import { closureOf } from '../tools/ui-checks-for-diff.mjs';
import { publicKeyText } from '../tools/update-signing.mjs';
import { ownReleaseFile } from '../tools/windows-path-github.mjs';
import { makeCertificates } from '../tools/windows-path-network.mjs';
import { makeThrowawayKeys, TEST_NOTES } from '../tools/windows-path-throwaway.mjs';

/*
 * What the Linux path run makes and where it may run (docs/specs/linux-install.md, LINUXINSTALL-76). The
 * run itself needs a machine nobody uses: .github/workflows/linux-path.yml.
 */

const REPO = path.resolve(import.meta.dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(REPO, file), 'utf8');

/* how long the installer waits for a new version's answer, in seconds */
function installerWaits() {
    const waits = /WAIT_SECONDS="\$\{MABEL_WAIT_SECONDS:-(\d+)\}"/;
    return Number(waits.exec(read('deploy/linux/install-release.sh'))?.[1]);
}

/* the page's own words for what the updater said, in the form the run expects them */
function pageOf(view: Pick<UpdaterView, 'on' | 'installed' | 'status'>, outcome?: LinuxOutcome) {
    const { on, installed } = view;
    const result = { format: 1, at: 2, asked: 'now', installed } as const;
    const { sentences, notes, primary } = mabelPart({
        updater: true,
        lastCheckAt: 1,
        staged: null,
        installedNotes: TEST_NOTES,
        ...view,
        linux: {
            result: outcome ? { ...result, outcome } : null,
            request: { kind: 'none' },
        },
    });
    return {
        on,
        installed,
        says: sentences.map(({ text }) => text).join('\n'),
        warnings: sentences.filter(({ warn }) => warn).map(({ text }) => text),
        notes: notes && {
            version: notes.version,
            items: notes.blocks.flatMap(block =>
                block.kind === 'bullets' ? block.items : [block.text],
            ),
        },
        press: primary ? [primary.label] : [],
    };
}

let folder = '';
beforeEach(() => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mabel-linux-path-'));
});
afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

describe('LINUXINSTALL-76: the builds of the run', () => {
    it("are signed so that a Mabel built with the run's key takes them, and the released one doesn't", () => {
        const keys = makeThrowawayKeys(Date.parse('2027-01-02T12:00:00Z'));
        const now = Date.parse('2027-01-02T12:00:00Z');
        const tar = Buffer.from('a tarball');
        publishLinux(REPO, keys, { version: '999.0.2', tar, releases: folder });
        const file = (name: string) => ({
            bytes: fs.readFileSync(path.join(folder, '999.0.2', name)),
            signature: fs.readFileSync(path.join(folder, '999.0.2', `${name}.sig`)),
        });
        const statement = checkStatement(
            file('release-key.json'),
            publicKeyText(keys.root),
            null,
            now,
        );
        const { serial, releaseKey } = statement;
        guardNotNull(releaseKey, 'the statement names no key');
        const entry = checkLinuxEntry(file('linux-manifest.json'), { releaseKey, serial });
        expect(entry).toMatchObject({ version: '999.0.2', tarball: { size: tar.length } });
        expect(JSON.parse(String(file('update-manifest.json').bytes))).toMatchObject({
            version: '999.0.2',
            notes: TEST_NOTES,
        });
        /* under the names the run's github.com gives them out by */
        const asked = new URL(entry.tarball.url).pathname;
        expect(fs.readFileSync(ownReleaseFile(folder, asked) ?? '')).toEqual(tar);
        const released = z.object({ publicKey: z.string() });
        const { publicKey } = released.parse(JSON.parse(read('deploy/update-keys/root.json')));
        expect(() => checkStatement(file('release-key.json'), publicKey, null, now)).toThrow();
    });

    it('trust the certificate of the run, and another build does not', async () => {
        const authority = makeCertificates(folder, 'openssl');
        const at = (name: string) => path.join(folder, name);
        const server = https.createServer(
            { key: fs.readFileSync(at('github.key')), cert: fs.readFileSync(at('github.pem')) },
            (_, response) => response.end('asked'),
        );
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
        const port = z.object({ port: z.number() }).parse(server.address()).port;
        const asks = `#!/usr/bin/env node
import https from 'node:https';
https.get({ host: '127.0.0.1', port: ${port}, servername: 'github.com' }, answer => {
    console.log(answer.statusCode);
    answer.resume();
}).on('error', error => console.log(error.code));
`;
        const says = async (name: string, text: string) => {
            fs.writeFileSync(at(name), text);
            const { stdout } = await promisify(execFile)(process.execPath, [at(name), 'status']);
            return stdout.trim();
        };
        try {
            expect(await says('released.mjs', asks)).toBe('UNABLE_TO_VERIFY_LEAF_SIGNATURE');
            const pem = fs.readFileSync(authority, 'utf8');
            expect(await says('test.mjs', withFirstWords(asks, pem, 'plain'))).toBe('200');
            /* what ends a daemon leaves the updater and `mabel status`, which are the same file, alone */
            expect(await says('crashes.mjs', withFirstWords(asks, pem, 'crashes'))).toBe('200');
            expect(await says('silent.mjs', withFirstWords(asks, pem, 'silent'))).toBe('200');
        } finally {
            server.close();
        }
    });

    it('that crash end a daemon before anything of Mabel runs', async () => {
        const file = path.join(folder, 'crashes.mjs');
        const pem = fs.readFileSync(makeCertificates(folder, 'openssl'), 'utf8');
        fs.writeFileSync(file, withFirstWords("#!/x\nconsole.log('ran');\n", pem, 'crashes'));
        const ended = promisify(execFile)(process.execPath, [file, 'daemon']);
        await expect(ended).rejects.toMatchObject({ code: 1, stdout: '' });
    });

    it('wait longer than one question may take, and less than the installer waits', () => {
        expect(SLOW_SECONDS).toBeGreaterThan(30);
        expect(SLOW_SECONDS).toBeLessThan(installerWaits() - 30);
    });
});

describe('LINUXINSTALL-77: the page as the run expects it is the page as Mabel words it', () => {
    const [installed, version] = ['999.0.1', '999.0.2'];

    it('found with the switch off, and up to date after the install', () => {
        const available = { kind: 'available', version, notes: TEST_NOTES } as const;
        expect(pages.found({ installed, version })).toEqual(
            pageOf({ on: false, installed, status: available }),
        );
        expect(pages.upToDate({ on: true, installed: version })).toEqual(
            pageOf(
                { on: true, installed: version, status: { kind: 'up-to-date' } },
                { kind: 'installed', version, from: installed },
            ),
        );
    });

    it('never checked, with no notes of the version an installer put in', () => {
        const view = { on: false, installed, status: { kind: 'not-checked' } } as const;
        expect(pages.neverChecked(installed)).toEqual({ ...pageOf(view), notes: null });
    });

    it.each(['crashed', 'no-answer'] as const)('put back: %s', why => {
        const view = { on: false, installed, status: { kind: 'up-to-date' } } as const;
        expect(pages.putBack({ on: false, installed, version, why })).toEqual(
            pageOf(view, { kind: 'put-back', version, why }),
        );
    });
});

describe('LINUXINSTALL-78: the power cut and the sleep', () => {
    it("words the cut as Mabel's page does", () => {
        const [installed, version, why] = ['999.0.1', '999.0.2', 'interrupted'] as const;
        const view = { on: true, installed, status: { kind: 'up-to-date' } } as const;
        expect(pages.putBack({ on: true, installed, version, why })).toEqual(
            pageOf(view, { kind: 'put-back', version, why }),
        );
    });

    it('stands still longer than the installer waits for an answer', () => {
        expect(ASLEEP_MS).toBeGreaterThan(installerWaits() * 1000);
    });

    it('starts slowly a second at a time, so that a standstill takes no more than one off it', async () => {
        const waits: number[] = [];
        const atOnce = (done: () => void, ms: number) => {
            waits.push(ms);
            done();
        };
        const words = BEHAVIOURS.slow.replaceAll('process.argv[2]', "'daemon'");
        await vm.runInNewContext(`(async () => { const __pathMain = true; ${words} })()`, {
            setTimeout: atOnce,
        });
        expect(waits).toEqual(Array(SLOW_SECONDS).fill(1000));
    });
});

describe('LINUXINSTALL-76: where and when it runs', () => {
    it("runs only on GitHub's own Linux machines", () => {
        const github = { GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' };
        expect(() => refuseOutsideLinuxActions('linux', github)).not.toThrow();
        expect(() => refuseOutsideLinuxActions('win32', github)).toThrow(/Linux only/);
        expect(() => refuseOutsideLinuxActions('linux', {})).toThrow(/GitHub's own machines/);
        expect(() =>
            refuseOutsideLinuxActions('linux', { ...github, RUNNER_ENVIRONMENT: 'self-hosted' }),
        ).toThrow(/GitHub's own machines/);
    });

    it('by hand and for its own paths, with no secret, and keeps nothing but pictures', () => {
        const workflow = read('.github/workflows/linux-path.yml');
        const triggers = workflow.slice(
            workflow.indexOf('\non:'),
            workflow.indexOf('\npermissions:'),
        );
        expect(triggers).toContain('workflow_dispatch:');
        expect(triggers).toContain("- 'deploy/linux/**'");
        expect(triggers).toContain("- 'packages/daemon/src/updates/**'");
        expect(triggers).not.toMatch(/push:|schedule:|pull_request_target/);
        expect(workflow).toContain('permissions:\n  contents: read\n');
        expect(workflow).not.toMatch(/secrets\.|continue-on-error|: write/);
        const kept = [...workflow.matchAll(/^ +path: (.*)$/gm)].map(([, what]) => what);
        expect(kept).toEqual(['${{ runner.temp }}/linux-path/*.png']);
    });

    it('for every script it loads or runs', () => {
        const Workflow = z.object({
            on: z.object({ pull_request: z.object({ paths: z.array(z.string()) }) }),
        });
        const { paths } = Workflow.parse(parse(read('.github/workflows/linux-path.yml'))).on
            .pull_request;
        const files = { exists: (file: string) => fs.existsSync(path.join(REPO, file)), read };
        const loaded = ['tools/linux-path.mjs', 'scripts/bundle-daemon.mjs'].flatMap(script => [
            ...closureOf(script, files),
        ]);
        /* the walk found something to compare */
        expect(loaded).toContain('tools/update-signing.mjs');
        const unwatched = loaded.filter(
            file => !paths.some(pattern => path.matchesGlob(file, pattern)),
        );
        expect(unwatched).toEqual([]);
        const gone = paths.filter(pattern => !pattern.includes('*') && !files.exists(pattern));
        expect(gone).toEqual([]);
    });

    it('in an image named by what is in it', () => {
        expect(ARCH_IMAGE).toMatch(/^archlinux@sha256:[0-9a-f]{64}$/);
    });
});
