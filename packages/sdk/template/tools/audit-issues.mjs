/*
 * The nightly audit's issue sync (docs/specs/audit.md (in the core repo)): from what `yarn audit:deps --json` said
 * and the audit issues that are open, the list of things to do to the issues. Pure: no gh, no
 * clock, no files; `tools/audit-sync.mjs` writes them as files. Everything the registry or yarn
 * printed is written into a body inside a fenced block (no mention, link or markup survives as
 * markup), and a package name is checked against npm's pattern, never cleaned.
 */

export const TITLE_PREFIX = 'audit: ';
export const COULDNT_RUN_TITLE = `${TITLE_PREFIX}the audit couldn't run`;
/* The most actions one night plans or applies: more means something is wrong, so it is loud. */
export const MAX_ACTIONS = 100;
/* the triage steps' file; only the core repo has it, so a repo without it is pointed there (`hasSkill`) */
export const SKILL = '.claude/skills/audit-deps/SKILL.md';
const MAX_ERROR_CHARS = 2000;
const MAX_FIELD_CHARS = 2000;
const MAX_TITLE_PART = 80;
/* How `gh` prints the Actions bot as an issue's author: `app/github-actions`, or its bare login
   with the bot flag set. A bare `github-actions` without the flag is a person's account. */
const BOT_LOGIN = 'app/github-actions';
const BOT_BARE = /^github-actions(\[bot\])?$/;
/* npm's name pattern (validate-npm-package-name, old uppercase names included) and a limit. */
const NPM_NAME = /^(?:@[A-Za-z0-9~-][A-Za-z0-9._~-]*\/)?[A-Za-z0-9~-][A-Za-z0-9._~-]*$/;
const ADVISORY_ID = /^[A-Za-z0-9._:-]{1,64}$/;

/** Whether `gh`'s `author` for an issue is the Actions bot: the only author whose issues are ours. */
export const isBot = author =>
    author?.login === BOT_LOGIN || (author?.is_bot === true && BOT_BARE.test(author.login ?? ''));

/* One line of text: control characters and runs of space made into one space. */
const oneLine = value =>
    String(value ?? '')
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ')
        .replace(/ {2,}/g, ' ')
        .trim();

/* A name that is only ever put in a title or a key: checked, never cleaned (a cleaned name could
   name another package). A name npm would refuse stops the run, loudly. */
function packageName(value) {
    const name = String(value ?? '');
    if (name.length > 214 || !NPM_NAME.test(name))
        throw new Error(
            `the audit named a package that npm's name pattern refuses: ${oneLine(name).slice(0, 80)}`,
        );
    return name;
}
function advisoryId(value) {
    const id = String(value ?? '');
    if (!ADVISORY_ID.test(id))
        throw new Error(
            `the audit gave an advisory id of an unexpected shape: ${oneLine(id).slice(0, 80)}`,
        );
    return id;
}
/* A licence or entry id in a title: one line, capped (GitHub refuses a very long title). */
/* trimmed after the cut: GitHub trims a title, so one ending in a space would never match */
const titlePart = value => oneLine(value).slice(0, MAX_TITLE_PART).trim();

/*
 * Registry text goes into a body inside a fenced block, never as markdown: a mention, a link, a
 * `~~` or `$..$` is then just characters. The fence is longer than any run of backticks in the
 * text, so the text can't close it.
 */
function fenced(lines) {
    const text = lines.map(l => oneLine(l).slice(0, MAX_FIELD_CHARS)).join('\n');
    const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map(m => m[0].length));
    const fence = '`'.repeat(Math.max(3, longest + 1));
    return `${fence}text\n${text}\n${fence}`;
}

const triageText = hasSkill =>
    `How to triage it: ${hasSkill ? `the audit-deps skill (${SKILL})` : 'the audit-deps triage steps are in the core repo (mabelguide/mabelguide, .claude/skills/audit-deps)'}: reachable? who could trigger it? fixable inside the range? Then fix it, or accept it in audit-allowlist.json with a reason and an expiry.`;

