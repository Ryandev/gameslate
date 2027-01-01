/*
 * A game's page, at the site's `games/<slug>/` (docs/specs/site.md, SITE-24): what it runs on, what was
 * checked, its pictures, and every feature of the support list. The front page's script lifts the
 * article into a window of its own; with no script the link opens the page.
 */
import { DEMO_PATH, NAME, SOH_PATH, esc, pageShell, siteFooter, siteHeader, to } from './shell.mjs';
import { isZeldaPort, notesOf } from './game-notes.mjs';
import { inWords } from './games.mjs';
import { icon } from './icons.mjs';
import { MAP_SUBGROUPS, MAP_SUBGROUP_LABEL } from './sdk.mjs';
import { VIEWS } from './pictures.mjs';

/** Said at a game that the Mabel on offer can't bring yet (SITE-53). */
export const NEEDS_NEXT = `Needs the next ${NAME}`;
const NEXT_LINE = {
    all: `${NEEDS_NEXT}.`,
    some: `Some of this needs the next ${NAME}.`,
};

export const gamePath = entry => `games/${entry.slug}/`;

const GROUP_ICON = {
    map: 'map',
    items: 'items',
    missions: 'missions',
    ref: 'manual',
    chat: 'chat',
};

const img = (up, p) => `<img src="${up}${esc(p.src)}" alt="${esc(p.alt)}">`;
const device = (up, kind, p) =>
    p ? `<span class="dev ${kind}"><span class="f">${img(up, p)}</span></span>` : '';

/** The game on a monitor, the app on a tablet and a phone beside it: frames in the sheet, plain
 * pictures in them. `pair`: a phone shows only one of the two (SITE-43). */
export const scene = (up, { game, tablet, phone }) =>
    `<span class="scene${game ? '' : ' duo'}${!game && tablet && phone ? ' pair' : ''}">${
        game
            ? `<span class="dev mon"><span class="f"><span class="s">${img(up, game)}</span></span><span class="neck"></span><span class="foot"></span></span>`
            : ''
    }${device(up, 'tabl', tablet)}${device(up, 'phon', phone)}</span>`;

/** The gallery's pages: the game with the app beside it, then each view there is a picture of. */
export function galleryPages(pictures) {
    if (!pictures) return [];
    const views = VIEWS.filter(([v]) => pictures[v]?.tablet || pictures[v]?.phone);
    const beside = pictures.manual?.phone ?? pictures.items?.phone ?? pictures.missions?.phone;
    return [
        ...(pictures.game
            ? [
                  {
                      name: '',
                      scene: { game: pictures.game, tablet: pictures.map?.tablet, phone: beside },
                  },
              ]
            : []),
        ...views.map(([v, name]) => ({ name, scene: pictures[v] })),
    ];
}

const gallery = (up, pictures) => {
    const pages = galleryPages(pictures);
    if (pages.length === 0) return '';
    const page = p =>
        `<figure class="pg" data-name="${esc(p.name)}">${scene(up, p.scene)}${p.name ? `<figcaption>${esc(p.name)}</figcaption>` : ''}</figure>`;
    return `<div class="gal" role="group" aria-label="Pictures"><div class="gt" tabindex="0" aria-label="Pictures, swipe to browse">${pages.map(page).join('')}</div></div>
<p class="credit">${esc(pictures.credit)}</p>`;
};

const feature = f => {
    if (f.state === 'partial' && f.note)
        return `<li class="partial"><details><summary>${esc(f.label)} <small>partly</small></summary><p>${esc(f.note.replace(/\.?$/, '.'))}</p></details></li>`;
    const word = { yes: '', partial: ' <small>partly</small>', no: ' <small>not yet</small>' }[
        f.state
    ];
    return `<li class="${f.state}"><span>${esc(f.label)}${word}</span></li>`;
};
const list = features => `<ul>${features.map(feature).join('')}</ul>`;

/* the Map's features under its four parts; every other group in one list */
const group = g => {
    const parts = MAP_SUBGROUPS.map(id => [id, g.entries.filter(e => e.subgroup === id)]).filter(
        ([, l]) => l.length > 0,
    );
    const body =
        parts.length > 0
            ? `<div class="sub">${parts.map(([id, l]) => `<div><h3>${esc(MAP_SUBGROUP_LABEL[id])}</h3>${list(l)}</div>`).join('')}</div>`
            : `<div class="sub flat">${list(g.entries)}</div>`;
    return `<details class="grp" open data-name="${esc(g.label)}"><summary>${icon(GROUP_ICON[g.group])}${esc(g.label)}<span class="n">${g.have} of ${g.of}</span></summary>${body}</details>`;
};

