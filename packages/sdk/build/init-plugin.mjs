import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { repositoryAddress, writePluginQr } from './plugin-qr.mjs';

/*
 * Scaffolds a new plugin repository from template/: a working example plugin, a test that runs
 * its built bundle in the core's own sandbox, CI, and the build/validate scripts.
 */

const TEMPLATE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../template');
const ID = /^[a-z0-9][a-z0-9-]*$/;
/*
 * Files renamed on the way out: those whose leading dot npm would drop from the package, and the
 * agent entry points, which under their real names would instruct an agent working on the sdk
 * itself (Claude Code loads a CLAUDE.md in any folder it reads).
 */
const OUT_NAMES = new Map([
    ['AGENTS.plugin.md', 'AGENTS.md'],
    ['CLAUDE.plugin.md', 'CLAUDE.md'],
    ['GEMINI.plugin.md', 'GEMINI.md'],
    ['gitignore', '.gitignore'],
    /* the install age gate (FRESH-02) */
    ['yarnrc.yml', '.yarnrc.yml'],
    /* the machine settings the repo's tools and tests read, with made-up values */
    ['env.local.example', '.env.local.example'],
    ['github', '.github'],
    /* the agent skills for building and verifying the plugin, and the rules they cite */
    ['claude', '.claude'],
    /* the pre-commit hook, which postinstall points git at */
    ['githooks', '.githooks'],
    /* the identities a commit may be made under (tools/identity-check.mjs) */
    ['mailmap', '.mailmap'],
]);
/* git runs a hook only when it is executable, and npm may not keep the bit: hooks are always 0755 */
const EXECUTABLE_DIRS = new Set(['githooks']);

function copy(from, to, fill, executable = false) {
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
        const src = path.join(from, entry.name);
        const dest = path.join(to, OUT_NAMES.get(entry.name) ?? entry.name);
        if (entry.isDirectory()) {
            fs.mkdirSync(dest, { recursive: true });
            copy(src, dest, fill, executable || EXECUTABLE_DIRS.has(entry.name));
        } else {
            fs.writeFileSync(dest, fill(fs.readFileSync(src, 'utf8')));
            if (executable) fs.chmodSync(dest, 0o755);
        }
    }
}

/*
 * The scaffold's own check scans what git tracks (notices, env, machine paths) and its hook runs
 * the check, so the repo, the hook and the staged files come with it: a fresh scaffold failed its
 * own `yarn check` outside a repo (git exit 128) until 2026-12-12.
 */
function initRepo(dir) {
    git(dir, ['config', 'core.hooksPath', '.githooks']);
    git(dir, ['add', '.']);
}

const git = (dir, args) =>
    execFileSync('git', args, { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });

/*
 * The identity the person scaffolding commits as (their git config), declared in the new repo's
 * .mailmap so their own commits pass the identity check. It publishes that address: every commit
 * does already, and `init-plugin` says so. Undefined when git has none, or one a .mailmap line
 * can't carry.
 */
function configuredIdentity(dir) {
    const get = key => {
        try {
            return execFileSync('git', ['config', '--get', key], {
                cwd: dir,
                encoding: 'utf8',
                stdio: ['ignore', 'pipe', 'ignore'],
            }).trim();
        } catch {
            /* Reported by the caller: an unset key exits 1, and the scaffold says no identity was declared */
            return '';
        }
    };
    const name = get('user.name');
    const email = get('user.email');
    if (!name || !email || /[<>\r\n]/.test(name + email) || /\s/.test(email)) return undefined;
    return { name, email };
}

/* The sdk's accepted advisories, dated from the scaffold: fixed dates in the template would be
 * expired in every plugin made after them, failing its first CI run. */
const AUDIT_ACCEPT_DAYS = 90;
function auditDates(today) {
    const day = d => d.toISOString().slice(0, 10);
    const until = new Date(today.getTime() + AUDIT_ACCEPT_DAYS * 86_400_000);
    return { auditAdded: day(today), auditExpires: day(until) };
}

/** the address a plugin of ours gets when none is given: the release step refuses it for anyone else's repository */
export const OUR_ADDRESS = 'https://github.com/mabelguide/mabelguide-';

/** What `mabel-plugin init` says when it used our address for the plugin's repository (PLUGINS-105). */
export const ourAddressNotice = id =>
    `package.json's "repository" is ${OUR_ADDRESS}${id}, which is ours: it has to be your own https://github.com/<owner>/<repo> (or run init again with --repository), because the QR code holds it and your release page stops until it is the repository it is released from.`;

/**
 * Writes a new plugin into `dir` (which must not exist, be empty, or hold only a `.git`), makes
 * it a git repository with the hook installed and the files staged. `sdkApi` and `sdkVersion`
 * are this sdk's; `coreVersion` the Mabel version it's built and tested for. `today` dates
 * the audit allowlist's entries the template carries (default: now). Returns the identity
 * declared in the new `.mailmap` (the git config's `user.name <user.email>`), or undefined when
 * git has none, in which case the `.mailmap` declares only Claude and says so. `repository` is the
 * plugin's own `https://github.com/<owner>/<repo>`.
 */
export function initPlugin({
    dir,
    id,
    name,
    sdkApi,
    sdkVersion,
    coreVersion,
    repository,
    today = new Date(),
}) {
    if (!ID.test(id)) throw new Error(`plugin ids are lower-case words and dashes, not "${id}"`);
    const held = fs.existsSync(dir) ? fs.readdirSync(dir).filter(name => name !== '.git') : [];
    if (held.length > 0) throw new Error(`${dir} isn't empty (it holds ${held.join(', ')})`);
    fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(path.join(dir, '.git'))) git(dir, ['init', '-q']);
    const identity = configuredIdentity(dir);
    const declaredIdentity = identity
        ? `${identity.name} <${identity.email}>`
        : '# no git identity was set when this was made: add yours here as "Name <email>"';
    /* the plugin's own repository (PLUGINS-105): what its QR code holds. Without one the address is ours,
     * for our own plugins; anyone else's must give theirs, and their release refuses to publish until it is */
    const address = repositoryAddress({ repository: repository ?? `${OUR_ADDRESS}${id}` });
    const values = {
        id,
        name,
        sdkVersion,
        coreVersion,
        declaredIdentity,
        repository: address,
        ...auditDates(today),
    };
    copy(TEMPLATE, dir, text => text.replace(/\{\{(\w+)\}\}/g, (m, key) => values[key] ?? m));
    /* the manifest stays valid JSON in the template; the contract version is a number */
    const manifestFile = path.join(dir, 'plugin/manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    fs.writeFileSync(manifestFile, `${JSON.stringify({ ...manifest, sdkApi }, null, 2)}\n`);
    /* the README's QR code (PLUGINS-105), so its picture is there from the first commit */
    writePluginQr({ dir });
    initRepo(dir);
    return identity;
}