function advisoryIssue(a, triage = triageText(true)) {
    const pkg = packageName(a.package);
    const id = advisoryId(a.id);
    return {
        key: `advisory ${pkg} ${id}`,
        title: `${TITLE_PREFIX}${pkg} ${id}`,
        body: [
            'An advisory the dependency audit fails on. What the registry said, as plain text:',
            fenced([
                `Advisory: ${id}`,
                `Package: ${pkg}`,
                `Title: ${a.title}`,
                `Severity: ${a.severity}`,
                `Used by: ${a.scope === 'production' ? 'production (ships to the player)' : 'development only'}`,
                `Versions in the tree: ${a.versions.join(', ')}`,
                `Dependency chain: ${a.dependents.join(', ')}`,
                `Advisory: ${a.url}`,
            ]),
            triage,
        ].join('\n'),
    };
}

/* One issue per package and final title, the versions and licences in its body. */
function licenceIssue(group, triage = triageText(true)) {
    const name = packageName(group.name);
    return {
        key: `licence ${name} ${group.licenceTitle}`,
        title: `${TITLE_PREFIX}licence ${name} ${group.licenceTitle}`,
        body: [
            'A package whose licence is not permissive. What the lockfile and registry said, as plain text:',
            fenced([
                `Package: ${name}`,
                `Versions in the tree: ${group.versions.join(', ')}`,
                `Licence: ${group.licences.length ? group.licences.join(' | ') : 'no SPDX licence string in its package.json'}`,
            ]),
            triage,
        ].join('\n'),
    };
}

function expiredIssue(e, triage = triageText(true)) {
    const what = e.id ?? e.licence;
    return {
        key: `expired ${e.package} ${what}`,
        title: `${TITLE_PREFIX}allowlist entry expired: ${packageName(e.package)} ${titlePart(what)}`,
        body: [
            'An audit-allowlist.json entry has expired. What it says, as plain text:',
            fenced([
                `Package: ${e.package}`,
                `Entry: ${what}`,
                `Expired on: ${e.expires}`,
                `Accepted because: ${e.reason}`,
            ]),
            `Triage it again, then renew the entry (a new expiry, a reason that still holds) or remove it and fix the advisory.`,
            triage,
        ].join('\n'),
    };
}

function couldntRunIssue(error) {
    const detail = String(error ?? '').slice(0, MAX_ERROR_CHARS);
    return {
        key: 'couldnt-run',
        title: COULDNT_RUN_TITLE,
        body: [
            'The nightly dependency audit could not tell: the install or the registry failing, yarn failing, output it could not read, or a malformed audit-allowlist.json. An outage is not a pass: no advisory is closed while this is open.',
            'What it said, as plain text:',
            fenced([oneLine(detail) || 'it printed nothing']),
            'This issue closes itself on the next night the audit runs.',
        ].join('\n'),
    };
}

/* The licence rows, one group per package and final title (a blank licence is none), with the
   versions and the licences it stands for. */
function licenceGroups(rows) {
    const groups = new Map();
    for (const p of rows) {
        const licence = String(p.licence ?? '').trim();
        const licenceTitle = licence === '' ? 'none' : titlePart(licence);
        const k = `${p.name}\u0000${licenceTitle}`;
        const g = groups.get(k) ?? { name: p.name, licenceTitle, licences: [], versions: [] };
        if (licence !== '' && !g.licences.includes(licence)) g.licences.push(licence);
        if (!g.versions.includes(p.version)) g.versions.push(p.version);
        groups.set(k, g);
    }
    return [...groups.values()];
}

/** The issues that should be open for one run's JSON report. */
function wanted(report, triage) {
    return [
        ...report.failing.map(a => advisoryIssue(a, triage)),
        ...licenceGroups(report.licences).map(g => licenceIssue(g, triage)),
        ...report.expired.map(e => expiredIssue(e, triage)),
    ];
}

