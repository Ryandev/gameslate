/*
 * A release's notes, `release-notes/<version>.md`: the one source its page on GitHub is made from
 * (`release-page.mjs`) and, in the core, its tag's plain message (RELPAGE-01 to 08,
 * `docs/specs/release-page.md` (in the core repo)). Reading, checking and writing them out, with no
 * git and no files: what changed in the release is handed in.
 *
 * The same file is the core's `tools/release-notes.mjs` and the plugin template's; the template
 * test fails when they differ. Node built-ins only: the core's signing job loads it.
 */
import { MAX_LINE_CHARS, privateIn, visible } from './release-private.mjs';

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
/* a game whose disc or cartridge tests skipped, and why that is all right (RELPAGE-19) */
const NOT_RUN = /^Not run: ([\w./-]+(?:, [\w./-]+)*): (.+)$/;

/* a line indented under another carries it on; one over the limit is kept to its first
 * characters and marked, so no pattern reads it and nothing builds up (RELPAGE-05) */
function joinedLines(text) {
    const lines = [];
    text.replace(/\r\n/g, '\n')
        .split('\n')
        .forEach((raw, i) => {
            const last = lines.at(-1);
            const line = visible(raw).trimEnd();
            if (/^ {2,}\S/.test(line) && (last?.text || last?.long)) {
                if (!last.long) last.text += ` ${line.trim()}`;
            } else lines.push({ text: line, at: i + 1 });
            const now = lines.at(-1);
            if (now.text.length > MAX_LINE_CHARS) {
                now.text = '';
                now.long = true;
            }
        });
    return lines.filter(l => l.text || l.long);
}

const tooLong = at =>
    new Error(`line ${at} is too long to check (over ${MAX_LINE_CHARS} characters)`);

/* a line that names one thing: the title, a heading, a bullet or a "Left out" */
function readLine(notes, text) {
    const heading = /^## (.+)$/.exec(text);
    if (heading) return notes.sections.push({ name: heading[1].trim(), bullets: [] });
    const bullet = /^- (.+)$/.exec(text);
    if (bullet && notes.sections.length)
        return notes.sections.at(-1).bullets.push(bullet[1].trim());
    const left = LEFT_OUT.exec(text);
    if (left) return notes.leftOut.push({ names: left[1].split(', '), why: left[2] });
    const skipped = NOT_RUN.exec(text);
    if (skipped) return notes.notRun.push({ names: skipped[1].split(', '), why: skipped[2] });
    return undefined;
}

/**
 * The notes' parts: `{ title, doFirst?, sections: [{ name, bullets }], nothing?, leftOut:
 * [{ names, why }], lessons? }`. Throws on a line that is none of them, naming it.
 */
