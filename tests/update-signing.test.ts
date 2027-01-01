import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    checkManifest,
    checkStatement,
    signedBy,
    UpdateRefused,
} from '../packages/daemon/src/updates/signed-files.js';
import { checkLinuxEntry } from '../packages/daemon/src/updates/linux-entry.js';
import { zipEntries } from '../tools/package-windows-tester.mjs';
import {
    buildBoth,
    buildLinuxManifest,
    buildManifest,
    checkLinuxManifestIsOurs,
    manifestNotes,
    REHEARSAL_NOTES,
    MAX_MANIFEST_BYTES,
    signRelease,
    tagNotes,
} from '../tools/release-manifest.mjs';
import { run } from '../tools/signing-keys.mjs';
import {
    keyId,
    linuxManifestText,
    manifestText,
    notAfterDate,
    parseStatement,
    privateKeyFrom,
    publicKeyText,
    readRootKey,
    signFile,
    statementText,
    verifyFile,
} from '../tools/update-signing.mjs';

/*
 * The release tools (tools/signing-keys.mjs, release-manifest.mjs, update-signing.mjs) with
 * throwaway keys, and the daemon's checks of what they make (packages/daemon/src/updates/
 * signed-files.ts): the two copies of the format fail here together when they drift.
 */

const REPO = path.resolve(import.meta.dirname, '..');
const NOW = Date.parse('2026-12-17T12:00:00Z');
const PASSPHRASE = 'correct horse battery';

let tmp = '';
let repo = '';
let keys = '';
beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-signing-'));
    repo = path.join(tmp, 'repo');
    keys = path.join(tmp, 'keys');
    fs.mkdirSync(path.join(repo, 'deploy/update-keys'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'deploy/update-keys/root.json'), '{ "publicKey": null }\n');
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

/* a terminal that answers every passphrase prompt with `answer` */
const terminal = (answer = PASSPHRASE) => ({
    passphrase: () => Promise.resolve(answer),
    now: () => NOW,
});

const keyFile = (name: string) => path.join(keys, name);

/* the root key, a release key and a statement naming it, made with the maintainer's tool */
async function maintainerKeys(o: { serial?: string; days?: string; release?: string } = {}) {
    await run(repo, ['root-key', keyFile('root.key')], terminal());
    const lines = await run(repo, ['release-key', keyFile('release.key')], terminal());
    const releasePublic = /public key (\S+)/.exec(lines.join('\n'))?.[1] ?? '';
    await run(
        repo,
        [
            'statement',
            '--root',
            keyFile('root.key'),
            '--release',
            o.release ?? releasePublic,
            '--serial',
            o.serial ?? '1',
            ...(o.days ? ['--days', o.days] : []),
        ],
        terminal(),
    );
    const rootPublic = readRootKey(
        fs.readFileSync(path.join(repo, 'deploy/update-keys/root.json'), 'utf8'),
    );
    if (rootPublic === null) throw new Error('no root key written');
    return {
        rootPublic,
        releasePublic,
        releasePem: fs.readFileSync(keyFile('release.key'), 'utf8'),
    };
}

const read = (rel: string) => fs.readFileSync(path.join(repo, rel));

/* Why: nothing but a release's own run read the committed pair, so a changed label would have passed
 * every check and stopped the next release */
it('UPDATES-02: the committed release-key statement is signed under today’s label, by the committed root key', () => {
    const committed = (file: string) =>
        fs.readFileSync(path.join(REPO, 'deploy/update-keys', file));
    const root = readRootKey(committed('root.json').toString());
    if (root === null) throw new Error('no root key is committed');
    expect(() =>
        verifyFile(
            'statement',
            committed('release-key.json'),
            committed('release-key.json.sig').toString(),
            root,
        ),
    ).not.toThrow();
});