/* Why a no-longer-failing issue is closing, from the report that dropped it. */
function whyClosed(title, report) {
    const named = rows => rows.some(r => title === advisoryIssue(r).title);
    const accepted = report.accepted.find(
        r =>
            title ===
                (r.id !== undefined ? advisoryIssue(r) : licenceIssue(licenceGroups([r])[0]))
                    .title && r.entry !== undefined,
    );
    if (accepted)
        return `accepted in audit-allowlist.json until ${accepted.entry.expires}: ${accepted.entry.reason}`;
    const renewed = report.accepted.find(
        r =>
            r.entry !== undefined &&
            title === expiredIssue({ ...r.entry, expires: r.entry.expires }).title,
    );
    if (renewed)
        return `the allowlist entry was renewed, until ${renewed.entry.expires}: ${renewed.entry.reason}`;
    if (named(report.listed))
        return `now below the threshold (production ${report.severity}, development ${report.devSeverity}).`;
    if (title.startsWith(`${TITLE_PREFIX}allowlist entry expired: `))
        return 'the entry is no longer expired: it was renewed or removed in audit-allowlist.json, or its advisory is gone.';
    return 'no longer reported by the audit: fixed (or the package is gone from the lockfile).';
}

function capped(actions) {
    if (actions.length > MAX_ACTIONS)
        throw new Error(
            `${actions.length} issue actions in one night (the limit is ${MAX_ACTIONS})`,
        );
    return actions;
}

/**
 * The actions for one run. `run` is `{ exit, report?, error? }`: the audit's exit code, its parsed
 * `--json` output (exit 0 or 1) and what it printed to stderr (exit 2). `openIssues` is every
 * open issue with `{ number, title, body, author }`; only those the Actions bot opened, titled
 * `audit: `, are ours (a stranger's `audit: ...` issue is never edited or closed). Returns
 * `{ kind: 'open', title, body }`, `{ kind: 'update', number, title, body }` or
 * `{ kind: 'close', number, title, comment }`. Exit 2 never closes an advisory's issue: it
 * couldn't tell. `hasSkill`: the repo has the audit-deps skill file (`SKILL`); without it the
 * issue text points to the core repo for the triage steps.
 */
export function planActions({ run, openIssues, hasSkill = true }) {
    const ours = openIssues.filter(i => i.title.startsWith(TITLE_PREFIX) && isBot(i.author));
    const byTitle = new Map(ours.map(i => [i.title, i]));
    const actions = [];
    const settle = issue => {
        const open = byTitle.get(issue.title);
        if (!open) actions.push({ kind: 'open', title: issue.title, body: issue.body });
        else if (open.body !== issue.body)
            actions.push({
                kind: 'update',
                number: open.number,
                title: issue.title,
                body: issue.body,
            });
    };
    if (run.exit === 2) {
        settle(couldntRunIssue(run.error));
        return capped(actions);
    }
    if (run.exit !== 0 && run.exit !== 1)
        throw new Error(`the audit exited ${run.exit}, which it never does`);
    if (!run.report) throw new Error(`the audit exited ${run.exit} with no report`);
    const issues = wanted(run.report, triageText(hasSkill));
    const titles = new Set(issues.map(i => i.title));
    for (const issue of issues) settle(issue);
    for (const open of ours) {
        if (titles.has(open.title)) continue;
        const comment =
            open.title === COULDNT_RUN_TITLE
                ? 'The audit ran tonight and could tell, so this is closed.'
                : `Closed by the nightly audit, which says why, as plain text:\n${fenced([whyClosed(open.title, run.report)])}`;
        actions.push({ kind: 'close', number: open.number, title: open.title, comment });
    }
    return capped(actions);
}

/**
 * Writes the actions as files under `dir/plan/<nnn>/`: `kind`, `title`, and `body` (the issue's
 * text, or a close's comment), plus `number` for an update or close. A later job with write
 * access applies them with gh and never runs the repo's code (the workflow's second job).
 */
export function writePlan(actions, { dir, write }) {
    actions.forEach((a, i) => {
        const at = `${dir}/plan/${String(i + 1).padStart(3, '0')}`;
        write(`${at}/kind`, a.kind);
        write(`${at}/title`, a.title);
        write(`${at}/body`, a.kind === 'close' ? a.comment : a.body);
        if (a.kind !== 'open') write(`${at}/number`, String(a.number));
    });
}
