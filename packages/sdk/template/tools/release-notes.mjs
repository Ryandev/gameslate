/*
 * A release's notes, `release-notes/<version>.md`: the one source its page on GitHub is made from
 * (`release-page.mjs`) and, in the core, its tag's plain message (RELPAGE-01 to 08,
 * `docs/specs/release-page.md` (in the core repo)). Reading, checking and writing them out, with no
 * git and no files: what changed in the release is handed in.
 *
 * The same file is the core's `tools/release-notes.mjs` and the plugin template's; the template
 * test fails when they differ. Node built-ins only: the core's signing job loads it.
 */

export const MAX_BULLETS = 5;
/* GitHub cuts a longer release title */
const MAX_TITLE_CHARS = 200;
/** The heading for what every game of the plugin gets. */
export const EVERY_GAME = 'All games';

const LABELS = [
    ['doFirst', /^Do this first: (.+)$/],
    ['nothing', /^Nothing you['’]ll notice: (.+)$/],
    ['lessons', /^Lessons: (.+)$/],
];
/* names are game or area ids, or paths: none holds a space, so the first ": " ends them */
const LEFT_OUT = /^Left out: ([\w./-]+(?:, [\w./-]+)*): (.+)$/;

/* a line indented under another carries it on */
function joinedLines(text) {
    const lines = [];
    text.replace(/\r\n/g, '\n')
        .split('\n')
        .forEach((raw, i) => {
            const last = lines.at(-1);
            if (/^ {2,}\S/.test(raw) && last?.text) last.text += ` ${raw.trim()}`;
            else lines.push({ text: raw.trimEnd(), at: i + 1 });
        });
    return lines.filter(l => l.text);
}

/* a line that names one thing: the title, a heading, a bullet or a "Left out" */
function readLine(notes, text) {
    const heading = /^## (.+)$/.exec(text);
    if (heading) return notes.sections.push({ name: heading[1].trim(), bullets: [] });
    const bullet = /^- (.+)$/.exec(text);
    if (bullet && notes.sections.length) return notes.sections.at(-1).bullets.push(bullet[1]);
    const left = LEFT_OUT.exec(text);
    if (left) return notes.leftOut.push({ names: left[1].split(', '), why: left[2] });
    return undefined;
}

/**
 * The notes' parts: `{ title, doFirst?, sections: [{ name, bullets }], nothing?, leftOut:
 * [{ names, why }], lessons? }`. Throws on a line that is none of them, naming it.
 */
export function parseNotes(text) {
    const lines = joinedLines(text);
    const title = /^# (.+)$/.exec(lines.shift()?.text ?? '');
    if (!title) throw new Error('the notes start with "# <what is new in one line>"');
    const notes = { title: title[1].trim(), sections: [], leftOut: [] };
    for (const { text: line, at } of lines) {
        const label = LABELS.find(([, shape]) => shape.test(line));
        if (label) {
            const [key, shape] = label;
            if (notes[key] !== undefined) throw new Error(`line ${at} says it twice: ${line}`);
            notes[key] = shape.exec(line)[1];
        } else if (!readLine(notes, line))
            throw new Error(
                `line ${at} is no part of the notes: "${line}". They hold "# title", "Do this ` +
                    'first: …", "## <game>" with "- …" under it, "Nothing you\'ll notice: …", ' +
                    '"Left out: <game id or path, …>: <why>" and "Lessons: …"',
            );
    }
    return notes;
}

/* what the page and the tag say; "Left out" and "Lessons" name files, and stay off both */
const publicTexts = notes => [
    notes.title,
    ...[notes.doFirst, notes.nothing].filter(t => t !== undefined),
    ...notes.sections.flatMap(s => s.bullets),
];

const NOT_FOR_PLAYERS = [
    ['a ticket number', /(?:^|[^\w&])#\d+|\bGH-\d+/],
    [
        'a file name',
        /\b[\w-]+\.(?:[cm]?[jt]sx?|json|md|ya?ml|sh|css|html|py|wasm)\b|\b(?:plugin|packages|tools|docs|src)\/\w/i,
    ],
    [
        'a commit type',
        /\b(?:feat|fix|chore|docs|refactor|test|style|ci|build|perf)(?:\([^)]*\)!?:|!?: )/,
    ],
    ['a commit', /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/],
    ['a link', /https?:\/\/|\bwww\./i],
    ['Markdown', /[`*]|\]\(|(?:^|\s)_\w/],
];

/* a criterion's id, by the prefixes this repo's specs and log use: "AK-47" is a gun */
function idIn(text, idPrefixes) {
    const found = [...text.matchAll(/\b([A-Z][A-Z0-9]+)-\d+\b/g)];
    return found.find(m => idPrefixes.includes(m[1]))?.[0];
}

function wordProblems(text, facts) {
    const problems = NOT_FOR_PLAYERS.filter(([, shape]) => shape.test(text)).map(
        ([what]) => `names ${what}`,
    );
    const id = idIn(text, facts.idPrefixes);
    if (id) problems.push(`names an id, ${id}`);
    const secret = privateIn(text, facts.secretPatterns);
    if (secret) problems.push(`names ${secret}`);
    return problems.map(p => `"${text}" ${p}`);
}

/* the machine-paths test's own pattern (a test holds the two equal) */
export const HOME_FOLDER = String.raw`(/home/|/Users/|\\Users\\)(?!user\b)[a-z][a-z0-9_-]*`;
/* the examples our rules give, and addresses that name no machine */
const EXAMPLE_ADDRESSES = new Set(['192.168.1.250', '127.0.0.1', '0.0.0.0']);

/** What `text` holds that no page may (never the text itself), or undefined. */
export function privateIn(text, secretPatterns) {
    if (secretPatterns.some(p => p.test(text))) return 'something shaped like a token';
    if (new RegExp(HOME_FOLDER).test(text)) return 'a home folder';
    const addresses = text.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) ?? [];
    return addresses.some(a => !EXAMPLE_ADDRESSES.has(a)) ? 'a network address' : undefined;
}

/* "plugin/zelda/" covers what is under it; anything else is the path or id itself */
const covers = (name, thing) => name === thing || (name.endsWith('/') && thing.startsWith(name));

function sectionProblems(notes, facts) {
    const known = [EVERY_GAME, ...facts.games.map(g => g.title)];
    const { every, noun } = facts;
    return notes.sections.flatMap(({ name, bullets }, i) => {
        const problems = [];
        if (notes.sections.findIndex(s => s.name === name) !== i)
            problems.push(`"${name}" is a heading twice`);
        if (bullets.length < 1 || bullets.length > MAX_BULLETS)
            problems.push(`"${name}" has ${bullets.length} bullets, not 1 to ${MAX_BULLETS}`);
        const game = facts.games.find(g => g.title === name);
        if (!game && !(every && name === EVERY_GAME))
            problems.push(`"${name}" is no ${noun} here: ${known.slice(every ? 0 : 1).join(', ')}`);
        else if (game && !facts.changed.includes(game.id) && !namedForShared(notes, facts, game))
            problems.push(
                `"${name}" is listed, but nothing it ships changed since ${facts.previous}. If a shared ` +
                    `file changed it, say so: "Left out: <path>: only ${name} …"`,
            );
        return problems;
    });
}

/* a shared file's own line may say it is this game's: "Left out: plugin/gpu.ts: only Xenogears …" */
const namedForShared = (notes, { shared }, game) =>
    notes.leftOut.some(
        l => l.why.includes(game.title) && l.names.some(n => shared.some(f => covers(n, f))),
    );

/* every changed game and shared file is on the page, or left out with a reason */
function coverageProblems(notes, facts) {
    const listed = name => notes.sections.some(s => s.name === name);
    const left = notes.leftOut.flatMap(l => l.names);
    const isLeft = thing => left.some(n => covers(n, thing));
    const missing = facts.games
        .filter(g => facts.changed.includes(g.id) && !listed(g.title) && !isLeft(g.id))
        .map(
            g =>
                `${g.title} changed since ${facts.previous} and isn't in the notes: add "## ${g.title}", ` +
                `or "Left out: ${g.id}: <why no player notices>"`,
        );
    const shared = listed(EVERY_GAME) ? [] : facts.shared.filter(f => !isLeft(f));
    if (shared.length)
        missing.push(
            `files every game shares changed (${shared.join(', ')}): add "## ${EVERY_GAME}", or ` +
                `"Left out: ${shared.join(', ')}: <why no player notices>"`,
        );
    const real = [...facts.changed, ...facts.shared];
    const stale = left.filter(n => !real.some(thing => covers(n, thing)));
    return [...missing, ...stale.map(n => `"Left out: ${n}", but it didn't change`)];
}

function mapsProblems(notes, facts) {
    const moved = facts.games.filter(g => facts.mapsMoved.includes(g.id));
    const said = notes.doFirst ?? '';
    /* a plugin's one game needs no name: "the maps" are its maps */
    const unsaid = moved.filter(
        g => !/\bmaps\b/i.test(said) || (facts.games.length > 1 && !said.includes(g.title)),
    );
    return unsaid.length
        ? [
              `the maps of ${unsaid.map(g => g.title).join(', ')} have to be built again, and "Do this ` +
                  'first: …" doesn\'t say so with the word "maps" and each name',
          ]
        : [];
}

/**
 * Everything wrong with a release's notes, one line each. `facts` is what the release changed:
 * `{ noun, every, previous, games: [{ id, title }], changed: [id], shared: [path], mapsMoved:
 * [id], maxTagChars?, idPrefixes, secretPatterns }` (`release-page.mjs` reads them from git).
 */
export function notesProblems(notes, facts) {
    const problems = publicTexts(notes).flatMap(t => wordProblems(t, facts));
    if (notes.title.length > MAX_TITLE_CHARS)
        problems.push(`the title is over ${MAX_TITLE_CHARS} characters`);
    if (plainText(notes).trim().length > (facts.maxTagChars ?? Infinity))
        problems.push(`the notes are over ${facts.maxTagChars} characters as a tag's message`);
    if (notes.nothing !== undefined) {
        if (notes.sections.length)
            problems.push(`"Nothing you'll notice" goes with no heading, and the notes have some`);
    } else if (!notes.sections.length)
        problems.push(
            `the notes name no ${facts.noun}: add one, or "Nothing you'll notice: <why>"`,
        );
    else problems.push(...sectionProblems(notes, facts), ...coverageProblems(notes, facts));
    return [...problems, ...mapsProblems(notes, facts)];
}

const sorted = sections =>
    [...sections].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));

/** The notes as plain text: the core's tag message, which Settings shows as written (UPDATES-19). */
export function plainText(notes) {
    const parts = [/[.!?]$/.test(notes.title) ? notes.title : `${notes.title}.`];
    if (notes.doFirst) parts.push(`Do this first: ${notes.doFirst}`);
    for (const { name, bullets } of sorted(notes.sections))
        parts.push([`${name}:`, ...bullets.map(b => `- ${b}`)].join('\n'));
    if (notes.nothing) parts.push(`Nothing you'll notice: ${notes.nothing}`);
    return `${parts.join('\n\n')}\n`;
}

/* a zero-width space after the @: GitHub links and tells nobody */
const noMention = text => text.replace(/@/g, '@\u200b');
const asHtml = text =>
    noMention(text)
        .replace(/\p{Cc}/gu, '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
/* text as text in Markdown, whatever it holds */
const asMarkdown = text =>
    asHtml(
        text
            .replace(/[\\`*_[\]#~|]/g, c => `\\${c}`)
            /* a list marker at the start of a line */
            .replace(/^(\d*)([-+.)])/, '$1\\$2'),
    );

/** The page's title: "PlayStation 0.9.0: <what is new>". */
export const pageTitle = (notes, { name, version }) =>
    noMention(`${name} ${version}: ${notes.title.replace(/\.$/, '')}`);

/* GitHub refuses a release body over 125,000 characters; the core had 2,049 changes waiting for
 * its next release (224,000 characters) on 2026-12-30 */
export const MAX_LOG_CHARS = 90_000;

function changeLog({ subjects, secretPatterns }) {
    const lines = [];
    let room = MAX_LOG_CHARS;
    for (const subject of subjects) {
        const found = privateIn(subject, secretPatterns);
        const line = found ? `(a line left out: it named ${found})` : asHtml(subject);
        room -= line.length + 1;
        if (room < 0) break;
        lines.push(line);
    }
    const rest = subjects.length - lines.length;
    if (rest > 0) lines.push(`… and ${rest} earlier changes`);
    return lines;
}

/**
 * The page's Markdown. `release` is `{ previous?, version, subjects, compareUrl?, secretPatterns }`;
 * the subjects go in a `<pre>`, where GitHub reads no Markdown, link or mention.
 */
export function pageBody(notes, release) {
    const parts = [];
    if (notes.doFirst) parts.push(`**Do this first:** ${asMarkdown(notes.doFirst)}`);
    for (const { name, bullets } of sorted(notes.sections))
        parts.push(
            `### ${asMarkdown(name)}\n\n${bullets.map(b => `- ${asMarkdown(b)}`).join('\n')}`,
        );
    if (notes.nothing) parts.push(`Nothing you'll notice: ${asMarkdown(notes.nothing)}`);
    const since = release.previous ? ` since ${release.previous}` : '';
    parts.push(
        `<details>\n<summary>Every change${since}</summary>`,
        `<pre>\n${changeLog(release).join('\n')}\n</pre>`,
    );
    if (release.compareUrl)
        parts.push(`[Compare ${release.previous} with ${release.version}](${release.compareUrl})`);
    parts.push('</details>');
    return `${parts.join('\n\n')}\n`;
}