describe('signing-keys.mjs', () => {
    it('UPDATES-01: makes the keys outside the repo, the root one encrypted, and prints only public keys', async () => {
        const printed = [
            ...(await run(repo, ['root-key', keyFile('root.key')], terminal())),
            ...(await run(repo, ['release-key', keyFile('release.key')], terminal())),
        ].join('\n');
        const rootPem = fs.readFileSync(keyFile('root.key'), 'utf8');
        expect(rootPem).toMatch(/BEGIN ENCRYPTED PRIVATE KEY/);
        expect(() => privateKeyFrom(rootPem)).toThrow();
        expect(() => privateKeyFrom(rootPem, 'wrong passphrase!')).toThrow(/wrong passphrase/);
        const root = privateKeyFrom(rootPem, PASSPHRASE);
        expect(root.asymmetricKeyType).toBe('ed25519');
        for (const file of ['root.key', 'release.key'])
            expect(fs.statSync(keyFile(file)).mode & 0o777).toBe(0o600);
        expect(printed).not.toMatch(/PRIVATE KEY/);
        expect(printed).toContain(publicKeyText(root));
        expect(readRootKey(read('deploy/update-keys/root.json').toString())).toBe(
            publicKeyText(root),
        );
    });

    it('UPDATES-01: refuses a key inside the repo, over a file, a second root key, or the root key with no terminal', async () => {
        await expect(
            run(repo, ['release-key', path.join(repo, 'k.pem')], terminal()),
        ).rejects.toThrow(/inside the repository/);
        /* through a link into the checkout too */
        fs.symlinkSync(path.join(repo, 'deploy'), path.join(tmp, 'link'));
        await expect(
            run(repo, ['release-key', path.join(tmp, 'link', 'k.pem')], terminal()),
        ).rejects.toThrow(/inside the repository/);
        fs.mkdirSync(keys);
        fs.writeFileSync(keyFile('taken.key'), 'x');
        await expect(run(repo, ['release-key', keyFile('taken.key')], terminal())).rejects.toThrow(
            /EEXIST/,
        );
        expect(fs.readFileSync(keyFile('taken.key'), 'utf8')).toBe('x');
        await expect(
            run(repo, ['root-key', keyFile('r.key')], { passphrase: null, now: () => NOW }),
        ).rejects.toThrow(/only at a terminal/);
        await expect(run(repo, ['root-key', keyFile('r.key')], terminal('short'))).rejects.toThrow(
            /at least 12/,
        );
        expect(fs.existsSync(keyFile('r.key'))).toBe(false);
        await run(repo, ['root-key', keyFile('root.key')], terminal());
        await expect(run(repo, ['root-key', keyFile('root2.key')], terminal())).rejects.toThrow(
            /already names a root key/,
        );
    });

    it('UPDATES-02, 13: the statement it signs passes the daemon’s check, with its expiry', async () => {
        const { rootPublic, releasePublic } = await maintainerKeys({ days: '90' });
        const statement = read('deploy/update-keys/release-key.json');
        const sig = read('deploy/update-keys/release-key.json.sig');
        expect(checkStatement({ bytes: statement, signature: sig }, rootPublic, null, NOW)).toEqual(
            {
                format: 1,
                serial: 1,
                releaseKey: releasePublic,
                notAfter: '2027-03-17',
            },
        );
        /* the same bytes signed as a manifest don't pass as a statement */
        const asManifest = Buffer.from(
            signFile(
                'manifest',
                statement,
                privateKeyFrom(fs.readFileSync(keyFile('root.key'), 'utf8'), PASSPHRASE),
            ),
        );
        expect(() =>
            checkStatement({ bytes: statement, signature: asManifest }, rootPublic, null, NOW),
        ).toThrow(UpdateRefused);
        expect(() =>
            checkStatement(
                { bytes: statement, signature: sig },
                rootPublic,
                null,
                Date.parse('2027-03-18T00:00:00Z'),
            ),
        ).toThrow(UpdateRefused);
    });

    it('UPDATES-02: a plugin list signed by the tools verifies in the daemon as a list only, never as a statement or a manifest', () => {
        const pair = crypto.generateKeyPairSync('ed25519');
        const publicText = publicKeyText(pair.privateKey);
        const bytes = Buffer.from('{"product":"mabel-plugin-list"}\n');
        const signature = Buffer.from(signFile('pluginList', bytes, pair.privateKey));
        expect(signedBy('pluginList', bytes, signature, publicText)).toBe(true);
        expect(signedBy('statement', bytes, signature, publicText)).toBe(false);
        expect(signedBy('manifest', bytes, signature, publicText)).toBe(false);
        const asStatement = Buffer.from(signFile('statement', bytes, pair.privateKey));
        expect(signedBy('pluginList', bytes, asStatement, publicText)).toBe(false);
    });

    it('UPDATES-01: a statement needs the root key in root.json and its passphrase', async () => {
        await maintainerKeys();
        await expect(
            run(
                repo,
                ['statement', '--root', keyFile('root.key'), '--release', 'none', '--serial', '2'],
                terminal('not the passphrase'),
            ),
        ).rejects.toThrow(/wrong passphrase/);
        await expect(
            run(
                repo,
                [
                    'statement',
                    '--root',
                    keyFile('release.key'),
                    '--release',
                    'none',
                    '--serial',
                    '2',
                ],
                terminal(),
            ),
        ).rejects.toThrow(/isn't the root key/);
    });

    it('UPDATES-13: a statement’s serial must be above the last one’s, which stays as it was', async () => {
        await maintainerKeys({ serial: '3' });
        const before = read('deploy/update-keys/release-key.json');
        const beforeSig = read('deploy/update-keys/release-key.json.sig');
        const sign = (serial: string) =>
            run(
                repo,
                [
                    'statement',
                    '--root',
                    keyFile('root.key'),
                    '--release',
                    'none',
                    '--serial',
                    serial,
                ],
                terminal(),
            );
        await expect(sign('3')).rejects.toThrow(/--serial 3 isn't above the last statement's \(3/);
        await expect(sign('2')).rejects.toThrow(/isn't above the last statement's \(3/);
        /* refused before the passphrase is asked for */
        const asked: string[] = [];
        await expect(
            run(
                repo,
                ['statement', '--root', keyFile('root.key'), '--release', 'none', '--serial', '3'],
                {
                    passphrase: (prompt: string) => {
                        asked.push(prompt);
                        return Promise.resolve(PASSPHRASE);
                    },
                    now: () => NOW,
                },
            ),
        ).rejects.toThrow(/isn't above/);
        expect(asked).toEqual([]);
        expect(read('deploy/update-keys/release-key.json')).toEqual(before);
        expect(read('deploy/update-keys/release-key.json.sig')).toEqual(beforeSig);
        await sign('4');
        expect(parseStatement(read('deploy/update-keys/release-key.json').toString()).serial).toBe(
            4,
        );
        /* a statement in the repo that can't be read: the next serial isn't known */
        fs.writeFileSync(path.join(repo, 'deploy/update-keys/release-key.json'), '{}');
        await expect(sign('5')).rejects.toThrow(/not a release-key statement/);
    });
});

/* a tester zip of `version`, laid out as package-windows-tester makes it: no plugin folder
 * (PLUGINS-69); `plugin` puts one in, as an older build did */
function testerZip(version: string, plugin?: { id: string; version: string }) {
    const root = `Mabel-${version}`;
    const files = [
        { name: `${root}/Mabel.cmd`, data: Buffer.from('@echo off\r\n') },
        { name: `${root}/app/mabel.mjs`, data: Buffer.from('/* bundle */\n') },
        ...(plugin
            ? [
                  {
                      name: `${root}/app/plugins/${plugin.id}/manifest.json`,
                      data: Buffer.from(JSON.stringify(plugin)),
                  },
              ]
            : []),
    ];
    return zipEntries(files);
}

const NODE_PIN = {
    version: 'v24.5.0',
    file: 'node-v24.5.0-win-x64.zip',
    sha256: 'c'.repeat(64),
    linux: { file: 'node-v24.5.0-linux-x64.tar.gz', sha256: 'd'.repeat(64) },
};

/* the notes signed below, and the file they are made from (RELPAGE-11) */
const NOTES = "Fixes the map.\n\nNothing you'll notice: a rename.";
/* the repo's files the build step reads, for `version` */
function builtRepo(version: string, zip = testerZip(version)) {
    fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ version }));
    fs.mkdirSync(path.join(repo, 'release-notes'), { recursive: true });
    fs.writeFileSync(
        path.join(repo, `release-notes/${version}.md`),
        "# Fixes the map\n\nNothing you'll notice: a rename.\n",
    );
    fs.mkdirSync(path.join(repo, 'deploy/windows'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'deploy/windows/node.json'), JSON.stringify(NODE_PIN));
    fs.mkdirSync(path.join(repo, 'release'), { recursive: true });
    fs.writeFileSync(path.join(repo, `release/Mabel-${version}-windows.zip`), zip);
    fs.writeFileSync(path.join(repo, `release/mabel-${version}.tar.gz`), `tarball ${version}`);
}

describe('release-manifest.mjs build', () => {
    it('UPDATES-05, PLUGINS-71: the manifest holds the version, the zip, every file, Node and the notes, and no plugin', () => {
        builtRepo('2.4.0');
        const text = fs.readFileSync(buildManifest(repo, 'Fixes the map.\n'), 'utf8');
        const zip = read('release/Mabel-2.4.0-windows.zip');
        const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
        expect(JSON.parse(text)).toEqual({
            format: 1,
            product: 'mabel-windows-tester',
            version: '2.4.0',
            zip: { name: 'Mabel-2.4.0-windows.zip', size: zip.length, sha256: sha(zip) },
            files: [
                { path: 'Mabel.cmd', size: 11, sha256: sha(Buffer.from('@echo off\r\n')) },
                { path: 'app/mabel.mjs', size: 13, sha256: sha(Buffer.from('/* bundle */\n')) },
            ],
            node: { version: 'v24.5.0', sha256: 'c'.repeat(64) },
            notes: 'Fixes the map.',
        });
    });

    it('UPDATES-05, PLUGINS-71: refuses a zip holding a plugin folder, empty or long notes, and a misnamed zip', () => {
        builtRepo('2.4.0', testerZip('2.4.0', { id: 'demo', version: '1.0.0' }));
        expect(() => buildManifest(repo, 'notes')).toThrow(
            /holds a plugin folder: app\/plugins\/demo/,
        );
        builtRepo('2.4.0');
        expect(() => buildManifest(repo, '  \n')).toThrow(/no message/);
        expect(() => buildManifest(repo, 'x'.repeat(4001))).toThrow(/over 4000/);
        expect(() =>
            manifestText({
                version: '2.4.0',
                zipName: 'Mabel-2.4.1-windows.zip',
                zip: testerZip('2.4.0'),
                nodePin: NODE_PIN,
                notes: 'n',
            }),
        ).toThrow(/not Mabel-2\.4\.0-windows\.zip/);
    });

    it('UPDATES-05: the notes are the annotated tag’s subject and body; a lightweight tag fails', () => {
        const git = (...args: string[]) =>
            execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
                cwd: repo,
                stdio: 'pipe',
            });
        git('init', '-q');
        git('commit', '-q', '--allow-empty', '-m', 'the commit message');
        git('tag', '-a', 'v2.4.0', '-m', 'Fixes the map.\n\nAnd the items.');
        git('tag', 'v2.4.1');
        expect(tagNotes(repo, 'v2.4.0').trim()).toBe('Fixes the map.\n\nAnd the items.');
        expect(() => tagNotes(repo, 'v2.4.1')).toThrow(/lightweight tag/);
        /* a signed tag: its signature block isn't notes (made by hand: no gpg needed) */
        const commit = git('rev-parse', 'HEAD').toString().trim();
        const tagObject = [
            `object ${commit}`,
            'type commit',
            'tag v2.4.2',
            'tagger t <t@example.com> 1797000000 +0000',
            '',
            'Signed notes.',
            '-----BEGIN PGP SIGNATURE-----',
            'iQEzBAABCAAdFiEE',
            '-----END PGP SIGNATURE-----',
            '',
        ].join('\n');
        const id = execFileSync('git', ['mktag'], { cwd: repo, input: tagObject })
            .toString()
            .trim();
        git('update-ref', 'refs/tags/v2.4.2', id);
        expect(tagNotes(repo, 'v2.4.2').trim()).toBe('Signed notes.');
    });

    it('UPDATES-28: build takes the tag’s notes, or with --rehearsal fixed ones; nothing else', () => {
        const message = "Fixes the map.\n\nNothing you'll notice: a rename.";
        const git = (...args: string[]) =>
            execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
                cwd: repo,
                stdio: 'pipe',
            });
        git('init', '-q');
        git('commit', '-q', '--allow-empty', '-m', 'the commit message');
        git('tag', '-a', 'v2.4.0', '-m', message);
        /* the notes the tag's message was made from (RELPAGE-11) */
        fs.mkdirSync(path.join(repo, 'release-notes'), { recursive: true });
        fs.writeFileSync(
            path.join(repo, 'release-notes/2.4.0.md'),
            "# Fixes the map\n\nNothing you'll notice: a rename.\n",
        );
        expect(manifestNotes(repo, ['--tag', 'v2.4.0']).trim()).toBe(message);
        expect(manifestNotes(repo, ['--rehearsal'])).toBe('Rehearsal build: not a release.');
        for (const args of [
            [],
            ['--tag'],
            ['--rehearsal', '--tag', 'v2.4.0'],
            ['--rehearsal', 'x'],
        ])
            expect(() => manifestNotes(repo, args), args.join(' ')).toThrow(/usage:/);
        /* the rehearsal's manifest: package.json's version, the stand-in notes */
        builtRepo('2.4.0');
        const m = JSON.parse(fs.readFileSync(buildManifest(repo, REHEARSAL_NOTES), 'utf8'));
        expect(m).toMatchObject({ version: '2.4.0', notes: REHEARSAL_NOTES });
    });
});

