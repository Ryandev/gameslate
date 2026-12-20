/*
 * What every pinned game's Missions, Ref (with its enemies) and Chat chips hold, from the real
 * packs: loads each release pinned in plugins.lock.json in the plugin sandbox, exactly as the
 * daemon does, counts what its catalogue declares and reads the `## Limitations` of the game's
 * README at the pinned tag. Writes docs/game-coverage.md. The core holds no game data: ids,
 * titles and counts all come from the pins, and the ranking is by the gaps found, with the games
 * named by `--first` ahead of it (issue #96).
 *
 *   node tools/game-coverage.mjs --first <gameId>[,<gameId>...]      writes docs/game-coverage.md
 *   node tools/game-coverage.mjs --check --first ...                 fails if the file is stale
 *
 * Needs the network (the pinned zips, the READMEs through `gh`) and `yarn install`.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { coreVersion } from './core-version.mjs';
import { unpackPreset } from './unpack-preset.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, '.cache');
const DOC = path.join(ROOT, 'docs', 'game-coverage.md');

/** A Ref section is the game's enemies when its id or title says so. */
export const ENEMY_WORDS =
    /enem|monster|bestiar|foes?\b|creature|opponent|hostile|adversar|boss|mobs?\b/i;

/** Plain words for the gaps, in the order the table shows them. */
export const GAPS = ['no missions', 'no enemies in Ref', 'no other Ref pages', 'no chat chips'];

const countEntries = sections => sections.reduce((n, s) => n + s.entries.length, 0);

/** What a game has none of. */
export function gapsOf(row) {
    return [
        row.main + row.side === 0 ? GAPS[0] : null,
        row.enemyEntries === 0 && !row.actorNotesRef ? GAPS[1] : null,
        row.refEntries === 0 ? GAPS[2] : null,
        row.chips === 0 ? GAPS[3] : null,
    ].filter(gap => gap !== null);
}

/** Counts what a pack's catalogue holds in the three tabs. */
export function summarisePack(pack) {
    const c = pack.catalogue;
    const isEnemies = section => ENEMY_WORDS.test(`${section.id} ${section.title}`);
    const enemySections = c.reference.filter(isEnemies);
    const otherSections = c.reference.filter(s => !isEnemies(s));
    const row = {
        id: pack.id,
        title: pack.title,
        main: c.missions.filter(m => m.group === 'main').length,
        side: c.missions.filter(m => m.group === 'side').length,
        steps: c.missions.reduce((n, m) => n + (m.steps?.length ?? 0), 0),
        refSections: otherSections.length,
        refEntries: countEntries(otherSections),
        enemySections: enemySections.map(s => ({ title: s.title, entries: s.entries.length })),
        enemyEntries: countEntries(enemySections),
        /* a local file, built on the player's PC: nothing of it is committed to count */
        actorNotes: c.actorNotes !== undefined,
        actorNotesRef: c.actorNotes?.reference !== undefined,
        itemGuide: c.itemGuide?.length ?? 0,
        walkthroughChapters: c.walkthrough?.chapters?.length ?? 0,
        collectibleSets: c.collectibles.length,
        chips: c.chips.length,
        chipLabels: c.chips.map(chip => chip.label),
    };
    return { ...row, gaps: gapsOf(row) };
}

/**
 * The order to fill the games in: those named in `first` (in that order), then the most gaps,
 * then the least content (missions + Ref entries + chips), then the id.
 */
export function rankGames(games, first = []) {
    const content = r => r.main + r.side + r.refEntries + r.enemyEntries + r.chips;
    return [...games].sort((a, b) => {
        const [x, y] = [first.indexOf(a.row.id), first.indexOf(b.row.id)];
        if (x !== -1 || y !== -1) return (x === -1 ? Infinity : x) - (y === -1 ? Infinity : y);
        return (
            b.row.gaps.length - a.row.gaps.length ||
            content(a.row) - content(b.row) ||
            a.row.id.localeCompare(b.row.id)
        );
    });
}

