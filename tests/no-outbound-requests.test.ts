import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * PRINCIPLES-05: GameSlate makes no network request PRINCIPLES.md (principle 4) doesn't list. This
 * scans the source of the daemon, sources, web, sdk and drive packages, tracked and new
 * (`git ls-files --cached --others --exclude-standard`, testing.md "Policy scans"), for the ways
 * code reaches a network: `fetch` (a relative address aside, which asks the page's own PC), the
 * global `fetch` handed on as a value, http(s) get/request, net/tls connect, net.Socket, dgram
 * sockets, node:dns, undici, new WebSocket, XMLHttpRequest, EventSource and sendBeacon. A call in
 * a file ALLOWED doesn't name, or more calls than it names, fails with `file:line`; so does an
 * entry that lists calls the file no longer makes.
 *
 * A net, not a proof: it reads one file's text, so a call built from pieces, a request a
 * dependency makes, and an <img> or <link> the page loads from another address get past it.
 * Not scanned: tests, `testing/` folders (fakes for tests), Markdown, plugins, deploy/. The
 * security audit (.claude/skills/security-audit) and review-security look for the rest.
 */
const ROOT = path.resolve(import.meta.dirname, '..');

type Allowed = { readonly calls: number; readonly why: string };

const LAN = 'never leaves this computer or its local network, so is not a request to the internet';
const SAME_PC = 'asks the PC this page came from, not the internet';
const USER_AI =
    'principle 4, Chat: "your device talks to the AI you chose" (CHAT-03), straight from the page';

/** File -> how many network calls it may make, and why that is within PRINCIPLES.md. */
export const ALLOWED: Readonly<Record<string, Allowed>> = {
    /* the daemon: every request to the internet goes through publicOnlyFetch (https, public hosts) */
    'packages/daemon/src/cli/cli.ts': {
        calls: 2,
        why: 'principle 4 list: the one place the global fetch and node:dns meet, wrapped in publicOnlyFetch for plugin installs, update checks and guide sites',
    },
    'packages/daemon/src/assets/downloads.ts': {
        calls: 1,
        why: 'principle 4, "Files a plugin pins": the global fetch wrapped in publicOnlyFetch, refused unless the fingerprint matches',
    },
    'packages/daemon/src/loopback-commands.ts': {
        calls: 4,
        why: `\`gameslate status\`, \`open\` and the like ask the running copy on 127.0.0.1: ${LAN}`,
    },
    'packages/daemon/src/config/running-copy.ts': {
        calls: 1,
        why: `asks the copy of GameSlate already running, on 127.0.0.1: ${LAN}`,
    },
    'packages/daemon/src/updates/put-back.ts': {
        calls: 1,
        why: `asks this daemon's own /healthz on 127.0.0.1 after an update: ${LAN}`,
    },
    'packages/daemon/src/attach/launch-wrapper.ts': {
        calls: 1,
        why: `a unix socket to the daemon on this computer: ${LAN}`,
    },
    'packages/daemon/src/network/mdns.ts': {
        calls: 1,
        why: `answers "gameslate-<name>.local" on the local network's multicast address (principle 5: sharing is yours to turn on): ${LAN}`,
    },
    /* sources and sdk: reading an emulator that runs on this computer */
    'packages/sources/src/platforms/common/netcmd-link.ts': {
        calls: 1,
        why: `a UDP socket bound to 127.0.0.1 to read a RetroArch running on this computer (principle 1, reads only): ${LAN}`,
    },
    'packages/sdk/src/host/udp-ports.ts': {
        calls: 1,
        why: `binds a UDP port on this computer to see whether it is free: ${LAN}`,
    },
    /* drive: the developer tool of principle 4's carve-out (#337) */
    'packages/drive/src/common/windows-bizhawk-host.ts': {
        calls: 1,
        why: 'principle 4 carve-out: `gameslate drive` downloads BizHawk from GitHub when you ask it to run one (#337)',
    },
    'packages/drive/src/common/retroarch-command.ts': {
        calls: 1,
        why: `\`gameslate drive\` (principle 4 carve-out, #337) sends commands to its own RetroArch by UDP on this computer: ${LAN}`,
    },
    'packages/drive/src/common/retroarch-pad.ts': {
        calls: 1,
        why: `\`gameslate drive\` (principle 4 carve-out, #337) presses buttons on its own RetroArch by UDP on this computer: ${LAN}`,
    },
    'packages/drive/src/psx/psx-retroarch.ts': {
        calls: 1,
        why: `\`gameslate drive\` (principle 4 carve-out, #337) talks to its own RetroArch by UDP on this computer: ${LAN}`,
    },
    'packages/drive/src/common/x11-input.ts': {
        calls: 1,
        why: `\`gameslate drive\` (principle 4 carve-out, #337) sends input to its own emulator through this computer's X11 unix socket: ${LAN}`,
    },
    /* the page: the AI the player chose */
    'packages/web/src/ai/llm-stream.ts': { calls: 4, why: USER_AI },
    'packages/web/src/panels/AiSection.tsx': { calls: 1, why: USER_AI },
    /* the page: the PC it came from (the relative or same-origin addresses of /api, /registry, /local-assets) */
    'packages/web/src/banners/FirstBootBanner.tsx': { calls: 1, why: `/api/... : ${SAME_PC}` },
    'packages/web/src/connection/pairing-link.ts': { calls: 1, why: `/api/pairing: ${SAME_PC}` },
    'packages/web/src/guides/useGuides.ts': { calls: 1, why: `/api/guides: ${SAME_PC}` },
    'packages/web/src/hooks/useHeights.ts': { calls: 1, why: `/local-assets/...: ${SAME_PC}` },
    'packages/web/src/hooks/useNavMap.ts': { calls: 1, why: `/local-assets/...: ${SAME_PC}` },
    'packages/web/src/hooks/usePairing.ts': { calls: 1, why: `/api/pairing: ${SAME_PC}` },
    'packages/web/src/hooks/usePlugins.ts': { calls: 1, why: `/api/plugins: ${SAME_PC}` },
    'packages/web/src/hooks/useVectorFloorplan.ts': {
        calls: 1,
        why: `/local-assets/...: ${SAME_PC}`,
    },
    'packages/web/src/session/registryData.ts': {
        calls: 4,
        why: `/registry (REGISTRY_URL in appConfig.ts, a relative address), /local-assets and /api: ${SAME_PC}`,
    },
    'packages/web/src/hooks/useHostSwitch.ts': {
        calls: 1,
        why: `asks the same PC by its .local name on the local network whether it answers (principle 5), not the internet: ${LAN}`,
    },
    'packages/web/src/session/liveSocket.ts': {
        calls: 1,
        why: `the WebSocket to the page's own /ws (window.location.host): ${SAME_PC}`,
    },
    /* the hosted demo page: no daemon, the page's own site (demo-page.md); not what a player installs */
    'packages/web/src/demo/main.tsx': {
        calls: 1,
        why: "the hosted demo page's own site, read for its engine and data (demo-page.md); not part of the installed app",
    },
    'packages/web/src/demo/useEngineState.ts': {
        calls: 1,
        why: "the hosted demo page's own site, read for its engine files (demo-page.md); not part of the installed app",
    },
    'packages/web/src/demo/startDemo.tsx': {
        calls: 1,
        why: "the hosted demo page answers the app's /api requests itself (demo-page.md); not part of the installed app",
    },
};

const SOURCE_FILE =
    /^packages\/(?:daemon|sources|web|sdk|drive)\/src\/.*\.(?:ts|tsx|mts|cts|mjs|cjs|js)$/;
const NOT_SCANNED = /(?:^|\/)(?:tests?|testing)\/|\.test\.[cm]?[jt]sx?$|\.d\.ts$/;

/** Blank comments (keeping line breaks) so a sentence about `fetch(` isn't a call. */
function withoutComments(text: string): string {
    return text
        .replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '))
        .replace(
            /(^|[\s;{}(),])\/\/[^\n]*/g,
            (m, lead: string) => lead + ' '.repeat(m.length - lead.length),
        );
}

const NETWORK_CALL: readonly RegExp[] = [
    /* fetch(...) whose address isn't a literal starting with a single slash */
    /(?<![\w.$])(?<!async\s)fetch\s*\((?!\s*[`'"]\/(?!\/))/g,
    /* the global fetch passed on: `= fetch`, `?? fetch`, `(a, fetch, b)`, `{ fetch, x }` */
    /(?:^|[=,(?:{]|\?\?)[ \t]*(?<![\w.$])fetch\b(?=[ \t]*(?:[,;)\]}]|\?\?|$))/gm,
    /\b(?:window|globalThis|self)\.fetch\b/g,
    /\b(?:https?|http2)\.(?:get|request)\s*\(/g,
    /\b(?:net|tls)\.(?:connect|createConnection)\s*\(/g,
    /\bnew\s+(?:net\.)?Socket\s*\(/g,
    /\bdgram\.createSocket\s*\(/g,
    /\bfrom\s+['"](?:node:)?dns(?:\/promises)?['"]/g,
    /(?:from|import\s*\(|require\s*\()\s*['"](?:undici|node-fetch|axios|got)['"]/g,
    /\bnew\s+(?:WebSocket|XMLHttpRequest|EventSource)\s*\(/g,
    /\bsendBeacon\s*\(/g,
    /* a program that downloads: curl or wget run as a child, PowerShell's and .NET's downloaders */
    /['"`](?:curl|wget)(?:\.exe)?['"`]/g,
    /\b(?:Invoke-WebRequest|Invoke-RestMethod|DownloadFile|DownloadString)\b/g,
];

/* `fetch: (timeoutMs: number) => FetchFn,` is a parameter the caller supplies, not the global */
const FETCH_PARAMETER = /^[ \t]*fetch[ \t]*:[ \t]*\([^)\n]*\)[ \t]*=>[^\n]*,[ \t]*$/m;

function sourceFiles(root: string, env: NodeJS.ProcessEnv): string[] {
    return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
        cwd: root,
        encoding: 'utf8',
        env,
    })
        .split('\0')
        .filter(
            file =>
                SOURCE_FILE.test(file) &&
                !NOT_SCANNED.test(file) &&
                fs.existsSync(path.join(root, file)),
        );
}

/** `file:line` of every network call in every scanned file, by file. */
export function networkCallsIn(
    root: string,
    env: NodeJS.ProcessEnv = process.env,
): Map<string, string[]> {
    const found = new Map<string, string[]>();
    for (const file of sourceFiles(root, env)) {
        const raw = withoutComments(fs.readFileSync(path.join(root, file), 'utf8'));
        const text = FETCH_PARAMETER.test(raw) ? raw.replace(/\bfetch\b(?!\s*\()/g, 'param') : raw;
        const at = new Set<number>();
        for (const pattern of NETWORK_CALL) {
            for (const m of text.matchAll(pattern)) {
                const start = m.index + m[0].search(/\S/);
                at.add(text.slice(0, start).split('\n').length);
            }
        }
        if (at.size > 0) {
            found.set(
                file,
                [...at].sort((a, b) => a - b).map(line => `${file}:${line}`),
            );
        }
    }
    return found;
}

/** What is wrong against `allowed`: each unlisted call, each call past a file's count, each stale count. */
export function unlistedCalls(
    root: string,
    allowed: Readonly<Record<string, Allowed>>,
    env: NodeJS.ProcessEnv = process.env,
): string[] {
    const problems: string[] = [];
    const found = networkCallsIn(root, env);
    for (const [file, where] of found) {
        const entry = allowed[file];
        if (!entry) problems.push(...where.map(w => `${w} (not in ALLOWED)`));
        else if (where.length > entry.calls) {
            problems.push(
                ...where.map(w => `${w} (${where.length} calls, ALLOWED lists ${entry.calls})`),
            );
        }
    }
    for (const [file, entry] of Object.entries(allowed)) {
        const n = found.get(file)?.length ?? 0;
        if (n < entry.calls)
            problems.push(`${file} (ALLOWED lists ${entry.calls} calls, found ${n}): stale entry`);
    }
    return problems;
}

/* a temporary repo's git calls take none of the GIT_* a pre-commit hook sets, which name the outer
 * repo (secret-check.test.ts) */
const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);

describe('no outbound request PRINCIPLES.md does not list', () => {
    it('PRINCIPLES-05: every network call in a tracked or new source file is in the allowlist', () => {
        expect(unlistedCalls(ROOT, ALLOWED)).toEqual([]);
    });

    it('PRINCIPLES-05: names a file and a reason for each allowlisted entry', () => {
        for (const [file, { calls, why }] of Object.entries(ALLOWED)) {
            expect(SOURCE_FILE.test(file) && fs.existsSync(path.join(ROOT, file)), file).toBe(true);
            expect(calls, file).toBeGreaterThan(0);
            expect(why.length, file).toBeGreaterThan(40);
        }
    });

    it('PRINCIPLES-05: catches a new file that makes a request, and spares same-PC fetches, types, comments and tests', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-outbound-'));
        const put = (file: string, text: string) => {
            fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
            fs.writeFileSync(path.join(dir, file), text);
        };
        try {
            execFileSync('git', ['init', '-q'], { cwd: dir, env: outsideGit });
            put('packages/web/src/own.ts', "await fetch('/api/x');\nawait fetch(`/api/${id}`);\n");
            put(
                'packages/web/src/types.ts',
                'export type F = typeof fetch;\nconst o = { fetch: 1 }; o.fetch(2);\n',
            );
            put(
                'packages/web/src/said.ts',
                "// calls fetch('https://a.invalid')\n/* http.get(x) */\n",
            );
            put('packages/web/src/a.test.ts', "fetch('https://a.invalid');\n");
            put('packages/daemon/src/testing/fake.ts', "fetch('https://a.invalid');\n");
            put(
                'packages/web/src/param.ts',
                'f(\n    fetch: (ms: number) => Fetch,\n);\nuse({ fetch });\n',
            );
            put('docs/note.md', "fetch('https://a.invalid')\n");
            expect(networkCallsIn(dir, outsideGit).size).toBe(0);

            /* new, never added to git: found all the same */
            put('packages/web/src/a.ts', "const r = await fetch('https://example.invalid');\n");
            put('packages/web/src/b.tsx', 'const f = props.fetchFn ?? fetch;\n');
            put('packages/web/src/c.ts', 'const s = new WebSocket(url);\n');
            put(
                'packages/daemon/src/d.ts',
                "import http from 'node:http';\n\nhttp.get(url, cb);\n",
            );
            put('packages/daemon/src/e.ts', "import dns from 'node:dns/promises';\n");
            put('packages/sources/src/f.mts', 'const s = net.createConnection(80, host);\n');
            put('packages/sdk/src/g.ts', 'const s = dgram.createSocket("udp4");\n');
            put('packages/drive/src/h.ts', 'run(a, fetch, b);\nfetch(\n  url,\n);\n');
            put('packages/drive/src/j.ts', "execFileSync('curl', ['-sSfL', url]);\n");
            put('packages/daemon/src/i.ts', 'const r = window.fetch(url);\n');
            const found = [...networkCallsIn(dir, outsideGit)].flatMap(([, w]) => w).sort();
            expect(found).toEqual([
                'packages/daemon/src/d.ts:3',
                'packages/daemon/src/e.ts:1',
                'packages/daemon/src/i.ts:1',
                'packages/drive/src/h.ts:1',
                'packages/drive/src/h.ts:2',
                'packages/drive/src/j.ts:1',
                'packages/sdk/src/g.ts:1',
                'packages/sources/src/f.mts:1',
                'packages/web/src/a.ts:1',
                'packages/web/src/b.tsx:1',
                'packages/web/src/c.ts:1',
            ]);

            /* the allowlist: a listed file passes, an extra call or a stale entry fails */
            const allowed = {
                'packages/web/src/a.ts': { calls: 1, why: 'x'.repeat(41) },
                'packages/web/src/own.ts': { calls: 1, why: 'x'.repeat(41) },
            };
            const problems = unlistedCalls(dir, allowed, outsideGit);
            expect(problems).toContain('packages/web/src/b.tsx:1 (not in ALLOWED)');
            expect(problems.some(p => p.startsWith('packages/web/src/a.ts'))).toBe(false);
            expect(problems).toContain(
                'packages/web/src/own.ts (ALLOWED lists 1 calls, found 0): stale entry',
            );
            put(
                'packages/web/src/a.ts',
                "fetch('https://a.invalid');\nfetch('https://b.invalid');\n",
            );
            expect(unlistedCalls(dir, allowed, outsideGit)).toContain(
                'packages/web/src/a.ts:2 (2 calls, ALLOWED lists 1)',
            );
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