describe('release-manifest.mjs sign', () => {
    const SECRET_MARK = 'MC4CAQAwBQYDK2Vw';

    async function signedRepo(o: Parameters<typeof maintainerKeys>[0] = {}) {
        const made = await maintainerKeys(o);
        builtRepo('2.4.0');
        buildManifest(repo, NOTES);
        buildLinuxManifest(repo, NOTES);
        const dir = path.join(tmp, 'artifact');
        fs.mkdirSync(dir);
        for (const name of ['update-manifest.json', 'linux-manifest.json'])
            fs.copyFileSync(path.join(repo, 'release', name), path.join(dir, name));
        return { ...made, dir };
    }

    /* the error, checked to quote none of the secret */
    function failure(
        dir: string,
        env: Record<string, string | undefined>,
        now = NOW,
        tag = 'v2.4.0',
    ): string {
        try {
            signRelease(repo, dir, { env, nowMs: now, tag });
        } catch (e) {
            const text = e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e);
            for (const value of Object.values(env))
                if (value)
                    for (const line of value.split('\n').filter(l => l.length > 8))
                        expect(text).not.toContain(line);
            expect(text).not.toContain(SECRET_MARK);
            return text;
        }
        throw new Error('expected the signer to fail');
    }

    it('UPDATES-04, 06: signs the manifest with the statement’s key, which the daemon accepts', async () => {
        const { rootPublic, releasePublic, releasePem, dir } = await signedRepo();
        signRelease(repo, dir, {
            env: { MABEL_RELEASE_KEY: releasePem },
            nowMs: NOW,
            tag: 'v2.4.0',
        });
        expect(fs.readdirSync(dir).sort()).toEqual([
            'linux-manifest.json',
            'linux-manifest.json.sig',
            'release-key.json',
            'release-key.json.sig',
            'update-manifest.json',
            'update-manifest.json.sig',
        ]);
        const at = (f: string) => fs.readFileSync(path.join(dir, f));
        const statement = checkStatement(
            { bytes: at('release-key.json'), signature: at('release-key.json.sig') },
            rootPublic,
            null,
            NOW,
        );
        expect(statement.releaseKey).toBe(releasePublic);
        const manifest = checkManifest(
            at('update-manifest.json'),
            at('update-manifest.json.sig'),
            releasePublic,
        );
        expect(manifest.version).toBe('2.4.0');
        expect(() =>
            verifyFile(
                'statement',
                at('update-manifest.json'),
                at('update-manifest.json.sig').toString(),
                releasePublic,
            ),
        ).toThrow(/does not verify/);
        expect(JSON.parse(at('update-manifest.json.sig').toString()).keyId).toBe(
            keyId(releasePublic),
        );
    });

    it('UPDATES-04: fails loud, naming the secret but never quoting it', async () => {
        const { releasePem, dir } = await signedRepo();
        expect(failure(dir, {})).toMatch(/MABEL_RELEASE_KEY is not set/);
        expect(failure(dir, { MABEL_RELEASE_KEY: '  \n' })).toMatch(/is not set/);
        const rsa = crypto
            .generateKeyPairSync('rsa', { modulusLength: 1024 })
            .privateKey.export({ format: 'pem', type: 'pkcs8' })
            .toString();
        expect(failure(dir, { MABEL_RELEASE_KEY: rsa })).toMatch(/not an ed25519 private key/);
        expect(failure(dir, { MABEL_RELEASE_KEY: 'garbage that is not a key' })).toMatch(
            /not a private key/,
        );
        const other = crypto
            .generateKeyPairSync('ed25519')
            .privateKey.export({ format: 'pem', type: 'pkcs8' })
            .toString();
        expect(failure(dir, { MABEL_RELEASE_KEY: other })).toMatch(/isn't the release key/);
        /* a statement with under 30 days left */
        expect(
            failure(dir, { MABEL_RELEASE_KEY: releasePem }, NOW + 160 * 24 * 3600 * 1000),
        ).toMatch(/sign a new one first/);
        fs.writeFileSync(
            path.join(dir, 'update-manifest.json'),
            Buffer.alloc(MAX_MANIFEST_BYTES + 1),
        );
        expect(failure(dir, { MABEL_RELEASE_KEY: releasePem })).toMatch(/over 4194304 bytes/);
        expect(fs.existsSync(path.join(dir, 'update-manifest.json.sig'))).toBe(false);
    });

    it('UPDATES-04, PLUGINS-71: signs only this checkout’s release: the tag, product, version and Node, and a manifest naming plugins not at all', async () => {
        const { releasePem, dir } = await signedRepo();
        const env = { MABEL_RELEASE_KEY: releasePem };
        const file = path.join(dir, 'update-manifest.json');
        const good = fs.readFileSync(file, 'utf8');
        expect(failure(dir, env, NOW, 'v2.4.1')).toMatch(/isn't package\.json's v2\.4\.0/);
        for (const [field, value] of [
            ['product', 'another-product'],
            ['version', '2.4.1'],
            ['plugins', [{ id: 'demo', version: '1.0.0', sha256: 'd'.repeat(64) }]],
            ['node', { version: 'v24.5.0', sha256: 'd'.repeat(64) }],
        ] as const) {
            fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(good), [field]: value }));
            expect(failure(dir, env)).toContain(
                `update-manifest.json's ${field} isn't this checkout's`,
            );
        }
        /* a rehearsal's manifest, even of this checkout (UPDATES-28) */
        fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(good), notes: REHEARSAL_NOTES }));
        expect(failure(dir, env)).toMatch(/is a rehearsal's \(its notes\): not signing it/);
        fs.writeFileSync(
            file,
            JSON.stringify({ ...JSON.parse(good), notes: `${REHEARSAL_NOTES}\n` }),
        );
        expect(failure(dir, env)).toMatch(/is a rehearsal's/);
        fs.writeFileSync(file, 'not json');
        expect(failure(dir, env)).toMatch(/isn't JSON/);
        expect(fs.existsSync(`${file}.sig`)).toBe(false);
    });

    it('RELPAGE-11, UPDATES-04: signs neither manifest unless its notes are the checked-out notes', async () => {
        const { releasePem, dir } = await signedRepo();
        const env = { MABEL_RELEASE_KEY: releasePem };
        for (const name of ['update-manifest.json', 'linux-manifest.json']) {
            const file = path.join(dir, name);
            const good = fs.readFileSync(file, 'utf8');
            for (const notes of [`${NOTES} Get it at example.com.`, '', undefined]) {
                fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(good), notes }));
                expect(failure(dir, env)).toContain(
                    `${name}'s notes aren't what release-notes/2.4.0.md says: not signing it`,
                );
            }
            fs.writeFileSync(file, good);
        }
        expect(fs.readdirSync(dir).filter(f => f.endsWith('.sig'))).toEqual([]);
        fs.rmSync(path.join(repo, 'release-notes/2.4.0.md'));
        expect(failure(dir, env)).toMatch(/v2\.4\.0 has no release-notes\/2\.4\.0\.md/);
    });

    it('UPDATES-04: fails with no root key, a statement the root key didn’t sign, or one naming no key', async () => {
        const { releasePem, dir } = await signedRepo();
        const env = { MABEL_RELEASE_KEY: releasePem };
        const statementFile = path.join(repo, 'deploy/update-keys/release-key.json');
        const original = fs.readFileSync(statementFile, 'utf8');
        fs.writeFileSync(statementFile, original.replace('"serial": 1', '"serial": 5'));
        expect(failure(dir, env)).toMatch(/isn't signed by the root key/);
        fs.writeFileSync(statementFile, original);
        await run(
            repo,
            ['statement', '--root', keyFile('root.key'), '--release', 'none', '--serial', '2'],
            terminal(),
        );
        expect(failure(dir, env)).toMatch(/names no release key/);
        fs.writeFileSync(
            path.join(repo, 'deploy/update-keys/root.json'),
            '{ "publicKey": null }\n',
        );
        expect(failure(dir, env)).toMatch(/names no root key/);
    });
});

