import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
    POLL_MS,
    REGISTRY_WAIT_MS,
    STAGED_MESSAGE,
    publishSdk,
    realDeps,
    redact,
    versionUrl,
    type PublishDeps,
} from '../tools/publish-sdk.mjs';

const TOKEN = 'npm_secret_token_value';
const SOURCE = "export const SDK_VERSION = '1.2.3';\n";

interface Setup {
    packageVersion?: string;
    sdkSource?: string;
    dirty?: boolean;
    onMain?: boolean;
    tagExists?: boolean;
    envText?: string;
    publish?: { status: number; stdout?: string; stderr?: string };
    /* registry status per check, the last one repeating; or a function of the clock */
    statuses?: number[];
}

/* every dependency faked: a clock only the fake sleep moves, a git that records, a registry script */
function fakes(setup: Setup = {}) {
    const calls: string[] = [];
    const logs: string[] = [];
    const publishEnvs: Record<string, string>[] = [];
    let clock = 0;
    let checks = 0;
    const statuses = setup.statuses ?? [200];
    const deps: PublishDeps = {
        readFile: file => {
            if (file.endsWith('package.json')) {
                return JSON.stringify({ version: setup.packageVersion ?? '1.2.3' });
            }
            if (file.endsWith('min-sdk.ts')) return setup.sdkSource ?? SOURCE;
            return setup.envText ?? `NPMJS_ACCESS_TOKEN=${TOKEN}\n`;
        },
        git: args => {
            calls.push(`git ${args.join(' ')}`);
            if (args[0] === 'status') return { status: 0, stdout: setup.dirty ? ' M x\n' : '' };
            if (args[0] === 'merge-base')
                return { status: setup.onMain === false ? 1 : 0, stdout: '' };
            if (args[0] === 'rev-parse') return { status: setup.tagExists ? 0 : 1, stdout: '' };
            return { status: 0, stdout: '' };
        },
        publish: env => {
            calls.push('publish');
            publishEnvs.push(env);
            const p = setup.publish ?? { status: 0 };
            return { status: p.status, stdout: p.stdout ?? '', stderr: p.stderr ?? '' };
        },
        statusOf: () => {
            calls.push('registry');
            return Promise.resolve(statuses[Math.min(checks++, statuses.length - 1)] ?? 404);
        },
        sleep: ms => {
            clock += ms;
            return Promise.resolve();
        },
        now: () => clock,
        log: line => logs.push(line),
        registry: 'http://registry.test',
        sdkDir: 'packages/sdk',
        envFile: '.env.agent',
    };
    return { deps, calls, logs, publishEnvs };
}

const tagged = (calls: string[]) => calls.some(c => c.startsWith('git tag'));

