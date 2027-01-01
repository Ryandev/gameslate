import { guard, guardNotNull } from '../guard.js';
import type { GamePlugin, PluginSession } from '../plugin/index.js';
import type { PluginManifest } from '../plugin-package/manifest.js';
import { SourceFactsSchema } from '../sandbox-protocol.js';
import type { OpenedGame } from './open-game.js';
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
            const source: GamePlugin & { holdWhileRead: () => () => void } = {
                ...facts,
                open: () => {
                    const opened = games.open(game.id);
                    return typeof opened === 'string' ? opened : null;
                },
                createSession: memory => {
                    const opened = games.open(game.id);
                    /* a refusal reaches the reader as the failure it reports (it also asked `open` first) */
                    guard(typeof opened !== 'string', typeof opened === 'string' ? opened : '');
                    const reader = opened.live.sources[index];
                    guardNotNull(reader, `${game.id}: no source ${index}`);
                    const session = reader.createSession(memory);
                    return session === null ? null : holding(session, opened, games);
                },
                switchedOff: () => games.switchedOff(game.id),
                holdWhileRead: () => games.holdWhileRead(game.id),
            };
            return source;
        }),
    );
}

/* A session whose game stays open until it closes. Its engine may be stopped under it, by this game's code or
 * by another game's of the plugin: then it reads nothing and says so, and its reader asks for another
 * (PLUGINLOAD-32). */
function holding(session: PluginSession, opened: OpenedGame, games: OpenGames): PluginSession {
    const { gameId } = opened;
    const release = games.hold(gameId);
    return {
        /* not asked once stopped: what it answers would switch off the sandbox opened in its place */
        poll: () => (opened.isStopped() ? null : session.poll()),
        switchedOff: () =>
            opened.isStopped()
                ? (games.switchedOff(gameId) ?? { retryInMs: 0 })
                : (session.switchedOff?.() ?? null),
        close: () => {
            try {
                if (!opened.isStopped()) session.close();
            } finally {
                release();
            }
        },
    };
}
