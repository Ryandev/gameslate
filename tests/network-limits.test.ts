import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * Policy scans over the daemon's sources (#233): a request's body is read only by
 * `readRequestBody` (NETWORK-17), and every http or https server is made with
 * `HTTP_SERVER_LIMITS` (NETWORK-18). Both take the tracked files and the new ones git doesn't
 * ignore (testing.md, "Policy scans").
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

/* reading an incoming request's stream any way but through the one reader */
const RAW_BODY_READS = [
    /\b(?:req|request)\s*\.\s*(?:on|once|addListener)\(\s*['"`](?:data|readable)['"`]/,
    /\bof\s+(?:req|request)\b/,
    /\b(?:req|request)\s*\.\s*(?:pipe|read|setEncoding)\(/,
    /\b(?:req|request)\s*\[\s*Symbol\.asyncIterator/,
    /stream\/consumers/,
];

function rawBodyReads(root: string, env?: NodeJS.ProcessEnv): string[] {
    const found: string[] = [];
    for (const file of sourceFiles(root, env)) {
        if (file === BODY_READER) continue;
        fs.readFileSync(path.join(root, file), 'utf8')
            .split('\n')
            .forEach((line, i) => {
                if (RAW_BODY_READS.some(re => re.test(line))) found.push(`${file}:${i + 1}`);
            });
    }
    return found;
}

/* `http.createServer(` / `https.createServer(` whose arguments don't name the limits */
const SERVER_MAKER = /\bhttps?\.createServer\(([^;]*?)\)\s*;/gs;

function unlimitedServers(root: string, env?: NodeJS.ProcessEnv): string[] {
    const found: string[] = [];
    for (const file of sourceFiles(root, env)) {
        const text = fs.readFileSync(path.join(root, file), 'utf8');
        for (const m of text.matchAll(SERVER_MAKER)) {
            if (!(m[1] ?? '').includes('HTTP_SERVER_LIMITS'))
                found.push(`${file}:${text.slice(0, m.index).split('\n').length}`);
        }
    }
    return found;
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
        ])
            inTempRepo(route(body), dir =>
                expect(rawBodyReads(dir, outsideGit)).toEqual([`${DAEMON_SRC}/x/route.ts:2`]),
            );
    });
});

describe('NETWORK-18: servers', () => {
    it('every http and https server in the daemon is made with the limits', () => {
        expect(unlimitedServers(ROOT)).toEqual([]);
    });
    it('catches a server made without them, in a new file', () => {
        inTempRepo(
            {
                [`${DAEMON_SRC}/a.ts`]: 'const s = http.createServer();\n',
                [`${DAEMON_SRC}/b.ts`]: 'const s = https.createServer({ ...creds });\n',
                [`${DAEMON_SRC}/c.ts`]: 'const s = http.createServer(HTTP_SERVER_LIMITS);\n',
            },
            dir =>
                expect(unlimitedServers(dir, outsideGit).sort()).toEqual([
                    `${DAEMON_SRC}/a.ts:1`,
                    `${DAEMON_SRC}/b.ts:1`,
                ]),
        );
    });
});