export function parseNotes(text) {
    const lines = joinedLines(text);
    const first = lines.shift();
    if (first?.long) throw tooLong(first.at);
    const title = /^# (.+)$/.exec(first?.text ?? '');
    if (!title) throw new Error('the notes start with "# <what is new in one line>"');
    const notes = { title: title[1].trim(), sections: [], leftOut: [], notRun: [] };
    for (const { text: line, at, long } of lines) {
        if (long) throw tooLong(at);
        const label = LABELS.find(([, shape]) => shape.test(line));
        if (label) {
            const [key, shape] = label;
            if (notes[key] !== undefined) throw new Error(`line ${at} says it twice: ${line}`);
            notes[key] = shape.exec(line)[1].trim();
        } else if (!readLine(notes, line))
            throw new Error(
                `line ${at} is no part of the notes: "${line}". They hold "# title", "Do this ` +
                    'first: …", "## <game>" with "- …" under it, "Nothing you\'ll notice: …", ' +
                    '"Left out: <game id or path, …>: <why>", "Not run: <game id, …>: <why>" and "Lessons: …"',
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

/* a number after a noun a player knows ("Player #1") is a place in a list, not a ticket */
const ORDINAL_NOUNS =
    'player|slot|track|level|stage|round|lap|cup|disc|disk|save|file|channel|port|controller|pad|rank|place|position|world|chapter|mission|act|part|number|no';
/* after such a noun only a small number is a place: "part #1155" is a ticket */
const TICKET = new RegExp(`(?<!\\b(?:${ORDINAL_NOUNS})\\s)#\\d|#\\d{3,}|\\bGH-\\d`, 'i');

const SITE = /:\/\/|\bwww\.|\b[\w-]+\.(?:com|org|net|io|dev|gg)\b/i;
const PATH = /\b[\w-]+\.[a-z]{2,}\/\w/;

const NOT_FOR_PLAYERS = [
    ['a ticket number', TICKET],
    [
        'a file name',
        /\b[\w-]+\.(?:[cm]?[jt]sx?|json|md|ya?ml|toml|sh|css|html|py|wasm|cpp|hpp|cc|cs|rs|go|lua|java|glsl|hlsl|frag|vert)\b|\b(?:plugin|packages|tools|docs|src)\/\w/,
    ],
    /* apart: "S.c" could be initials, a source file's name is longer */
    ['a file name', /\b[\w-]{3,}\.[chs]\b/],
    [
        'a commit type',
        /\b(?:feat|fix|chore|docs|refactor|test|style|ci|build|perf)(?:\([^)]*\)!?:|!?: )/,
    ],
    ['a commit', /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/],
    /* a site by its ending, or any name with a dot and a path: "mabel.local" is what a player types */
    [
        'a link',
        /* the path form is for lower case names: "Dr.Mario/Luigi" is a pair, not a site */
        { test: t => SITE.test(t) || PATH.test(t) },
    ],
    ['Markdown', /[`*]|~~|^\s*[#>]|\]\(|(?<!\w)_\w/],
];

/* a criterion's id, by the prefixes this repo's specs and log use: "AK-47" is a gun */
function idIn(text, idPrefixes) {
    const found = [...text.matchAll(/\b([A-Z][A-Z0-9]+)-\d+\b/g)];
    return found.find(m => idPrefixes.includes(m[1]))?.[0];
}

function wordProblems(text, facts) {
    /* before any pattern: a hostile line must not set the work, and errs towards leaving it out */
    if (text.length > MAX_LINE_CHARS)
        return [`a line too long to check (${text.length} characters, over ${MAX_LINE_CHARS})`];
    const problems = NOT_FOR_PLAYERS.filter(([, shape]) => shape.test(text)).map(
        ([what]) => `names ${what}`,
    );
    const id = idIn(text, facts.idPrefixes);
    if (id) problems.push(`names an id, ${id}`);
    const secret = privateIn(text, facts.secretPatterns);
    if (secret) problems.push(`names ${secret}`);
    return problems.map(p => `"${text}" ${p}`);
}

/* a whole title: "Mario Party 3" names no "Mario Party", so longer titles come out first */
function namesGame(text, title, games) {
    const longer = games
        .map(g => g.title)
        .filter(t => t !== title && t.includes(title))
        .sort((a, b) => b.length - a.length);
    const rest = longer.reduce((left, t) => left.replaceAll(t, '\n'), text);
    const whole = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![\\p{L}\\p{N}])${whole}(?![\\p{L}\\p{N}])`, 'u').test(rest);
}

/* "plugin/zelda/" covers what is under it; anything else is the path or id itself */
const covers = (name, thing) => name === thing || (name.endsWith('/') && thing.startsWith(name));

function sectionProblems(notes, facts) {
    const { every, noun } = facts;
    const known = [...(every ? [every] : []), ...facts.games.map(g => g.title)];
    return notes.sections.flatMap(({ name, bullets }, i) => {
        const problems = [];
        if (notes.sections.findIndex(s => s.name === name) !== i)
            problems.push(`"${name}" is a heading twice`);
        if (bullets.length < 1 || bullets.length > MAX_BULLETS)
            problems.push(`"${name}" has ${bullets.length} bullets, not 1 to ${MAX_BULLETS}`);
        const game = facts.games.find(g => g.title === name);
        if (!game && name !== every)
            problems.push(`"${name}" is no ${noun} here: ${known.join(', ')}`);
        else if (game && !facts.changed.includes(game.id) && !namedForShared(notes, facts, game))
            problems.push(
                `"${name}" is listed, but nothing it ships changed since ${facts.previous}. If a shared ` +
                    `file changed it, say so: "Left out: <path>: only ${name} …"`,
            );
        return problems;
    });
}

/* a shared file's own line may say it is this game's: "Left out: plugin/gpu.ts: only Xenogears …" */
const namedForShared = (notes, { shared, games }, game) =>
    notes.leftOut.some(
        l =>
            namesGame(l.why, game.title, games) &&
            l.names.some(n => shared.some(f => covers(n, f))),
    );

const leftNames = notes => notes.leftOut.flatMap(l => l.names);

/* every changed game and shared file is on the page, or left out with a reason */
function coverageProblems(notes, facts) {
    const listed = name => notes.sections.some(s => s.name === name);
    const left = leftNames(notes);
    const isLeft = thing => left.some(n => covers(n, thing));
    const missing = facts.games
        .filter(g => facts.changed.includes(g.id) && !listed(g.title) && !isLeft(g.id))
        .map(
            g =>
                `${g.title} changed since ${facts.previous} and isn't in the notes: add "## ${g.title}", ` +
                `or "Left out: ${g.id}: <why no player notices>"`,
        );
    const shared = listed(facts.every) ? [] : facts.shared.filter(f => !isLeft(f));
    if (shared.length)
        missing.push(
            `files every game shares changed (${shared.join(', ')}): add "## ${facts.every}", or ` +
                `"Left out: ${shared.join(', ')}: <why no player notices>"`,
        );
    return missing;
}

/* whatever else the notes say: a line about what didn't change is a slip */
function staleProblems(notes, facts) {
    const real = [...facts.changed, ...facts.shared];
    return leftNames(notes)
        .filter(n => !real.some(thing => covers(n, thing)))
        .map(n => `"Left out: ${n}", but it didn't change`);
}

function mapsProblems(notes, facts) {
    const moved = facts.games.filter(g => facts.mapsMoved.includes(g.id));
    const said = notes.doFirst ?? '';
    /* a plugin's one game needs no name: "the maps" are its maps */
    const unsaid = moved.filter(
        g =>
            !/\bmaps\b/i.test(said) ||
            (facts.games.length > 1 && !namesGame(said, g.title, facts.games)),
    );
    return unsaid.length
        ? [
              `the maps of ${unsaid.map(g => g.title).join(', ')} have to be built again, and "Do this ` +
                  'first: …" doesn\'t say so with the word "maps" and each name',
          ]
        : [];
}

/*
 * RELPAGE-27: "Do this first" asks for a game's maps only where that game's `mapsSince` is the
 * version released, and every such game is asked for. Read from each game of a plugin (`noun` "game"); the
 * core's areas have no maps, so nothing is asked of it. A game new in this release asks for
 * nothing (nobody has built its maps), and one `mapsProblems` already names isn't named twice.
 */
function mapsSinceProblems(notes, facts) {
    const { version } = facts;
    if (facts.noun !== 'game') return [];
    const said = notes.doFirst ?? '';
    const asksMaps = /\bmaps\b/i.test(said);
    const asked = game =>
        asksMaps && (facts.games.length === 1 || namesGame(said, game.title, facts.games));
    const fresh = id => (facts.newGames ?? []).includes(id);
    const problems = [];
    for (const game of facts.games) {
        const since = game.mapsSince;
        if (asked(game) && since !== version)
            problems.push(
                `"Do this first" asks for the maps of ${game.title} to be built again, but its mapsSince is ${since}, not ${version}`,
            );
        if (
            !asked(game) &&
            since === version &&
            !fresh(game.id) &&
            !facts.mapsMoved.includes(game.id)
        )
            problems.push(
                `the maps of ${game.title} have to be built again (its mapsSince is ${version}), and "Do this first: …" doesn't name them`,
            );
    }
    return problems;
}

/**
 * Everything wrong with a release's notes, one line each. `facts` is what the release changed:
 * `{ noun, every?, previous, games: [{ id, title }], changed: [id], shared: [path], mapsMoved:
 * [id], maxTagChars?, idPrefixes, secretPatterns }` (`release-page.mjs` reads them from git); `every` is the heading for
 * what belongs to no one game.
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
    return [
        ...problems,
        ...staleProblems(notes, facts),
        ...mapsProblems(notes, facts),
        ...mapsSinceProblems(notes, facts) /* RELPAGE-27: delete this line to turn it off */,
    ];
}

/** The headings' order wherever they are shown: by name. */
export const byName = sections =>
    [...sections].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));

