/*
 * Writes tools/site/support.json: the support data of the plugins a Mabel release carries,
 * for the front page's "Does it work for me?" table (docs/specs/site.md, SITE-10). Each plugin
 * repository's game folders hold a `README.md` and the game's support data, in a `support.json` beside
 * it or in the README's YAML frontmatter (`GameSupportSchema`, packages/sdk/src/game-support/game-support.ts). For the release `<tag>`
 * (default: the one named by package.json's version) this reads `plugins.lock.json` as the tag
 * has it (the checkout's own, before the tag is made), then each pinned plugin's games at the tag it pins, through `gh`, and keeps what
 * the table shows: the game's id and title and each build's id, label and verification.
 *
 *   node tools/site/support-refresh.mjs [vX.Y.Z]
 *
 * Needs the network and `gh`. The site's build and its tests read the file, never the network.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const SUPPORT_FILE = path.join(ROOT, 'tools/site/support.json');

const run = (cmd, args) =>
    execFileSync(cmd, args, { encoding: 'utf8', cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });

/* the sdk's own small YAML reader, bundled (it is TypeScript in the workspace) */
async function loadYamlReader() {
    const esbuild = await import('esbuild');
    const outfile = path.join(ROOT, '.cache', 'site-support', 'yaml.mjs');
    await esbuild.build({
        absWorkingDir: ROOT,
        entryPoints: [path.join(ROOT, 'packages/sdk/src/game-support/yaml.ts')],
        outfile,
        bundle: true,
        platform: 'node',
        format: 'esm',
        target: 'node20',
        logLevel: 'error',
    });
    return (await import(pathToFileURL(outfile).href)).parseSupportYaml;
}

const VERIFICATIONS = [
    'live_played',
    'live_route',
    'tas_verified',
    'shared_save',
    'attract_only',
    'unit_only',
];

/** The support entry a README holds in its frontmatter, or null when it holds none. */
export function supportOf(markdown, parseYaml, where) {
    const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(markdown);
    if (!match?.[1] || !/^gameId:/m.test(match[1])) return null;
    return entryOf(parseYaml(match[1]), where);
}

/** What the table shows of a game's support data: its README's frontmatter or its support.json. */
export function entryOf(fm, where) {
    const builds = fm?.builds;
    if (typeof fm?.gameId !== 'string' || typeof fm.title !== 'string' || !Array.isArray(builds))
        throw new Error(`${where}: the support data has no gameId, title and builds`);
    return {
        gameId: fm.gameId,
        title: fm.title,
        builds: builds.map(b => {
            if (
                typeof b?.id !== 'string' ||
                typeof b.label !== 'string' ||
                !VERIFICATIONS.includes(b.verification)
            )
                throw new Error(`${where}: a build has no id, label and known verification`);
            return { id: b.id, label: b.label, verification: b.verification };
        }),
    };
}

async function main() {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const tag = process.argv[2] ?? `v${pkg.version}`;
    /* a release's commit is made before its tag, and has to hold this file: until the tag is there, the
     * checkout's own pins are what it will carry (a test compares the two once it exists) */
    const tagged = run('git', ['tag', '--list', tag]).trim() === tag;
    console.log(`pins: ${tagged ? tag : `this checkout's (no tag ${tag} yet)`}`);
    const lock = JSON.parse(
        tagged
            ? run('git', ['show', `${tag}:plugins.lock.json`])
            : fs.readFileSync(path.join(ROOT, 'plugins.lock.json'), 'utf8'),
    );
    const parseYaml = await loadYamlReader();
    const plugins = [];
    for (const pin of lock.plugins) {
        const ref = `v${pin.version}`;
        const all = run('gh', [
            'api',
            `repos/${pin.repo}/git/trees/${ref}?recursive=1`,
            '-q',
            '.tree[].path',
        ]).split('\n');
        const read = p =>
            run('gh', [
                'api',
                `repos/${pin.repo}/contents/${p}?ref=${ref}`,
                '-H',
                'Accept: application/vnd.github.raw',
            ]);
        const paths = all.filter(
            p =>
                /(^|\/)README\.md$/.test(p) &&
                !/(^|\/)(node_modules|\.claude|docs|verify)\//.test(p) &&
                p !== 'README.md',
        );
        const games = [];
        for (const p of paths) {
            const where = `${pin.repo}@${ref}`;
            const data = p.replace(/README\.md$/, 'support.json');
            const support = all.includes(data)
                ? entryOf(JSON.parse(read(data)), `${where} ${data}`)
                : supportOf(read(p), parseYaml, `${where} ${p}`);
            if (support) games.push({ ...support, path: p });
        }
        if (games.length === 0) throw new Error(`${pin.repo}@${ref}: no game's support data found`);
        games.sort((a, b) => a.title.localeCompare(b.title));
        plugins.push({ id: pin.id, repo: pin.repo, version: pin.version, games });
        console.log(`${pin.id} ${pin.version}: ${games.length} games`);
    }
    fs.writeFileSync(SUPPORT_FILE, `${JSON.stringify({ release: tag, plugins }, null, 4)}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
    await main();
