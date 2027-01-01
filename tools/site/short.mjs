/*
 * The short addresses said aloud or typed (docs/specs/site.md, SITE-59): a page each, which goes on by
 * itself, with no script, to the place on the site it names. Discord's invite is the one that leaves it.
 */
import { DISCORD_URL, NAME, esc, textPage, to } from './shell.mjs';

/** Each short address, a folder at the site's root, with where it goes and what its page says meanwhile. */
export const SHORT = [
    { path: 'install/', goes: '../#get', title: `Get ${NAME}` },
    { path: 'games/', goes: '../#games', title: 'The games' },
    { path: 'help/', goes: '../#install', title: `Set up ${NAME}` },
    { path: 'discord/', goes: DISCORD_URL, title: `${NAME} on Discord` },
];

export const renderShortPage = ({ goes, title }) =>
    textPage({
        up: '../',
        title,
        description: title,
        goes,
        main: `<h1>${esc(title)}</h1>\n<p>It opens by itself. If it doesn’t, <a ${to(goes)}>open it here</a>.</p>`,
    });
