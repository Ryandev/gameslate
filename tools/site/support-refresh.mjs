/*
 * Writes tools/site/support.json: the support data of the plugins a Mabel release carries
 * (docs/specs/site.md, SITE-12): what a player of it can get (SITE-53), and the games of a site built to
 * look at. The published site lists each plugin's own newest release, read the same way (released.mjs). Each plugin
 * repository's game folders hold the game's support record in a `support.json`, or, in a repository
 * that has not moved yet, in the YAML at the top of its `README.md`. For a release tag this reads
 * `plugins.lock.json` as the tag has it; for `main`, as `origin/main` has it now, whatever this
 * checkout is on. Then it reads each pinned
 * plugin's records at the version pinned, through `gh`, and keeps what the site shows.
 *
 *   node tools/site/support-refresh.mjs <vX.Y.Z | main>
 *
 * The version package.json names, before its tag is made, is read from the checkout too: the release
 * commit carries its own data. `main` is for building the site ahead of a release: what is
 * published must name a release (tools/site/ready.mjs). Needs the network and `gh`. The site's build
 * and its tests read the file, never the network.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Misfit } from './github.mjs';
import { FEATURE_LIST, parseGameSupportReadme, parseSupportFile, statesFromFlags } from './sdk.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const SUPPORT_FILE = path.join(ROOT, 'tools/site/support.json');

/* each file is one more request: many times what a plugin has games */
const RECORD_FILES_MAX = 200;

const run = (cmd, args) =>
    execFileSync(cmd, args, { encoding: 'utf8', cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });

/* the ids by their state, a partial with its note: `states` is a map of id to [state, note] */
function byState(states) {
    const ids = FEATURE_LIST.map(f => f.id).filter(id => states.has(id));
    const of = state => ids.filter(id => states.get(id)[0] === state);
    /* a `no` with a note keeps it (SITE-64); the field is there only when one is, so a file with none reads as before */
    const noNotes = Object.fromEntries(
        of('no')
            .filter(id => states.get(id)[1] !== '')
            .map(id => [id, states.get(id)[1]]),
    );
    return {
        yes: of('yes'),
        partial: Object.fromEntries(of('partial').map(id => [id, states.get(id)[1]])),
        no: of('no'),
        ...(Object.keys(noNotes).length > 0 ? { noNotes } : {}),
        na: of('na'),
    };
}

const buildsOf = builds =>
    builds.map(b => ({ id: b.id, label: b.label, verification: b.verification }));

/** The site's entry for a game from its `support.json`. */
export function supportOfJson(text) {
    const file = parseSupportFile(text);
    return {
        gameId: file.gameId,
        title: file.title,
        ...(file.displayName ? { displayName: file.displayName } : {}),
        source: 'record',
        builds: buildsOf(file.builds),
        ...(file.links.length > 0 ? { links: file.links } : {}),
        ...(file.tested ? { tested: file.tested } : {}),
        ...(file.playthrough ? { playthrough: file.playthrough } : {}),
        features: byState(
            new Map(Object.entries(file.features).map(([id, f]) => [id, [f.state, f.note ?? '']])),
        ),
    };
}

/* what the YAML says outside its flags, as ids of the list */
function statesFromFacts(s) {
    const page = (...ids) => s.panels.reference.some(r => ids.includes(r));
    return [
        ['map.outline', s.map.geometry !== 'none'],
        ['map.enemies', s.map.actors.enemies !== 'none'],
        ['map.people', s.map.actors.npcs !== 'none'],
        ['items.vitals', s.panels.vitals.length > 0],
        ['items.gamePictures', ['rom', 'extracted_hd'].includes(s.panels.inventory.icons)],
        ['ref.howToPlay', page('how_to_play')],
        ['ref.controls', page('controls')],
        ['ref.enemies', page('enemies', 'monsters', 'bestiary')],
        ['ref.storySoFar', page('story_so_far')],
        ['ref.backstory', page('backstory')],
        ['ref.people', page('people', 'characters')],
    ];
}

/** The site's entry for a game from its README's YAML, or null when it has none. The YAML knows
 * fewer things than the list: an id it says nothing of is left out of all four, never a "no". */
