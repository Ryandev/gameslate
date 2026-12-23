/*
 * What the nightly freshness run does to GitHub issues, decided from the run's result and the open
 * issues, as a list of actions for a later step to carry out (FRESH-09 to FRESH-12). Pure: no
 * network, no gh, so the workflow's write-token job holds no repo code and runs only these actions.
 *
 * One rolling issue lists the dependencies with an update older than the gate; a second says the
 * check couldn't run. Their texts are made here from the result alone and are never run or
 * interpolated into a shell: the workflow passes each body as a file.
 */

export const STALE_TITLE = 'Dependencies with updates older than 7 days';
export const OUTAGE_TITLE = "The dependency freshness check couldn't run";

/* The most open issues the workflow lists; a list this long may have been cut, so it is an error. */
export const LIST_LIMIT = 1000;

/* npm's own package-name pattern: a name outside it is refused, never cleaned up. */
const NPM_NAME = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;

const checkName = name => {
    if (!NPM_NAME.test(name)) throw new Error(`not an npm package name: ${JSON.stringify(name)}`);
    return name;
};

/* Only issues the Actions bot wrote are ours: the repo is public and anyone can title an issue.
   `gh` prints the bot as `app/github-actions`; the bare login `github-actions` is a person's account. */
const BOT_LOGIN = 'app/github-actions';
export const isOurs = issue => issue.author?.login === BOT_LOGIN;

/* Text from outside goes in a fence longer than any backtick run in it, so it can't be markdown. */
export function fenced(text) {
    const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map(m => m[0].length));
    const fence = '`'.repeat(Math.max(3, longest + 1));
    return [fence, text, fence].join('\n');
}

const KIND_ORDER = { major: 0, minor: 1, patch: 2 };

/** The rolling issue's body: a table of what is behind, majors first. */
export function staleBody(stale) {
    const rows = [...stale]
        .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.name.localeCompare(b.name))
        .map(
            s =>
                `| ${checkName(s.name)} | ${checkName(s.workspace)} | ${s.current} | ${s.newer} | ${s.kind}${s.kind === 'major' ? ' (breaking)' : ''} | ${s.ageDays} |`,
        );
    return [
        'Each version below was published more than 7 days ago, so the install age gate lets it in.',
        'This issue is rewritten every night and closed when nothing is listed.',
        '',
        '| Package | Workspace | Current | Newer | Kind | Age (days) |',
        '| --- | --- | --- | --- | --- | --- |',
        ...rows,
        '',
    ].join('\n');
}

/** The outage issue's body: the reason is registry or error text, so it goes in a fence. */
export function outageBody(reason) {
    return [
        "Last night's freshness check could not tell whether any dependency is behind, so it is not",
        'reporting that none is. The rolling dependency issue is left as it was.',
        '',
        'Reason:',
        fenced(reason),
        '',
        'This issue is closed by the next night the check runs.',
        '',
    ].join('\n');
}

const openWithTitle = (existing, title) =>
    existing.find(issue => issue.title === title && issue.state === 'open' && isOurs(issue));

/**
 * `result` is `{ status: 'checked', stale }` or `{ status: 'unreachable', reason }`;
 * `existing` is `[{ number, title, state }]`. Returns `[{ op: 'create' | 'edit' | 'close',
 * number?, title, body }]`: `body` is the issue's text for create and edit, and the closing
 * comment for close.
 */
export function planIssues({ result, existing }) {
    if (existing.length >= LIST_LIMIT)
        throw new Error(`the open issue list reached the limit of ${LIST_LIMIT}`);
    const stale = openWithTitle(existing, STALE_TITLE);
    const outage = openWithTitle(existing, OUTAGE_TITLE);
    switch (result.status) {
        case 'unreachable': {
            const body = outageBody(result.reason);
            return [
                outage
                    ? { op: 'edit', number: outage.number, title: OUTAGE_TITLE, body }
                    : { op: 'create', title: OUTAGE_TITLE, body },
            ];
        }
        case 'checked': {
            const actions = [];
            if (outage)
                actions.push({
                    op: 'close',
                    number: outage.number,
                    title: OUTAGE_TITLE,
                    body: 'The check ran again.',
                });
            if (result.stale.length > 0) {
                const body = staleBody(result.stale);
                actions.push(
                    stale
                        ? { op: 'edit', number: stale.number, title: STALE_TITLE, body }
                        : { op: 'create', title: STALE_TITLE, body },
                );
            } else if (stale) {
                actions.push({
                    op: 'close',
                    number: stale.number,
                    title: STALE_TITLE,
                    body: 'Every dependency is current, or its newer version is under 7 days old.',
                });
            }
            return actions;
        }
        default:
            throw new Error(`unknown freshness result: ${JSON.stringify(result)}`);
    }
}
