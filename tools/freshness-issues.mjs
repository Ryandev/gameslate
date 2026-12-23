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

const KIND_ORDER = { major: 0, minor: 1, patch: 2 };

/** The rolling issue's body: a table of what is behind, majors first. */
export function staleBody(stale) {
    const rows = [...stale]
        .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.name.localeCompare(b.name))
        .map(
            s =>
                `| ${s.name} | ${s.workspace} | ${s.current} | ${s.newer} | ${s.kind}${s.kind === 'major' ? ' (breaking)' : ''} | ${s.ageDays} |`,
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

/** The outage issue's body: the reason is our own text from the check, as plain text. */
export function outageBody(reason) {
    return [
        "Last night's freshness check could not tell whether any dependency is behind, so it is not",
        'reporting that none is. The rolling dependency issue is left as it was.',
        '',
        `Reason: ${reason}`,
        '',
        'This issue is closed by the next night the check runs.',
        '',
    ].join('\n');
}

const openWithTitle = (existing, title) =>
    existing.find(issue => issue.title === title && issue.state === 'open');

/**
 * `result` is `{ status: 'checked', stale }` or `{ status: 'unreachable', reason }`;
 * `existing` is `[{ number, title, state }]`. Returns `[{ op: 'create' | 'edit' | 'close',
 * number?, title, body }]`: `body` is the issue's text for create and edit, and the closing
 * comment for close.
 */
export function planIssues({ result, existing }) {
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
