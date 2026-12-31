/*
 * What no release page, and no log given to a drafting model, may name (RELPAGE-05, 08,
 * `docs/specs/release-page.md` (in the core repo)): a token, a home folder, a drive's path, a
 * network address, a machine's or a person's own name. Errs towards leaving a line out.
 *
 * The same file is the core's `tools/release-private.mjs` and the plugin template's; the template
 * test fails when they differ. Node built-ins only: the core's signing job loads it.
 */
import { isIPv6 } from 'node:net';

/** Text as a reader sees it: marks that show nothing could split "#12" or an address in two. */
export const visible = line => line.replace(/[\p{Cc}\p{Cf}]/gu, '');

/** The longest line read: a commit's subject or a wrapped body line is far shorter (RELPAGE-05). */
export const MAX_LINE_CHARS = 2000;

/* wider than the machine-paths test's pattern, which spares the made-up "C:\Users\Bob" in tests */
const HOME_FOLDER = /[\\/](?:home|Users)[\\/]+(?!user\b)\w/;
/* a mounted drive, or a drive's letter; a web address's path is neither */
const DRIVE = /(?<![\w.:/-])\/(?:mnt|media|run\/media|Volumes)\/\w|(?<!\w)[A-Za-z]:(?:\\+|\/)\w/;
/* the names every player's own app has */
const OWN_NAMES = new Set(['env', 'mabel', 'mabel']);
const MACHINE = /\b([\w-]+)\.(?:lan|local|localdomain|home\.arpa)(?![\w-]|\.\w)/gi;
/* name@host, with or without a dot; "sdk@0.8.0" and "checkout@v7" are versions */
const PERSON = /[\w%+-]@(?!v?\d)[A-Za-z]/;

/* the examples our rules give, and addresses that name no machine */
const EXAMPLE_ADDRESSES = new Set(['192.168.1.250', '127.0.0.1', '0.0.0.0', '::1']);
/* not `\b` before the first number: "v192.168.0.9" has none, and is an address all the same */
const V4 = /(?<!\d|\d\.)(?:\d{1,3}\.){3}\d{1,3}(?!\d)/g;
const VERSION_WORD = /\b(?:v|ver|version|build|release)\.?\s?$/i;

/* "Version 1.0.0.12" is a version, though four numbers with dots are an address's shape too. Only
 * a small one is let through (the first number under 10, the rest under 100): no LAN, loopback,
 * link-local, CGNAT or public address fits, so a word before an address spares nothing. */
function isVersion(quad, before) {
    const [first, ...rest] = quad.split('.').map(Number);
    return VERSION_WORD.test(before) && first < 10 && rest.every(n => n < 100);
}

/* Without a digit, "a::b" and "ab::cd" are code: only a run with three groups, or two of three
 * letters or more ("dead::beef"), is taken for an address. */
function looksLikeAddress(run) {
    if (!isIPv6(run)) return false;
    if (/\d/.test(run)) return true;
    const groups = run.split(':').filter(Boolean);
    return groups.length >= 3 || groups.filter(g => g.length >= 3).length >= 2;
}

function addressesIn(text) {
    /* a run may start straight after a colon ("ip:fe80::1"), so a leading single colon is tried off */
    const v6 = [...text.matchAll(/(?<![\w.])[\da-f:]{3,}(?!\w)/gi)]
        .map(([run]) => run.replace(/(?<!:):$/, ''))
        .filter(run => looksLikeAddress(run) || looksLikeAddress(run.replace(/^:(?!:)/, '')));
    const v4 = [...text.matchAll(V4)]
        .filter(m => !isVersion(m[0], text.slice(0, m.index)))
        .map(m => m[0]);
    return [...v4, ...v6];
}

const KINDS = [
    ['a home folder', text => HOME_FOLDER.test(text)],
    ['a drive’s path', text => DRIVE.test(text)],
    ['a network address', text => addressesIn(text).some(a => !EXAMPLE_ADDRESSES.has(a))],
    [
        'a machine’s name',
        text => [...text.matchAll(MACHINE)].some(m => !OWN_NAMES.has(m[1].toLowerCase())),
    ],
    ['a person’s address', text => PERSON.test(text)],
];

/** What `text` holds that no page may (never the text itself), or undefined. */
export function privateIn(text, secretPatterns) {
    /* before any pattern: a hostile line must not set the work, and errs towards leaving it out */
    if (text.length > MAX_LINE_CHARS) return 'a line too long to check';
    if (secretPatterns.some(p => p.test(text))) return 'something shaped like a token';
    return KINDS.find(([, holds]) => holds(text))?.[0];
}