/** The text of a README's `## Limitations` section, whitespace collapsed; null without one. */
export function limitationsOf(readme) {
    const lines = readme.split('\n');
    const start = lines.findIndex(line => /^##\s+Limitations\s*$/i.test(line));
    if (start === -1) return null;
    const end = lines.findIndex((line, i) => i > start && /^##\s/.test(line));
    const body = lines.slice(start + 1, end === -1 ? undefined : end).join(' ');
    return body.replace(/\s+/g, ' ').trim() || null;
}

const cell = text => String(text).replaceAll('|', '\\|');
const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

function tableRow(g, i) {
    const r = g.row;
    const enemies =
        r.enemyEntries > 0
            ? `${r.enemyEntries} in ${r.enemySections.length}`
            : r.actorNotesRef
              ? 'local file'
              : '0';
    const gaps = r.gaps.join(', ') || 'none';
    return `| ${i + 1} | ${cell(r.title)} (\`${r.id}\`) | ${g.plugin} ${g.version} | ${r.main}/${r.side} (${r.steps}) | ${r.refSections} / ${r.refEntries} | ${enemies} | ${r.chips} | ${gaps} |`;
}

function detailBlock(g) {
    const r = g.row;
    const enemyLine = r.enemySections.length
        ? r.enemySections.map(s => `${cell(s.title)} (${s.entries})`).join(', ')
        : 'none';
    const local = r.actorNotes
        ? ' Declares a local actor-notes file (built on the PC, not counted)' +
          (r.actorNotesRef ? ', listed in Ref as its own page.' : '.')
        : '';
    const limits = g.limitations === null ? 'no Limitations section' : clip(g.limitations, 900);
    return [
        `### ${r.title} (\`${r.id}\`)`,
        '',
        `- Plugin ${g.plugin} ${g.version}. Missions: ${r.main} main, ${r.side} side, ${r.steps} steps. Ref: ${r.refSections} pages, ${r.refEntries} entries; item guide ${r.itemGuide}; walkthrough chapters ${r.walkthroughChapters}; collectible sets ${r.collectibleSets}.`,
        `- Enemy pages: ${enemyLine}.${local}`,
        `- Chat chips (${r.chips}): ${r.chipLabels.length ? r.chipLabels.map(cell).join('; ') : 'none'}.`,
        `- README Limitations: ${limits}`,
        '',
    ].join('\n');
}

/** The doc's markdown: `games` are `{ plugin, version, row, limitations }`. */
export function renderCoverage(games, { first, generated }) {
    const ranked = rankGames(games, first);
    const without = gap => ranked.filter(g => g.row.gaps.includes(gap)).length;
    const of = `of ${ranked.length} games have`;
    return `# Game coverage: Missions, Ref and Chat per pinned game

Generated by \`node tools/game-coverage.mjs --first ${first.join(',')}\` from the releases pinned in \`plugins.lock.json\` (${generated}). Do not edit by hand: rerun it after a pin changes (\`--check\` fails on a stale file). Issue #96.

The counts are read from each pack's catalogue as the daemon loads it (in the plugin sandbox) and the limitations from the game's README at the pinned tag. The core holds none of it: this file only reports counts and names the pins declare.

## How to read it

- **Missions**: main/side missions, with the steps the missions list in brackets. Objectives a registry map location carries are not counted.
- **Ref**: pages (sections) other than enemies / entries on them. An enemies page is a Ref section whose id or title matches \`${ENEMY_WORDS.source}\`.
- **Enemies**: entries on the enemies pages. "local file" means the pack lists enemies in Ref from a local actor-notes file built from the player's own files (\`actorNotes.reference\`), so nothing is committed to count.
- **Chips**: chat suggestion chips.
- **Gaps**: an area with nothing in it. ${without(GAPS[1])} ${of} no enemies in Ref, ${without(GAPS[0])} no missions, ${without(GAPS[2])} no other Ref pages, ${without(GAPS[3])} no chips.
- **Rank**: the games named by \`--first\` (the tester's game), then the most gaps, then the least content (missions + Ref entries + chips), then the id. It is a starting order for the sweep, not a measure of a game's size.

## The table

| # | Game | Plugin | Missions main/side (steps) | Ref pages / entries | Enemies | Chips | Gaps |
|---|---|---|---|---|---|---|---|
${ranked.map(tableRow).join('\n')}

## Per game

${ranked.map(detailBlock).join('\n')}`;
}

/* ---------- the part that touches the network and the sandbox ---------- */

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

async function pinnedPluginDir(pin) {
    const zipDir = path.join(CACHE, 'presets');
    fs.mkdirSync(zipDir, { recursive: true });
    const zip = path.join(zipDir, `${pin.id}-${pin.version}.zip`);
    if (!fs.existsSync(zip) || sha256(fs.readFileSync(zip)) !== pin.sha256) {
        const response = await fetch(pin.url);
        if (!response.ok) throw new Error(`${pin.id} ${pin.version}: HTTP ${response.status}`);
        fs.writeFileSync(zip, Buffer.from(await response.arrayBuffer()));
    }
    const bytes = fs.readFileSync(zip);
    if (sha256(bytes) !== pin.sha256) {
        fs.rmSync(zip);
        throw new Error(`${pin.id} ${pin.version}: sha256 differs from the lock`);
    }
    const outRoot = path.join(CACHE, 'game-coverage', 'plugins');
    fs.mkdirSync(outRoot, { recursive: true });
    return unpackPreset(bytes, pin, outRoot);
}

/** The README of `gameId` in the plugin's repo at the pinned tag; null when it has none. */
function readmeAt(pin, gameId) {
    const name = `${pin.id}-${pin.version}-${gameId}.md`;
    const file = path.join(CACHE, 'game-coverage', 'readmes', name);
    if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
    try {
        const text = execFileSync(
            'gh',
            [
                'api',
                '-H',
                'Accept: application/vnd.github.raw+json',
                `repos/${pin.repo}/contents/plugin/${gameId}/README.md?ref=v${pin.version}`,
            ],
            { encoding: 'utf8', maxBuffer: 1 << 24, stdio: ['ignore', 'pipe', 'pipe'] },
        );
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, text);
        return text;
    } catch (e) {
        /* a game with no README at that tag is a finding, any other failure is not */
        if (e instanceof Error && 'stderr' in e && String(e.stderr).includes('404')) return null;
        throw e;
    }
}

/* the sandbox is TypeScript in the workspace: bundled, then run from .cache so its engine
 * resolves from node_modules */
async function loadSandbox() {
    const esbuild = await import('esbuild');
    const outfile = path.join(CACHE, 'game-coverage', 'sandbox.mjs');
    await esbuild.build({
        absWorkingDir: ROOT,
        stdin: {
            contents:
                "export { loadQuickJs, inspectPlugin } from '@gameslate/sdk/host';\nexport { PluginManifestSchema } from '@gameslate/sdk';",
            resolveDir: ROOT,
            loader: 'ts',
        },
        outfile,
        bundle: true,
        platform: 'node',
        format: 'esm',
        target: 'node20',
        logLevel: 'error',
        alias: {
            '@gameslate/sdk/host': path.join(ROOT, 'packages/sdk/src/host/index.ts'),
            '@gameslate/sdk': path.join(ROOT, 'packages/sdk/src/index.ts'),
        },
        banner: {
            js: "import { createRequire as __gsRequire } from 'node:module'; const require = __gsRequire(import.meta.url);",
        },
    });
    return import(pathToFileURL(outfile).href);
}

/** Every pinned game: its plugin, version, summary row and README limitations. */
export async function collect(lock) {
    const sandbox = await loadSandbox();
    const quickJs = await sandbox.loadQuickJs();
    const games = [];
    for (const pin of lock.plugins) {
        const dir = await pinnedPluginDir(pin);
        const manifest = sandbox.PluginManifestSchema.parse(
            JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')),
        );
        if (manifest.id !== pin.id || manifest.version !== pin.version)
            throw new Error(`${pin.id}: the release holds ${manifest.id} ${manifest.version}`);
        const inspected = sandbox.inspectPlugin(quickJs, dir, manifest, {
            coreVersion: coreVersion(),
            log: () => {},
        });
        if (typeof inspected === 'string') throw new Error(`${pin.id}: ${inspected}`);
        try {
            for (const pack of inspected.live.packs) {
                const readme = readmeAt(pin, pack.id);
                games.push({
                    plugin: pin.id,
                    version: pin.version,
                    row: summarisePack(pack),
                    limitations:
                        readme === null
                            ? `no README at plugin/${pack.id}/README.md in the pinned tag`
                            : limitationsOf(readme),
                });
            }
        } finally {
            inspected.dispose();
        }
    }
    return games;
}

/** `--first a,b` and `--check`. */
export function parseArgs(argv) {
    const first = [];
    let check = false;
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--check') check = true;
        else if (argv[i] === '--first') {
            const value = argv[++i];
            if (!value) throw new Error('--first needs game ids, e.g. --first some-game,other');
            first.push(...value.split(',').filter(Boolean));
        } else throw new Error(`unknown argument ${argv[i]} (usage: --first <ids> [--check])`);
    }
    return { first, check };
}

async function main() {
    const { first, check } = parseArgs(process.argv.slice(2));
    const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins.lock.json'), 'utf8'));
    const games = await collect(lock);
    const unknown = first.filter(id => !games.some(g => g.row.id === id));
    if (unknown.length) throw new Error(`--first names no pinned game: ${unknown.join(', ')}`);
    const generated = lock.plugins.map(p => `${p.id} ${p.version}`).join(', ');
    const text = `${renderCoverage(games, { first, generated }).trimEnd()}\n`;
    if (check) {
        if (!fs.existsSync(DOC) || fs.readFileSync(DOC, 'utf8') !== text)
            throw new Error('docs/game-coverage.md is stale: run node tools/game-coverage.mjs');
        console.log('docs/game-coverage.md is current');
        return;
    }
    fs.writeFileSync(DOC, text);
    console.log(`Wrote docs/game-coverage.md (${games.length} games)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