export function supportOf(markdown) {
    if (!/^---\r?\n(?:(?!---)[^\n]*\n)*?gameId:/.test(markdown)) return null;
    const { support } = parseGameSupportReadme(markdown);
    const states = new Map();
    for (const [id, state] of statesFromFlags(support)) states.set(id, [state, '']);
    for (const [id, has] of statesFromFacts(support)) states.set(id, [has ? 'yes' : 'no', '']);
    /* a game with no map to explore isn't marked down for having none (SUPPORT-03) */
    if (support.map.status === 'puzzle_panel')
        for (const f of FEATURE_LIST) if (f.group === 'map') states.set(f.id, ['na', '']);
    return {
        gameId: support.gameId,
        title: support.title,
        source: 'readme',
        builds: buildsOf(support.builds),
        features: byState(states),
    };
}

/** A repository's files that may hold a game's record, one a folder: its `support.json`, or
 * else its `README.md`. */
export function recordFiles(paths) {
    const files = paths.filter(
        p =>
            /(^|\/)(README\.md|support\.json)$/.test(p) &&
            !/(^|\/)(node_modules|\.claude|docs|verify)\//.test(p) &&
            p !== 'README.md',
    );
    const readmeOf = p => p.replace(/support\.json$/, 'README.md');
    const moved = new Set(files.filter(p => p.endsWith('support.json')).map(readmeOf));
    return files.filter(p => !moved.has(p)).map(p => ({ file: p, readme: readmeOf(p) }));
}

/** The support entries of the pinned plugins, read through `gh` (its arguments in, its output out).
 * A plugin that gives no game stops it: its records were not found where they are looked for, and
 * the page would drop its games without a word (SITE-19). */
export function collectPlugins(pins, gh) {
    return pins.map(pin => {
        const ref = `v${pin.version}`;
        const tree = `repos/${pin.repo}/git/trees/${ref}?recursive=1`;
        const games = [];
        const files = recordFiles(gh(['api', tree, '-q', '.tree[].path']).split('\n'));
        if (files.length > RECORD_FILES_MAX)
            throw new Misfit(
                `${pin.repo}@${ref}: ${files.length} files may be support records, over ${RECORD_FILES_MAX}`,
            );
        for (const { file, readme } of files) {
            const text = gh([
                'api',
                `repos/${pin.repo}/contents/${file.split('/').map(encodeURIComponent).join('/')}?ref=${ref}`,
                '-H',
                'Accept: application/vnd.github.raw',
            ]);
            try {
                const support = file.endsWith('.json') ? supportOfJson(text) : supportOf(text);
                if (support) games.push({ ...support, path: readme });
            } catch (cause) {
                throw new Misfit(`${pin.repo}@${ref} ${file}: ${cause.message}`, { cause });
            }
        }
        if (games.length === 0)
            throw new Misfit(
                `${pin.repo}@${ref}: no game's support record found, so nothing was written`,
            );
        games.sort((a, b) => a.title.localeCompare(b.title));
        return { id: pin.id, repo: pin.repo, version: pin.version, games };
    });
}

function main() {
    const from = process.argv[2];
    if (!/^(main|v\d+\.\d+\.\d+)$/.test(from ?? ''))
        throw new Error('which release? node tools/site/support-refresh.mjs <vX.Y.Z | main>');
    const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const untagged = from === `v${version}` && run('git', ['tag', '--list', from]).trim() === '';
    if (from === 'main') run('git', ['fetch', '--quiet', 'origin', 'main']);
    const text = untagged
        ? fs.readFileSync(path.join(ROOT, 'plugins.lock.json'), 'utf8')
        : run('git', ['show', `${from === 'main' ? 'origin/main' : from}:plugins.lock.json`]);
    const plugins = collectPlugins(JSON.parse(text).plugins, args => run('gh', args));
    for (const p of plugins) console.log(`${p.id} ${p.version}: ${p.games.length} games`);
    fs.writeFileSync(SUPPORT_FILE, `${JSON.stringify({ release: from, plugins }, null, 4)}\n`);
    run('yarn', ['prettier', '--write', SUPPORT_FILE]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