/* what a button says of a fact that isn't checked on every row */
const someWords = anyChecked => (anyChecked ? 'on some of them' : 'in part');

/* "everywhere" only when every row was run and checked */
const verified = entry => {
    const ok = r => r.level === 'ok';
    const all = entry.rows.every(ok);
    const said = all ? 'everywhere' : someWords(entry.rows.some(ok));
    /* nothing of it was run: the button says so, and never "Verified" */
    const label = entry.rows.every(r => r.level === 'off')
        ? 'Untested'
        : `Verified<span class="vh"> ${said}</span>`;
    const cell = r => (r.tested === 'Missing' ? '<i>Missing</i>' : esc(r.tested));
    const rows = entry.rows
        .map(
            r =>
                `<tr class="v-${r.level}"><td>${esc(r.version)}</td><td>${esc(r.system)}</td><td>${esc(r.runsIn)}</td><td>${cell(r)}</td></tr>`,
        )
        .join('');
    return `<details class="ver"><summary><span class="vi ${all ? 'g' : 'a'}" aria-hidden="true"></span>${label}${icon('chev', 'cv')}</summary><div class="vm"><table><thead><tr><th scope="col">Version</th><th scope="col">System</th><th scope="col">Runs in</th><th scope="col">Tested</th></tr></thead><tbody>${rows}</tbody></table></div></details>`;
};

const chips = entry => {
    const testing = entry.windows !== 'Missing';
    const gets = entry.links
        .map(
            ([label, href]) =>
                `<a ${to(href)} target="_blank">${esc(label)}${icon('away')}<span class="vh"> (opens in a new tab)</span></a>`,
        )
        .join('');
    return `<div class="chips"><span>${icon('linux', 'os')}Linux${entry.proton ? ' <small>through Proton</small>' : ''}</span><span class="${testing ? 'w-test' : 'w-no'}">${icon('windows', 'os')}Windows <small>${testing ? 'in testing' : '<i>missing</i>'}</small></span>${
        entry.emulator ? `<span>${icon('pad')}${esc(entry.runsIn)}</span>` : ''
    }${gets}${verified(entry)}</div>`;
};

const versionsNote = entry => {
    const on = system =>
        entry.rows
            .filter(r => r.system === system)
            .flatMap(r => /\d+(?:\.\d+)+/.exec(r.version) ?? []);
    return `On Linux: ${inWords(on('Linux'))}. On Windows: ${inWords(on('Windows')) || 'none yet'}. Another version, or an unofficial build, isn’t read.`;
};

/* a game's notes, last on its page: a game with none has no section */
const notes = (up, entry) => {
    const own = notesOf(entry);
    if (own.length === 0) return '';
    const port = isZeldaPort(entry)
        ? `<p><a href="${up}${SOH_PATH}">Everything about this port</a></p>`
        : '';
    return `<section class="notes" aria-labelledby="notes-t"><h2 id="notes-t">Notes</h2><dl>${own
        .map(([t, d]) => `<div><dt>${esc(t)}</dt><dd>${esc(d ?? versionsNote(entry))}</dd></div>`)
        .join('')}</dl>${port}</section>`;
};

/* a port's own name doesn't say which game it is; every other title does, so it gets no line */
const portOf = entry =>
    entry.system === 'PC' && entry.title !== entry.gameTitle && entry.gameId !== 'doom'
        ? `<p class="soft">The PC version of ${esc(entry.gameTitle)}</p>`
        : '';

/** The article a game's page and its window share. `up` is the way to the site's root. */
export function gameArticle(entry, pictures, up) {
    return `<article class="game" data-game="${esc(entry.slug)}">
<h1 id="game-title" tabindex="-1">${esc(entry.title)}</h1>
${portOf(entry)}
${entry.needsNext ? `<p class="next">${esc(NEXT_LINE[entry.needsNext])}</p>` : ''}
${chips(entry)}
${gallery(up, pictures)}
<div class="cols">${entry.groups
        .filter(g => g.of > 0)
        .map(group)
        .join('')}</div>
${notes(up, entry)}
</article>`;
}

/** The page. */
export function renderGamePage(entry, pictures) {
    const up = '../../';
    return pageShell({
        up,
        title: `${entry.title} · ${NAME}`,
        description: `What ${NAME} shows for ${entry.title}, on ${entry.system}, and what was checked.`,
        body: `${siteHeader(up)}
<main id="main" class="w one-game">
${gameArticle(entry, pictures, up)}
<p class="go"><a class="btn" href="${up}#games">All games</a><a class="btn line" href="${up}${DEMO_PATH}">Try the demo</a></p>
</main>
${siteFooter(up)}`,
    });
}
