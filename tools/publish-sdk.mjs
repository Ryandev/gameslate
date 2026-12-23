#!/usr/bin/env node
/*
 * Publishes `@gameslate/sdk`, confirms the registry lists the version, and only then tags
 * `sdk-vX.Y.Z` (docs/specs/publish-sdk.md). Why: on 2026-12-21 the publish was piped through grep
 * and tail to keep the token out of the output; that hid its failure (a worktree with no
 * install), and the tag went out for a version npm didn't have (#204).
 *
 * The publish's exit status is read, never a pipe's; its output is shown with the token blanked.
 * The registry can take 20 minutes or more to list a new version, and a second publish then fails
 * with a 409 "Cannot publish over previously staged version": that means it is already on its
 * way, so the tool waits for it instead of failing.
 *
 *   yarn publish:sdk      # after bumping packages/sdk/package.json and SDK_VERSION, on main
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

export const REGISTRY_URL = 'https://registry.npmjs.org';
export const PACKAGE_NAME = '@gameslate/sdk';
export const TOKEN_VARIABLE = 'NPMJS_ACCESS_TOKEN';
export const ENV_FILE = '.env.agent';
export const REGISTRY_WAIT_MS = 45 * 60_000;
export const POLL_MS = 30_000;
export const STAGED_MESSAGE = 'Cannot publish over previously staged version';
export const TAG_MESSAGE_PREFIX = 'sdk';

/** The version `SDK_VERSION` declares in the sdk's source text; undefined when it has none. */
export function sdkVersionIn(source) {
    return /export const SDK_VERSION = '([^']+)'/.exec(source)?.[1];
}

/** The registry's address for one version of the package (the scope's slash encoded). */
export function versionUrl(registry, version) {
    return `${registry.replace(/\/+$/, '')}/${PACKAGE_NAME.replace('/', '%2f')}/${version}`;
}

/** `text` with every occurrence of `secret` blanked. */
export function redact(text, secret) {
    return secret ? text.split(secret).join('***') : text;
}

/** The token named in the env file's text; throws naming the variable, never the value. */
export function readToken(envText, file) {
    const token = parseEnv(envText)[TOKEN_VARIABLE];
    if (!token) throw new Error(`${TOKEN_VARIABLE} is not set in ${file}`);
    return token;
}

/** The problem that stops a publish before it starts, else undefined. */
export function preflightProblem({ packageVersion, sdkVersion, dirty, onMain, tagExists, tag }) {
    if (sdkVersion === undefined) return 'SDK_VERSION was not found in the sdk source';
    if (packageVersion !== sdkVersion) {
        return `packages/sdk/package.json says ${packageVersion} but SDK_VERSION says ${sdkVersion}: bump both`;
    }
    if (dirty) return 'the working tree has uncommitted changes: publish from a clean commit';
    if (!onMain) return 'HEAD is not a commit on origin/main: land the bump first';
    if (tagExists) return `${tag} already exists: this version was tagged already`;
    return undefined;
}

/**
 * Polls `statusOf(url)` until the registry answers 200 for the version: true. A 404, a 429, a 5xx
 * or a failed request is "not yet" (a new version takes 20 minutes or more to list, and the
 * publish already worked); any other status throws.
 * Gives up, throwing, once `waitMs` of the injected clock has passed.
 */
export async function waitForVersion(url, deps, waitMs = REGISTRY_WAIT_MS) {
    const deadline = deps.now() + waitMs;
    let last = 'no answer yet';
    for (;;) {
        try {
            const status = await deps.statusOf(url);
            if (status === 200) return true;
            if (status !== 404 && status !== 429 && status < 500) {
                throw new Error(`the registry answered ${status} for ${url}`);
            }
            last = String(status);
        } catch (error) {
            /* Recovered: a dropped request is retried until the deadline; a refusal other than 404 is rethrown. */
            if (error instanceof Error && error.message.startsWith('the registry answered')) {
                throw error;
            }
            last = error instanceof Error ? error.message : String(error);
        }
        if (deps.now() >= deadline) {
            throw new Error(
                `${url} was not listed within ${Math.round(waitMs / 60_000)} minutes (last: ${last}): ` +
                    'nothing is tagged. Run the tool again later; it waits for the same version',
            );
        }
        deps.log(`not listed yet (${last}); checking again in ${Math.round(POLL_MS / 1000)}s`);
        await deps.sleep(POLL_MS);
    }
}

/**
 * deps: `readFile`, `git(args) → {status, stdout}`, `publish(env) → {status, stdout, stderr}`,
 * `statusOf(url) → status`, `gitHeadOf(url) → sha | undefined`, `removeBuildOutput()`, `sleep`, `now`, `log`, `registry`, `sdkDir`, `envFile`.
 * Returns the tag made. An existing tag is refused up front, so a tag is made only after the
 * registry listed the version.
 */
