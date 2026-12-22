import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/* deploy/install-chimeraos.sh's Node download, checked against its pinned sha256 (security audit 2026-12-12, L8) */

const SCRIPT = fs.readFileSync(
    fileURLToPath(new URL('../deploy/install-chimeraos.sh', import.meta.url)),
    'utf8',
);

/** The remote script's Node install block, from `if [ ! -x … node ]` to its `fi`. */
function nodeInstallBlock(): string {
    const lines = SCRIPT.split('\n');
    const start = lines.findIndex(l => l.includes('/node/bin/node" ]; then'));
    const end = lines.findIndex((l, i) => i > start && l === 'fi');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    return lines.slice(start, end + 1).join('\n');
}

/* runs the block with HOME in a scratch folder and a `curl` that writes `tarball` */
function install(tarball: Buffer, pin: string) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-node-install-'));
    const bin = path.join(root, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(root, 'tarball'), tarball);
    /* `curl -fsSLO <url>` saves under the URL's last part, in the current folder */
    fs.writeFileSync(
        path.join(bin, 'curl'),
        `#!/bin/sh\nfor a; do url="$a"; done\ncp "${root}/tarball" "\${url##*/}"\n`,
        { mode: 0o755 },
    );
    const work = path.join(root, 'tmp');
    fs.mkdirSync(work);
    const block = nodeInstallBlock().replace('cd /tmp', `cd "${work}"`);
    const run = spawnSync('bash', ['-c', `set -euo pipefail\n${block}`], {
        encoding: 'utf8',
        env: {
            PATH: `${bin}:${process.env.PATH ?? ''}`,
            HOME: path.join(root, 'home'),
            NODE_VER: 'v0.0.0',
            NODE_SHA256: pin,
        },
    });
    return { run, root, work };
}

describe("the ChimeraOS installer's Node download", () => {
    it('pins a sha256 and hands it to the remote script', () => {
        expect(SCRIPT).toMatch(/^NODE_SHA256="[0-9a-f]{64}"$/m);
        expect(SCRIPT).toContain(`NODE_SHA256='$NODE_SHA256' bash -s`);
    });

    it('refuses a tarball that does not match, unpacking nothing', () => {
        const { run, root, work } = install(Buffer.from('not node'), '0'.repeat(64));
        expect(run.status).not.toBe(0);
        expect(run.stderr).toContain("doesn't match its pinned sha256");
        expect(fs.existsSync(path.join(root, 'home/.local/share/gameslate/node'))).toBe(false);
        expect(fs.readdirSync(work)).toEqual([]);
    });

    it('unpacks a tarball that matches', () => {
        const src = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-node-src-'));
        fs.mkdirSync(path.join(src, 'node-v0.0.0-linux-x64/bin'), { recursive: true });
        fs.writeFileSync(path.join(src, 'node-v0.0.0-linux-x64/bin/node'), '#!/bin/sh\n');
        const tar = path.join(src, 'node.tar.xz');
        spawnSync('tar', ['-cJf', tar, '-C', src, 'node-v0.0.0-linux-x64']);
        const bytes = fs.readFileSync(tar);
        const { run, root } = install(bytes, createHash('sha256').update(bytes).digest('hex'));
        expect(run.stderr).toBe('');
        expect(run.status).toBe(0);
        expect(fs.existsSync(path.join(root, 'home/.local/share/gameslate/node/bin/node'))).toBe(
            true,
        );
    });
});

describe("the ChimeraOS installer's last step", () => {
    it('PAIRING-52: ends by asking `gameslate install-open`, over its own SSH session, so it prints the link and opens nothing', () => {
        const remote = SCRIPT.slice(SCRIPT.indexOf("<<'REMOTE'"));
        const lines = remote.split('\n');
        const status = lines.findIndex(l => l.trim() === '[ "$answered" = 1 ]');
        expect(status).toBeGreaterThan(-1);
        /* after GameSlate answered, and the last thing the remote script does */
        const after = lines
            .slice(status + 1)
            .filter(l => l.trim() !== '' && l.trim() !== 'REMOTE' && !l.startsWith('#'));
        /* a daemon that stops answering after the status loop must not fail the whole install */
        expect(after).toEqual([
            '"$HOME/.local/bin/gameslate" install-open || echo "GameSlate couldn\'t say whether to open its page: open http://localhost:4310/ on this PC, or the link above."',
        ]);
    });
});
