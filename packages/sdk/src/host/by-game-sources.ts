import { guard, guardNotNull } from '../guard.js';
import type { GamePlugin, PluginSession } from '../plugin/index.js';
import type { PluginManifest } from '../plugin-package/manifest-schema.js';
import { SourceFactsSchema } from '../sandbox-protocol-schema.js';
import type { OpenGames } from './open-games.js';

/*
 * The memory sources of a plugin by game, made from the manifest's facts alone, so that starting
 * Mabel runs none of the plugin's code (GAMECODE-07). Each source's code is in its game's file:
 * `open` opens that file (GAMECODE-12), and a session is made by the opened game's own source and
 * held open while it reads, so it is never the game closed for a third (GAMECODE-19).
 */
export function sourcesByGame(manifest: PluginManifest, games: OpenGames): GamePlugin[] {
    return manifest.games.flatMap(game =>
        (game.live?.sources ?? []).map((raw, index) => {
            const facts = SourceFactsSchema.parse(raw);
            const code = () => {
                const opened = games.open(game.id);
                return typeof opened === 'string' ? opened : opened.live.sources[index];
            };
            const source: GamePlugin = {
                ...facts,
                open: () => {
                    const opened = code();
                    return typeof opened === 'string' ? opened : null;
                },
                createSession: memory => {
                    const opened = code();
                    /* a refusal reaches the reader as the failure it reports (it also asked `open` first) */
                    guard(typeof opened !== 'string', typeof opened === 'string' ? opened : '');
                    guardNotNull(opened, `${game.id}: no source ${index}`);
                    const session = opened.createSession(memory);
                    return session === null ? null : holding(session, games.hold(game.id));
                },
                switchedOff: () =>
                    games.peek(game.id)?.live.sources[index]?.switchedOff?.() ?? null,
            };
            return source;
        }),
    );
}

/* A session whose game stays open until it closes. */
function holding(session: PluginSession, release: () => void): PluginSession {
    return {
        poll: () => session.poll(),
        switchedOff: () => session.switchedOff?.() ?? null,
        close: () => {
            try {
                session.close();
            } finally {
                release();
            }
        },
    };
}