export async function publishSdk(deps) {
    const packageVersion = JSON.parse(
        deps.readFile(path.join(deps.sdkDir, 'package.json')),
    ).version;
    const sdkVersion = sdkVersionIn(
        deps.readFile(path.join(deps.sdkDir, 'src/plugin-package/min-sdk.ts')),
    );
    const tag = `sdk-v${packageVersion}`;
    const git = args => deps.git(args);
    /* HEAD is read once: the wait can last 45 minutes in a checkout others commit to */
    const head = git(['rev-parse', 'HEAD']);
    const sha = head.stdout.trim();
    if (head.status !== 0 || !sha) throw new Error(`git rev-parse HEAD failed: ${head.stdout}`);
    const problem = preflightProblem({
        packageVersion,
        sdkVersion,
        dirty: git(['status', '--porcelain']).stdout.trim() !== '',
        onMain: git(['merge-base', '--is-ancestor', sha, 'origin/main']).status === 0,
        tagExists: git(['rev-parse', '--verify', '-q', `refs/tags/${tag}`]).status === 0,
        tag,
    });
    if (problem) throw new Error(problem);

    const url = versionUrl(deps.registry, packageVersion);
    /* the registry records the commit a version was published from: it must be the one to tag */
    const confirmCommit = async () => {
        const recorded = await deps.gitHeadOf(url);
        if (recorded !== sha) {
            throw new Error(
                `${PACKAGE_NAME}@${packageVersion} on the registry was published from ` +
                    `${recorded ?? 'no recorded commit'}, not ${sha}: nothing is tagged`,
            );
        }
    };
    if ((await deps.statusOf(url)) === 200) {
        deps.log(`${PACKAGE_NAME}@${packageVersion} is already on the registry: not publishing`);
    } else {
        let token;
        try {
            token = readToken(deps.readFile(deps.envFile), deps.envFile);
        } catch (error) {
            if (error instanceof Error && error.message.endsWith('does not exist')) {
                throw new Error(`${TOKEN_VARIABLE} is not set: ${error.message}`, { cause: error });
            }
            throw error;
        }
        /* old build output is not deleted by the build, and git status doesn't show ignored files */
        deps.removeBuildOutput();
        const leftover = git([
            'ls-files',
            '-o',
            '-i',
            '--exclude-standard',
            '--',
            'packages/sdk/build',
            'packages/sdk/bin',
            'packages/sdk/template',
        ]).stdout.trim();
        if (leftover) {
            throw new Error(`untracked files would be published (delete them first):\n${leftover}`);
        }
        const result = deps.publish({ YARN_NPM_AUTH_TOKEN: token });
        const output = redact(`${result.stdout}${result.stderr}`, token);
        if (output.trim()) deps.log(output.trimEnd());
        if (result.status !== 0) {
            if (!output.includes(STAGED_MESSAGE)) {
                throw new Error(`the publish failed (exit ${result.status}): nothing is tagged`);
            }
            deps.log('the registry already has this version staged: waiting for it to be listed');
        }
        await waitForVersion(url, deps);
    }
    await confirmCommit();

    const made = git(['tag', '-a', tag, '-m', `${TAG_MESSAGE_PREFIX} ${packageVersion}`, sha]);
    if (made.status !== 0) throw new Error(`git tag ${tag} failed: ${made.stdout}`);
    deps.log(`tagged ${tag} at ${sha}; push it with: git push origin ${tag}`);
    return tag;
}

/** The real thing: git, yarn and fetch in this checkout, the env file at the repo root. */
export function realDeps(root, registry = REGISTRY_URL) {
    const sdkDir = path.join(root, 'packages/sdk');
    return {
        readFile: file => {
            const full = path.isAbsolute(file) ? file : path.join(root, file);
            if (!existsSync(full)) throw new Error(`${full} does not exist`);
            return readFileSync(full, 'utf8');
        },
        git: args => {
            const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
            return { status: r.status ?? 1, stdout: `${r.stdout ?? ''}${r.stderr ?? ''}` };
        },
        publish: env => {
            const r = spawnSync('yarn', ['npm', 'publish', '--access', 'public'], {
                cwd: sdkDir,
                encoding: 'utf8',
                stdio: ['ignore', 'pipe', 'pipe'],
                env: { ...process.env, ...env },
            });
            return { status: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
        },
        statusOf: async url => (await fetch(url)).status,
        gitHeadOf: async url => {
            const body = await (await fetch(url)).json();
            return typeof body?.gitHead === 'string' ? body.gitHead : undefined;
        },
        removeBuildOutput: () => rmSync(path.join(sdkDir, 'lib'), { recursive: true, force: true }),
        sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
        now: () => performance.now(),
        log: line => console.log(line),
        registry,
        sdkDir,
        envFile: path.join(root, ENV_FILE),
    };
}

async function main() {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    try {
        await publishSdk(realDeps(root));
    } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exit(1);
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
