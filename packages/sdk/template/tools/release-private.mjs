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

/* wider than the machine-paths test's pattern, which spares the made-up "C:\Users\Bob" in tests */
const HOME_FOLDER = /[\\/](?:home|Users)[\\/]+(?!user\b)\w/;
/* a mounted drive, or a drive's letter; a web address's path is neither */
const DRIVE = /(?<![\w.:/-])\/(?:mnt|media|run\/media|Volumes)\/\w|(?<!\w)[A-Za-z]:(?:\\+|\/)\w/;
/* the names every player's own app has */
const OWN_NAMES = new Set(['env', 'gameslate', 'mabel']);
const MACHINE = /\b([\w-]+)\.(?:lan|local|localdomain|home\.arpa)(?![\w-]|\.\w)/gi;
/* name@host, with or without a dot; "sdk@0.8.0" and "checkout@v7" are versions */
const PERSON = /[\w%+-]@(?!v?\d)[A-Za-z]/;

/* the examples our rules give, and addresses that name no machine */
const EXAMPLE_ADDRESSES = new Set(['192.168.1.250', '127.0.0.1', '0.0.0.0', '::1']);
function addressesIn(text) {
    const v6 = [...text.matchAll(/(?<![\w.:])[\da-f:]{3,}(?!\w)/gi)]
        .map(([run]) => run.replace(/(?<!:):$/, ''))
        /* "::" and "a::b" are code, not addresses */
        .filter(run => /\d/.test(run) && isIPv6(run));
    return [...(text.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) ?? []), ...v6];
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
    if (secretPatterns.some(p => p.test(text))) return 'something shaped like a token';
    return KINDS.find(([, holds]) => holds(text))?.[0];
}