describe('the Linux entry (LINUXINSTALL-20)', () => {
    const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');

    it('LINUXINSTALL-20: holds the tarball’s name, address, size and sha256, the version, the statement’s serial and the notes', async () => {
        await maintainerKeys({ serial: '3' });
        builtRepo('2.4.0');
        const entry = JSON.parse(
            fs.readFileSync(buildLinuxManifest(repo, 'Fixes the map.\n'), 'utf8'),
        );
        const tar = read('release/mabel-2.4.0.tar.gz');
        expect(entry).toEqual({
            format: 1,
            product: 'mabel-linux',
            version: '2.4.0',
            serial: 3,
            tarball: {
                name: 'mabel-2.4.0.tar.gz',
                url: 'https://github.com/mabelguide/mabelguide/releases/download/v2.4.0/mabel-2.4.0.tar.gz',
                size: tar.length,
                sha256: sha(tar),
            },
            notes: 'Fixes the map.',
        });
        /* its own file: the Windows manifest holds none of it */
        buildManifest(repo, NOTES);
        expect(JSON.parse(read('release/update-manifest.json').toString())).not.toHaveProperty(
            'tarball',
        );
    });

    it('LINUXINSTALL-20: `build` writes both manifests, the Linux entry too', async () => {
        await maintainerKeys();
        builtRepo('2.4.0');
        const files = buildBoth(repo, 'Fixes the map.');
        expect(files.map(f => path.basename(f))).toEqual([
            'update-manifest.json',
            'linux-manifest.json',
        ]);
        for (const file of files) expect(fs.existsSync(file), file).toBe(true);
        expect(fs.readFileSync(path.join(REPO, 'tools/release-manifest.mjs'), 'utf8')).toMatch(
            /buildBoth\(repoRoot, manifestNotes/,
        );
    });

    it('LINUXINSTALL-20: refuses empty or long notes, a tarball of another name, and a missing tarball', async () => {
        await maintainerKeys();
        builtRepo('2.4.0');
        expect(() => buildLinuxManifest(repo, ' \n')).toThrow(/no message/);
        expect(() => buildLinuxManifest(repo, 'x'.repeat(4001))).toThrow(/over 4000/);
        expect(() =>
            linuxManifestText({
                version: '2.4.0',
                tarName: 'mabel-2.4.1.tar.gz',
                tar: Buffer.from('t'),
                serial: 1,
                notes: 'n',
            }),
        ).toThrow(/not mabel-2\.4\.0\.tar\.gz/);
        expect(() =>
            linuxManifestText({
                version: '2.4.0',
                tarName: 'mabel-2.4.0.tar.gz',
                tar: Buffer.from('t'),
                serial: 0,
                notes: 'n',
            }),
        ).toThrow(/serial is 1 or more/);
        fs.rmSync(path.join(repo, 'release/mabel-2.4.0.tar.gz'));
        expect(() => buildLinuxManifest(repo, 'n')).toThrow(/ENOENT/);
    });

    it('LINUXINSTALL-20: is signed by the release key as its own kind, which the daemon’s updater and the Windows kind both refuse', async () => {
        const { releasePublic, releasePem } = await maintainerKeys();
        builtRepo('2.4.0');
        buildManifest(repo, NOTES);
        buildLinuxManifest(repo, NOTES);
        const dir = path.join(tmp, 'artifact');
        fs.mkdirSync(dir);
        for (const name of ['update-manifest.json', 'linux-manifest.json'])
            fs.copyFileSync(path.join(repo, 'release', name), path.join(dir, name));
        signRelease(repo, dir, {
            env: { MABEL_RELEASE_KEY: releasePem },
            nowMs: NOW,
            tag: 'v2.4.0',
        });
        const entry = fs.readFileSync(path.join(dir, 'linux-manifest.json'));
        const sig = fs.readFileSync(path.join(dir, 'linux-manifest.json.sig'));
        expect(() =>
            verifyFile('linuxManifest', entry, sig.toString(), releasePublic),
        ).not.toThrow();
        expect(() => verifyFile('manifest', entry, sig.toString(), releasePublic)).toThrow(
            /does not verify/,
        );
        expect(() => verifyFile('statement', entry, sig.toString(), releasePublic)).toThrow(
            /does not verify/,
        );
        /* the Linux updater takes the entry the release tools make, and no other kind's signature on it */
        const made = { releaseKey: releasePublic, serial: 1 };
        expect(checkLinuxEntry({ bytes: entry, signature: sig }, made)).toMatchObject({
            version: '2.4.0',
            tarball: { size: fs.statSync(path.join(repo, 'release/mabel-2.4.0.tar.gz')).size },
        });
        const asManifest = fs.readFileSync(path.join(dir, 'update-manifest.json.sig'));
        expect(() => checkLinuxEntry({ bytes: entry, signature: asManifest }, made)).toThrow(
            UpdateRefused,
        );
        /* the Windows manifest's signature is no Linux entry's, and the Windows updater never takes the entry */
        const windowsSig = fs.readFileSync(path.join(dir, 'update-manifest.json.sig'));
        expect(() =>
            verifyFile('linuxManifest', entry, windowsSig.toString(), releasePublic),
        ).toThrow(/does not verify/);
        expect(() => checkManifest(entry, sig, releasePublic)).toThrow(UpdateRefused);
    });

    it('LINUXINSTALL-20: the signer signs only this checkout’s entry: tag, product, version, serial, name and address, never a rehearsal’s or a missing one', async () => {
        const { releasePem } = await maintainerKeys();
        builtRepo('2.4.0');
        buildManifest(repo, NOTES);
        buildLinuxManifest(repo, NOTES);
        const dir = path.join(tmp, 'artifact');
        fs.mkdirSync(dir);
        fs.copyFileSync(
            path.join(repo, 'release/update-manifest.json'),
            path.join(dir, 'update-manifest.json'),
        );
        const env = { MABEL_RELEASE_KEY: releasePem };
        const sign = () => signRelease(repo, dir, { env, nowMs: NOW, tag: 'v2.4.0' });
        expect(sign).toThrow(/ENOENT/);
        const good = JSON.parse(read('release/linux-manifest.json').toString());
        const file = path.join(dir, 'linux-manifest.json');
        const attempt = (value: unknown) => {
            fs.writeFileSync(file, JSON.stringify(value));
            return sign;
        };
        expect(attempt({ ...good, product: 'x' })).toThrow(/product isn't this checkout's/);
        expect(attempt({ ...good, version: '2.4.1' })).toThrow(/version isn't this checkout's/);
        expect(attempt({ ...good, serial: 2 })).toThrow(/serial isn't this checkout's/);
        expect(
            attempt({ ...good, tarball: { ...good.tarball, name: 'mabel-2.4.1.tar.gz' } }),
        ).toThrow(/tarball isn't this release's/);
        expect(
            attempt({ ...good, tarball: { ...good.tarball, url: 'https://example.org/x.tar.gz' } }),
        ).toThrow(/tarball isn't this release's/);
        expect(attempt({ ...good, tarball: { ...good.tarball, sha256: 'zz' } })).toThrow(
            /tarball isn't this release's/,
        );
        expect(attempt({ ...good, notes: REHEARSAL_NOTES })).toThrow(/is a rehearsal's/);
        fs.writeFileSync(file, 'not json');
        expect(sign).toThrow(/isn't JSON/);
        expect(() =>
            checkLinuxManifestIsOurs(repo, Buffer.from(JSON.stringify(good)), 'v2.4.1'),
        ).toThrow(/isn't package\.json's v2\.4\.0/);
        /* nothing signed along the way */
        expect(fs.existsSync(`${file}.sig`)).toBe(false);
        expect(fs.existsSync(path.join(dir, 'update-manifest.json.sig'))).toBe(false);
    });
});

describe('the built-in root key', () => {
    it('UPDATES-02: the formatter skips the signed key files, whose signature covers their exact bytes', async () => {
        const { getFileInfo } = await import('prettier');
        const ignorePath = path.join(REPO, '.prettierignore');
        for (const name of ['root.json', 'release-key.json', 'release-key.json.sig'])
            expect(
                (await getFileInfo(path.join(REPO, 'deploy/update-keys', name), { ignorePath }))
                    .ignored,
                name,
            ).toBe(true);
    });
    it('UPDATES-07: root.json holds null or a 32-byte key; anything else fails the build', () => {
        expect(
            readRootKey(fs.readFileSync(path.join(REPO, 'deploy/update-keys/root.json'), 'utf8')),
        ).toSatisfy((k: string | null) => k === null || /^[A-Za-z0-9+/]{43}=$/.test(k));
        expect(readRootKey('{"publicKey": null}')).toBeNull();
        expect(() => readRootKey('{"publicKey": "abc"}')).toThrow(/32 bytes/);
        expect(() => readRootKey('{"publicKey": null, "x": 1}')).toThrow(/only/);
        const bundler = fs.readFileSync(path.join(REPO, 'scripts/bundle-daemon.mjs'), 'utf8');
        expect(bundler).toMatch(
            /readRootKey\(\s*fs\.readFileSync\(path\.join\(root, 'deploy\/update-keys\/root\.json'\)/,
        );
        expect(bundler).toMatch(/__MABEL_UPDATE_ROOT_KEY__: JSON\.stringify\(updateRootKey\)/);
    });

    it('UPDATES-13: a statement lasts 1 to 400 days, never more', async () => {
        expect(notAfterDate(NOW, 400)).toBe('2028-01-21');
        expect(notAfterDate(NOW, 1)).toBe('2026-12-18');
        for (const days of [0, 401, 1.5]) expect(() => notAfterDate(NOW, days)).toThrow(/1 to 400/);
        await expect(maintainerKeys({ days: '401' })).rejects.toThrow(/1 to 400/);
    });

    it('UPDATES-13: statements made by the tool carry a serial, a key or null, and an end date', () => {
        expect(() => statementText(0, null, '2027-01-01')).toThrow(/serial/);
        expect(() => statementText(1, null, '1 Jan')).toThrow(/YYYY-MM-DD/);
        expect(JSON.parse(statementText(2, null, '2027-01-01'))).toEqual({
            format: 1,
            serial: 2,
            releaseKey: null,
            notAfter: '2027-01-01',
        });
    });
});
