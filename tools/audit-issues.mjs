/*
 * The nightly audit's issue sync (docs/specs/audit.md): from what `yarn audit:deps --json` said
 * and the audit issues that are open, the list of things to do to the issues. Pure: no gh, no
 * clock, no files; `tools/audit-sync.mjs` writes them as files. Everything the registry or yarn
 * printed is written into a body as plain text (no mentions, no markup).
 */

export const TITLE_PREFIX = 'audit: ';
export const COULDNT_RUN_TITLE = `${TITLE_PREFIX}the audit couldn't run`;
const SKILL = '.claude/skills/audit-deps/SKILL.md';
const MAX_ERROR_CHARS = 2000;

/* One line of plain text: markup and mention characters out, so a body can't ping or format. */
const plain = value =>
    String(value ?? '')
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/[`@<>[\]*_#|]/g, '')
        .trim();

const triage = `How to triage it: the audit-deps skill (${SKILL}): reachable? who could trigger it? fixable inside the range? Then fix it, or accept it in audit-allowlist.json with a reason and an expiry.`;

function advisoryIssue(a) {
    return {
        key: `advisory ${a.package} ${a.id}`,
        title: `${TITLE_PREFIX}${plain(a.package)} ${plain(a.id)}`,
        body: [
            `Advisory ${plain(a.id)} in ${plain(a.package)}: ${plain(a.title)}`,
            `Severity: ${plain(a.severity)}`,
            `Used by: ${a.scope === 'production' ? 'production (ships to the player)' : 'development only'}`,
            `Versions in the tree: ${a.versions.map(plain).join(', ')}`,
            `Dependency chain: ${a.dependents.map(plain).join(', ')}`,
            `Advisory: ${plain(a.url)}`,
            triage,
        ].join('\n'),
    };
}

function licenceIssue(p) {
    const licence = p.licence ?? 'none';
    return {
        key: `licence ${p.name} ${licence}`,
        title: `${TITLE_PREFIX}licence ${plain(p.name)} ${plain(licence)}`,
        body: [
            `Licence of ${plain(p.name)}@${plain(p.version)} is not permissive: ${p.licence === undefined ? 'no SPDX licence string in its package.json' : plain(p.licence)}`,
            triage,
        ].join('\n'),
    };
}

function expiredIssue(e) {
    const what = e.id ?? e.licence;
    return {
        key: `expired ${e.package} ${what}`,
        title: `${TITLE_PREFIX}allowlist entry expired: ${plain(e.package)} ${plain(what)}`,
        body: [
            `The audit-allowlist.json entry for ${plain(e.package)} ${plain(what)} expired on ${plain(e.expires)}.`,
            `It was accepted because: ${plain(e.reason)}`,
            `Triage it again, then renew the entry (a new expiry, a reason that still holds) or remove it and fix the advisory.`,
            triage,
        ].join('\n'),
    };
}

function couldntRunIssue(error) {
    const detail = plain(error).slice(0, MAX_ERROR_CHARS) || 'it printed nothing';
    return {
        key: 'couldnt-run',
        title: COULDNT_RUN_TITLE,
        body: [
            'The nightly dependency audit could not tell: the registry unreachable, yarn failing, output it could not read, or a malformed audit-allowlist.json. An outage is not a pass: no advisory is closed while this is open.',
            `What it said: ${detail}`,
            'This issue closes itself on the next night the audit runs.',
        ].join('\n'),
    };
}

/** The issues that should be open for one run's JSON report. */
function wanted(report) {
    return [
        ...report.failing.map(advisoryIssue),
        ...report.licences.map(licenceIssue),
        ...report.expired.map(expiredIssue),
    ];
}

/* Why a no-longer-failing issue is closing, from the report that dropped it. */
function whyClosed(title, report) {
    const named = rows => rows.some(r => title === advisoryIssue(r).title);
    const accepted = report.accepted.find(
        r =>
            title === (r.id !== undefined ? advisoryIssue(r) : licenceIssue(r)).title &&
            r.entry !== undefined,
    );
    if (accepted)
        return `accepted in audit-allowlist.json until ${plain(accepted.entry.expires)}: ${plain(accepted.entry.reason)}`;
    if (named(report.listed))
        return `now below the threshold (production ${plain(report.severity)}, development ${plain(report.devSeverity)}).`;
    return 'no longer reported by the audit: fixed (or the package is gone from the lockfile).';
}

/**
 * The actions for one run. `run` is `{ exit, report?, error? }`: the audit's exit code, its parsed
 * `--json` output (exit 0 or 1) and what it printed to stderr (exit 2). `openIssues` is every
 * open issue with `{ number, title, body }`; only those titled `audit: ` are ours. Returns
 * `{ kind: 'open', title, body }`, `{ kind: 'update', number, title, body }` or
 * `{ kind: 'close', number, title, comment }`. Exit 2 never closes an advisory's issue: it
 * couldn't tell.
 */
export function planActions({ run, openIssues }) {
    const ours = openIssues.filter(i => i.title.startsWith(TITLE_PREFIX));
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
        return actions;
    }
    if (run.exit !== 0 && run.exit !== 1)
        throw new Error(`the audit exited ${run.exit}, which it never does`);
    if (!run.report) throw new Error(`the audit exited ${run.exit} with no report`);
    const issues = wanted(run.report);
    const titles = new Set(issues.map(i => i.title));
    for (const issue of issues) settle(issue);
    for (const open of ours) {
        if (titles.has(open.title)) continue;
        const comment =
            open.title === COULDNT_RUN_TITLE
                ? 'The audit ran tonight and could tell, so this is closed.'
                : `Closed by the nightly audit: ${whyClosed(open.title, run.report)}`;
        actions.push({ kind: 'close', number: open.number, title: open.title, comment });
    }
    return actions;
}

/**
 * Runs the actions with `gh(args)`, which takes an argument list (never a shell line). Text goes
 * in by file (`bodyFile(text)` writes one and returns its path), never into an argument.
 */
export function executeActions(actions, { gh, bodyFile }) {
    for (const a of actions) {
        if (a.kind === 'open')
            gh(['issue', 'create', '--title', a.title, '--body-file', bodyFile(a.body)]);
        else if (a.kind === 'update')
            gh(['issue', 'edit', String(a.number), '--body-file', bodyFile(a.body)]);
        else if (a.kind === 'close') {
            gh(['issue', 'comment', String(a.number), '--body-file', bodyFile(a.comment)]);
            gh(['issue', 'close', String(a.number)]);
        } else throw new Error(`unknown audit action ${a.kind}`);
    }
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
