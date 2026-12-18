/*
 * Keeps each plugin repo's agent files (.claude/, and the AGENTS.md, CLAUDE.md and GEMINI.md entry
 * points) in step with the sdk template (packages/sdk/template/claude/ and the template's
 * `*.plugin.md`), where the plugin skills, rules and review lenses are refined. A repo's copy that is an
 * earlier template version is brought up to date; one that matches no template version was edited
 * in the repo, and is reported, never overwritten. Why: until 2026-12-10 the copies sat at the
 * sdk 0.4.0 template for weeks, missing the guide-writer agent and the guide's lessons, and no
 * tool said so.
 *
 *   node tools/plugin-claude-sync.mjs           report each repo's state
 *   node tools/plugin-claude-sync.mjs --write   update the out-of-date copies
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE = 'packages/sdk/template';
/* the template's entry points and their names in a plugin repo (init-plugin.mjs renames them too) */
export const ENTRY_POINTS = new Map([
    ['AGENTS.plugin.md', 'AGENTS.md'],
    ['CLAUDE.plugin.md', 'CLAUDE.md'],
    ['GEMINI.plugin.md', 'GEMINI.md'],
]);

/** Every file under `dir`, relative to it, sorted. */
export function filesUnder(dir) {
    return fs
        .readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter(e => e.isFile())
        .map(e => path.relative(dir, path.join(e.parentPath, e.name)))
        .sort();
}

/**
 * How a repo's copy stands against the template: 'same'; 'missing'; 'older' (it is an earlier
 * template version, safe to replace); or 'edited' (no template version matches).
 */
export function classify(template, copy, earlier) {
    if (copy === undefined) return 'missing';
    if (copy === template) return 'same';
    return earlier.includes(copy) ? 'older' : 'edited';
}

/**
 * Each template file's state in one repo; `earlierOf(file)` gives its earlier texts. `files`
 * (default: every file under `templateDir`) are the template's names, `targetOf` their names in
 * the repo (default: the same).
 */
export function planRepo(
    templateDir,
    repoDir,
    earlierOf,
    { files = filesUnder(templateDir), targetOf = f => f } = {},
) {
    return files.map(file => {
        const target = path.join(repoDir, targetOf(file));
        const copy = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : undefined;
        const template = fs.readFileSync(path.join(templateDir, file), 'utf8');
        return { file, state: classify(template, copy, earlierOf(file)) };
    });
}

/** Writes the template's version of every 'older' or 'missing' file; returns what it wrote. */
export function applyPlan(templateDir, repoDir, plan, targetOf = f => f) {
    const written = plan.filter(p => p.state === 'older' || p.state === 'missing');
    for (const { file } of written) {
        const target = path.join(repoDir, targetOf(file));
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.copyFileSync(path.join(templateDir, file), target);
    }
    return written.map(p => p.file);
}

/* every committed version of a template file, from git */
function gitEarlierOf(file) {
    const rel = `${TEMPLATE}/${file}`;
    const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });
    return git('log', '--format=%H', '--', rel)
        .split('\n')
        .filter(Boolean)
        .flatMap(sha => {
            try {
                return [git('show', `${sha}:${rel}`)];
            } catch {
                /* the commit that deleted or renamed it has no such file: no version to match */
                return [];
            }
        });
}

/* The plugin repos in `parent`: gameslate-<name> folders with a plugin manifest, each once.
 * A link to another (gameslate-psx -> gameslate-ps1, an old name) is the same repo: synced
 * twice, a `--skip` of one name didn't hold for the other. Only a repo's main checkout counts:
 * a git worktree left beside it (gameslate-ps1-comp5-wt) has a `.git` file, not a folder, and
 * `--write` wrote into its branch too (2026-12-18). */
export function pluginReposIn(parent) {
    return fs
        .readdirSync(parent)
        .filter(n => n.startsWith('gameslate-'))
        .map(n => path.join(parent, n))
        .filter(d => !fs.lstatSync(d).isSymbolicLink())
        .filter(d => fs.existsSync(path.join(d, 'plugin/manifest.json')))
        .filter(isMainCheckout);
}

const isMainCheckout = dir =>
    fs.statSync(path.join(dir, '.git'), { throwIfNoEntry: false })?.isDirectory() === true;

const pluginRepos = () => pluginReposIn(path.dirname(ROOT));

/* `--skip <repo>`: a repo another agent owns is left alone (unattended-work.md) */
function skippedRepos(argv) {
    return new Set(
        argv.flatMap((arg, i) => (arg === '--skip' && argv[i + 1] ? [argv[i + 1]] : [])),
    );
}

function main() {
    const write = process.argv.includes('--write');
    const skipped = skippedRepos(process.argv);
    const templateDir = path.join(ROOT, TEMPLATE);
    const cache = new Map();
    const earlierOf = f => cache.get(f) ?? cache.set(f, gitEarlierOf(f)).get(f);
    const entryTarget = f => ENTRY_POINTS.get(f) ?? f;
    /* the .claude/ folder, then the entry points at the repo's root */
    const parts = [
        { from: 'claude', to: '.claude', files: undefined, targetOf: f => f },
        { from: '', to: '', files: [...ENTRY_POINTS.keys()], targetOf: entryTarget },
    ];
    let stale = 0;
    for (const repo of pluginRepos().filter(r => !skipped.has(path.basename(r)))) {
        for (const part of parts) {
            const from = path.join(templateDir, part.from);
            const to = path.join(repo, part.to);
            const prefixed = f => earlierOf(path.posix.join(part.from, f));
            const plan = planRepo(from, to, prefixed, part);
            const written = write ? applyPlan(from, to, plan, part.targetOf) : [];
            for (const { file, state } of plan.filter(p => p.state !== 'same')) {
                const done = written.includes(file) ? ' (updated)' : '';
                if (!done) stale++;
                const shown = path.posix.join(part.to, part.targetOf(file));
                console.log(`${path.basename(repo)}: ${shown} ${state}${done}`);
            }
        }
    }
    if (stale) {
        console.log(
            `${stale} out of step${write ? ' (edited copies are left for you)' : ': --write updates the older ones'}`,
        );
        process.exitCode = 1;
    } else console.log('every plugin repo matches the template');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
