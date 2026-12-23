import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

/*
 * Two guards over the daemon's sources (#233).
 *
 * NETWORK-17, a scan: a request's body is read only by `readRequestBody`. It catches a stream
 * named `req` or `request` read by `data`/`readable`, `for await`, `pipe`, `read`, `setEncoding`,
 * `pipeline(req, ...)` or `stream/consumers`, over a line break too; it cannot see a request
 * under another name. It takes the tracked files and the new ones git doesn't ignore (testing.md,
 * "Policy scans").
 *
 * NETWORK-18, a lint rule: every http and https server comes from `makeHttpServer` or
 * `makeHttpsServer`, so it carries the slow-client limits; ESLint refuses `createServer` (called
 * on anything but `net`, or imported) and `new http.Server` anywhere else in the daemon's sources.
 * The test runs the real config on code linted as a daemon file.
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const DAEMON_SRC = 'packages/daemon/src';
const BODY_READER = 'packages/daemon/src/config/boundaries.ts';
const TEST_FILE = /\.test\.tsx?$|\/testing\//;

/* a temporary repo's git calls take none of the GIT_* a pre-commit hook sets */
const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);

function sourceFiles(root: string, env: NodeJS.ProcessEnv = process.env): string[] {
    return execFileSync(
        'git',
        ['ls-files', '--cached', '--others', '--exclude-standard', '--', DAEMON_SRC],
        { cwd: root, encoding: 'utf8', env },
    )
        .split('\n')
        .filter(f => f.endsWith('.ts') && !TEST_FILE.test(f));
}

/* reading an incoming request's stream any way but through the one reader; `\s*` spans a line
 * break, and each pattern is matched over the whole file */
const REQ = String.raw`(?:req|request)`;
const RAW_BODY_READS = [
    new RegExp(
        String.raw`\b${REQ}\s*\.\s*(?:on|once|addListener)\(\s*['"\`](?:data|readable)['"\`]`,
    ),
    new RegExp(String.raw`\bof\s+${REQ}\b`),
    new RegExp(String.raw`\b${REQ}\s*\.\s*(?:pipe|read|setEncoding)\(`),
    new RegExp(String.raw`\b${REQ}\s*\[\s*Symbol\.asyncIterator`),
    new RegExp(String.raw`\b(?:pipeline|finished)\(\s*${REQ}\b`),
    /stream\/consumers/,
];

function rawBodyReads(root: string, env?: NodeJS.ProcessEnv): string[] {
    const found: string[] = [];
    for (const file of sourceFiles(root, env)) {
        if (file === BODY_READER) continue;
        const text = fs.readFileSync(path.join(root, file), 'utf8');
        for (const re of RAW_BODY_READS) {
            const hit = re.exec(text);
            if (hit) found.push(`${file}:${text.slice(0, hit.index).split('\n').length}`);
        }
    }
    return [...new Set(found)];
}

function inTempRepo(files: Record<string, string>, check: (dir: string) => void): void {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-network-limits-'));
    try {
        execFileSync('git', ['init', '-q'], { cwd: dir, env: outsideGit });
        for (const [name, text] of Object.entries(files)) {
            fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
            fs.writeFileSync(path.join(dir, name), text);
        }
        check(dir);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

describe('NETWORK-17: request bodies', () => {
    it('no daemon source reads a request another way than readRequestBody', () => {
        expect(rawBodyReads(ROOT)).toEqual([]);
        expect(sourceFiles(ROOT)).toContain(BODY_READER);
    });
    it('catches each other way, in a new file git does not yet track', () => {
        const route = (body: string): Record<string, string> => ({
            [`${DAEMON_SRC}/x/route.ts`]: `export const r = (req: any) => {\n${body}\n};\n`,
            [BODY_READER]: "req.on('data', () => 1);\n",
        });
        for (const body of [
            "req.on('data', c => c);",
            'req.once("readable", () => 1);',
            'for await (const c of req) c;',
            'req.pipe(out);',
            'req.setEncoding("utf8");',
            'pipeline(req, out);',
            'req\n    .on("data", c => c);',
        ])
            inTempRepo(route(body), dir =>
                expect(rawBodyReads(dir, outsideGit)).toEqual([`${DAEMON_SRC}/x/route.ts:2`]),
            );
    });
});

describe('NETWORK-18: servers', () => {
    const eslint = new ESLint({ cwd: ROOT });
    /* type-aware linting starts a TypeScript service: slow on a loaded machine, not a budget */
    const LINT_TIMEOUT_MS = 60_000;
    /* the real config, with the code linted as this daemon file or another */
    const ROUTE_FILE = 'packages/daemon/src/network/access.ts';
    const DOOR_FILE = 'packages/daemon/src/network/request-limits.ts';
    const FAKES_FILE = 'packages/daemon/src/testing/route-server.ts';

    async function serverRuleErrors(file: string, code: string): Promise<number> {
        const [result] = await eslint.lintText(code, { filePath: path.join(ROOT, file) });
        return (result?.messages ?? []).filter(
            m => m.severity === 2 && m.message.includes('makeHttpServer'),
        ).length;
    }

    it.each([
        [
            'http.createServer',
            "import http from 'node:http';\nexport const s = http.createServer();",
        ],
        [
            'https.createServer',
            "import https from 'node:https';\nexport const s = https.createServer({});",
        ],
        [
            'an imported createServer',
            "import { createServer } from 'node:http';\nexport const s = createServer();",
        ],
        [
            'createServer under another name',
            "import h from 'node:http';\nexport const s = h.createServer();",
        ],
        ['new http.Server', "import http from 'node:http';\nexport const s = new http.Server();"],
        [
            'an imported Server, made',
            "import { Server } from 'node:https';\nexport const s = new Server({});",
        ],
    ])(
        'refuses %s in a daemon source',
        async (_what, code) => {
            expect(await serverRuleErrors(ROUTE_FILE, code)).toBeGreaterThan(0);
        },
        LINT_TIMEOUT_MS,
    );

    it(
        'takes what is not a request server, and the door and the fakes',
        async () => {
            const net = "import net from 'node:net';\nexport const s = net.createServer();";
            const type =
                "import type { Server } from 'node:http';\nexport type S = Server;\nexport type T = import('node:https').Server;";
            const made = "import http from 'node:http';\nexport const s = http.createServer();";
            expect(await serverRuleErrors(ROUTE_FILE, net)).toBe(0);
            expect(await serverRuleErrors(ROUTE_FILE, type)).toBe(0);
            expect(await serverRuleErrors(DOOR_FILE, made)).toBe(0);
            expect(await serverRuleErrors(FAKES_FILE, made)).toBe(0);
        },
        LINT_TIMEOUT_MS,
    );

    it('makes its servers through the door: the daemon has no other createServer', () => {
        /* the rule's own reach: what ESLint refuses elsewhere is only the door's, listed here */
        const makers = sourceFiles(ROOT).filter(file =>
            /\b(?:https?\.createServer|new https?\.Server)\b/.test(
                fs.readFileSync(path.join(ROOT, file), 'utf8'),
            ),
        );
        expect(makers).toEqual([DOOR_FILE]);
    });
});