describe('publish-sdk', () => {
    it('PUBSDK-01: refuses a version mismatch, a dirty tree, a commit off main, an existing tag', async () => {
        const cases: [Setup, RegExp][] = [
            [{ packageVersion: '1.2.4' }, /1\.2\.4 but SDK_VERSION says 1\.2\.3/],
            [{ sdkSource: 'nothing' }, /SDK_VERSION was not found/],
            [{ dirty: true }, /uncommitted changes/],
            [{ onMain: false }, /not a commit on origin\/main/],
            [{ tagExists: true }, /sdk-v1\.2\.3 already exists/],
        ];
        for (const [setup, message] of cases) {
            const f = fakes(setup);
            await expect(publishSdk(f.deps)).rejects.toThrow(message);
            expect(f.calls).not.toContain('publish');
            expect(f.calls).not.toContain('registry');
            expect(tagged(f.calls)).toBe(false);
        }
    });

    it('PUBSDK-02: the token reaches only the publish, and the output shows it blanked', async () => {
        const f = fakes({
            statuses: [404, 200],
            publish: { status: 0, stdout: `ok ${TOKEN}`, stderr: `warn ${TOKEN}` },
        });
        await publishSdk(f.deps);
        expect(f.publishEnvs).toEqual([{ YARN_NPM_AUTH_TOKEN: TOKEN }]);
        const shown = f.logs.join('\n');
        expect(shown).toContain('ok ***');
        expect(shown).not.toContain(TOKEN);
        expect(redact(`a ${TOKEN} b ${TOKEN}`, TOKEN)).toBe('a *** b ***');
    });

    it('PUBSDK-02: a missing token is refused by name, before publishing', async () => {
        const f = fakes({ envText: 'OTHER=1\n' });
        await expect(publishSdk(f.deps)).rejects.toThrow('NPMJS_ACCESS_TOKEN is not set');
        expect(f.calls).not.toContain('publish');
    });

    it('PUBSDK-03: a failed publish makes no tag, and the failure is not hidden', async () => {
        const f = fakes({
            statuses: [404],
            publish: { status: 1, stderr: `Usage Error: no install, token ${TOKEN}` },
        });
        await expect(publishSdk(f.deps)).rejects.toThrow(/publish failed \(exit 1\)/);
        expect(tagged(f.calls)).toBe(false);
        expect(f.logs.join('\n')).toContain('Usage Error: no install');
        expect(f.logs.join('\n')).not.toContain(TOKEN);
    });

    it('PUBSDK-04: tags only after the registry lists the version', async () => {
        const f = fakes({ statuses: [404, 404, 404, 200] });
        await expect(publishSdk(f.deps)).resolves.toBe('sdk-v1.2.3');
        const last = f.calls.lastIndexOf('registry');
        expect(f.calls.indexOf('git tag -a sdk-v1.2.3 -m sdk 1.2.3')).toBeGreaterThan(last);
        expect(f.calls.filter(c => c === 'registry')).toHaveLength(4);
    });

    it('PUBSDK-04: a registry that never lists it fails at the deadline of the injected clock, no tag', async () => {
        const f = fakes({ statuses: [404] });
        await expect(publishSdk(f.deps)).rejects.toThrow(/not listed within 45 minutes/);
        expect(tagged(f.calls)).toBe(false);
        /* the first check, then one per poll until the clock passed the wait */
        expect(f.calls.filter(c => c === 'registry')).toHaveLength(
            1 + Math.ceil(REGISTRY_WAIT_MS / POLL_MS) + 1,
        );
    });

    it('PUBSDK-04: a registry answer other than 200 or 404 fails with no tag', async () => {
        const f = fakes({ statuses: [404, 500] });
        await expect(publishSdk(f.deps)).rejects.toThrow('the registry answered 500');
        expect(tagged(f.calls)).toBe(false);
    });

    it('PUBSDK-05: a 409 "previously staged" waits for the listing, then tags', async () => {
        const f = fakes({
            statuses: [404, 404, 200],
            publish: { status: 1, stderr: `YN0035: ${STAGED_MESSAGE} 1.2.3 (409)` },
        });
        await expect(publishSdk(f.deps)).resolves.toBe('sdk-v1.2.3');
        expect(f.logs.join('\n')).toContain('already has this version staged');
    });

    it('PUBSDK-05: a version already listed is not published again, only tagged', async () => {
        const f = fakes({ statuses: [200] });
        await publishSdk(f.deps);
        expect(f.calls).not.toContain('publish');
        expect(tagged(f.calls)).toBe(true);
    });
});

describe('publish-sdk against a fake registry server', () => {
    let server: http.Server | undefined;
    afterEach(async () => {
        const open = server;
        server = undefined;
        if (open) await new Promise(resolve => open.close(resolve));
    });

    async function registry(answer: (url: string) => number): Promise<string> {
        const s = http.createServer((req, res) => {
            res.statusCode = answer(req.url ?? '');
            res.end('{}');
        });
        server = s;
        await new Promise<void>(resolve => s.listen(0, '127.0.0.1', resolve));
        return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
    }

    it('PUBSDK-04: a registry that refuses the version over HTTP leaves no tag', async () => {
        const seen: string[] = [];
        const base = await registry(url => {
            seen.push(url);
            return 404;
        });
        const f = fakes({ statuses: [] });
        const real = realDeps('/nonexistent', base);
        f.deps.statusOf = version => real.statusOf(version);
        f.deps.registry = base;
        await expect(publishSdk(f.deps)).rejects.toThrow(/not listed within/);
        expect(tagged(f.calls)).toBe(false);
        expect(seen[0]).toBe('/@gameslate%2fsdk/1.2.3');
    });

    it('PUBSDK-04: the same registry listing the version lets the tag be made', async () => {
        const base = await registry(() => 200);
        const f = fakes();
        const real = realDeps('/nonexistent', base);
        f.deps.statusOf = version => real.statusOf(version);
        f.deps.registry = base;
        await expect(publishSdk(f.deps)).resolves.toBe('sdk-v1.2.3');
        expect(versionUrl(`${base}/`, '1.2.3')).toBe(`${base}/@gameslate%2fsdk/1.2.3`);
    });
});