/** The notes as plain text: the core's tag message, which Settings shows as written (UPDATES-19). */
export function plainText(notes) {
    const parts = [/[.!?]$/.test(notes.title) ? notes.title : `${notes.title}.`];
    if (notes.doFirst) parts.push(`Do this first: ${notes.doFirst}`);
    for (const { name, bullets } of byName(notes.sections))
        parts.push([`${name}:`, ...bullets.map(b => `- ${b}`)].join('\n'));
    if (notes.nothing) parts.push(`Nothing you'll notice: ${notes.nothing}`);
    return `${parts.join('\n\n')}\n`;
}

/* a zero-width space after the @, so GitHub links and tells nobody, and in ":word:", so it draws no
 * picture */
const inert = text => visible(text).replace(/@|:(?=[\w+-]+:)/g, '$&\u200b');
const asHtml = text =>
    inert(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/* text as text in Markdown, whatever it holds */
const asMarkdown = text =>
    asHtml(
        text
            .replace(/[\\`*_[\]#~|]/g, c => `\\${c}`)
            /* a list marker at the start of a line */
            .replace(/^(\d*)([-+.)])/, '$1\\$2'),
        /* GitHub's own way to say a dollar that opens no maths */
    ).replaceAll('$', '<span>$$</span>');

/** The page's title: "PlayStation 0.9.0: <what is new>". */
export const pageTitle = (notes, { name, version }) =>
    inert(`${name} ${version}: ${notes.title.replace(/\.$/, '')}`);

/* GitHub refuses a release body over 125,000 characters; the core had 2,049 changes waiting for
 * its next release (224,000 characters) on 2026-12-30 */
export const MAX_LOG_CHARS = 90_000;

function changeLog({ subjects, secretPatterns }) {
    const lines = [];
    let room = MAX_LOG_CHARS;
    for (const subject of subjects.map(visible)) {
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

/** Where a release of the core is got: the Windows Setup program and the Linux line, for its page here
 * and the site's popup alike (RELPAGE-15, SITE-50). `slug` is the repo's `owner/name`. */
export const installWays = ({ slug, version }) => ({
    setupUrl: `https://github.com/${slug}/releases/download/v${version}/Mabel-${version}-Setup.exe`,
    linuxLine: `curl -fsSL https://raw.githubusercontent.com/${slug}/v${version}/deploy/linux/install.sh | sh`,
});

/* GitHub adds the button that copies a code block by itself */
const installPart = ({ setupUrl, linuxLine, pictureUrl }) => [
    '## Install',
    '**Windows**',
    `<a href="${setupUrl}"><img src="${pictureUrl}" alt="Download Mabel for Windows" width="290" height="52"></a>`,
    'Windows says "unknown publisher": click **More info**, then **Run anyway**.',
    '**Linux:** paste this line into a terminal.',
    `\`\`\`\n${linuxLine}\n\`\`\``,
    "## What's new",
];

/**
 * The page's Markdown. `release` is `{ previous?, version, subjects, compareUrl?, install?,
 * secretPatterns }`; the subjects go in a `<pre>`, where GitHub reads no Markdown, link or mention.
 * `install` is the core's alone: a plugin is installed from the app.
 */
export function pageBody(notes, release) {
    const parts = release.install ? installPart(release.install) : [];
    if (notes.doFirst) parts.push(`**Do this first:** ${asMarkdown(notes.doFirst)}`);
    for (const { name, bullets } of byName(notes.sections))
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
