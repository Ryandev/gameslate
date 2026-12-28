import { useContext } from 'react';
import { NEVER_READ, type PluginsResponse, type PluginView } from '@gameslate/sdk';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { MayChange } from './PluginFiles.js';

/*
 * What GameSlate reads, in Settings → Plugins (docs/specs/settings.md, SETTINGS-71 to 79): the
 * games being read now, what each plugin may read, Block / Allow for each game, and the blocks
 * that name nothing offered now. Every word from a manifest or a game is shown as text; the
 * labels are the core's.
 */

const sinceOf = (iso: string) =>
    new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** SETTINGS-71: one line a game, or why there is none. */
export function ReadingNow({ reading }: { reading: PluginsResponse['reading'] }) {
    return (
        <div className="plugin-block reading-now" aria-live="polite">
            <div className="sec-kicker">
                <span>Reading now</span>
            </div>
            {reading.length === 0 && (
                <p className="plugin-job-note">GameSlate isn&apos;t reading a game.</p>
            )}
            {reading.map(r => (
                <p key={r.gameId} className="plugin-job-note">
                    {r.known ? (
                        <>
                            <strong>{r.game}</strong>
                            {' · '}
                            {r.program ?? 'program unknown'}
                            {r.pid !== null && ` (process ${r.pid})`}
                            {r.build && ` · build ${r.build}`}
                            {r.how && ` · ${r.how}`}
                            {r.plugin && ` · ${r.plugin.name} ${r.plugin.version}`}
                            {r.since && ` · since ${sinceOf(r.since)}`}
                        </>
                    ) : (
                        <>
                            <strong>{r.game}</strong>
                            {' · reading, program unknown'}
                            {r.plugin && ` · ${r.plugin.name} ${r.plugin.version}`}
                        </>
                    )}
                </p>
            ))}
        </div>
    );
}

/** SETTINGS-72: what the plugin may read and fetch, in the lines shown at install. */
export function MayRead({ plugin }: { plugin: PluginView }) {
    if (plugin.mayRead.length === 0) return null;
    return (
        <div className="plugin-reading">
            <div className="sec-kicker">
                <span>May read</span>
            </div>
            {plugin.mayRead.map(line => (
                <p key={line} className="plugin-job-note">
                    {line}
                </p>
            ))}
        </div>
    );
}

/** A link-styled answer. While the PC is saving it, it says so and can't be pressed again
 * (SETTINGS-645). */
function AnswerLink(props: { label: string; words: string; saving: boolean; onPress: () => void }) {
    if (props.saving) {
        return (
            <button type="button" className="text-link-btn" disabled>
                Saving…
            </button>
        );
    }
    return (
        <button
            type="button"
            className="text-link-btn"
            aria-label={props.label}
            onClick={props.onPress}
        >
            {props.words}
        </button>
    );
}

/** SETTINGS-73, 75: Block reading / Allow reading for each game of the plugin. */
export function GameReading({ plugin, api }: { plugin: PluginView; api: PluginsApi }) {
    const mayChange = useContext(MayChange);
    return (
        <>
            {plugin.games.map(g => (
                <p key={g.id} className={`plugin-job-note${g.blocked ? ' is-error' : ''}`}>
                    {g.title}
                    {g.blocked && ': Not read: blocked in Settings'}{' '}
                    {mayChange && (
                        <AnswerLink
                            label={`${g.blocked ? 'Allow' : 'Block'} reading ${g.title}`}
                            words={g.blocked ? 'Allow reading' : 'Block reading'}
                            saving={api.isSaving(`game:${g.id}`)}
                            onPress={() => void api.blockGame(g.id, !g.blocked)}
                        />
                    )}
                </p>
            ))}
        </>
    );
}

/** SETTINGS-79: blocks that name nothing offered now, and the block file's problem (SETTINGS-78). */
export function BlocksNotOffered({
    blocks,
    api,
}: {
    blocks: PluginsResponse['blocks'];
    api: PluginsApi;
}) {
    const mayChange = useContext(MayChange);
    const rows = [
        ...blocks.games.map(id => ({
            key: `game:${id}`,
            name: id,
            allow: () => api.blockGame(id, false),
        })),
        ...blocks.folders.map(folder => ({
            key: `folder:${folder}`,
            name: folder,
            allow: () => api.blockFolder(folder, false),
        })),
    ];
    return (
        <>
            {blocks.problem && (
                <p className="plugin-job-note is-error" role="alert">
                    {blocks.problem}: GameSlate reads no game and builds no maps until the file
                    reading-blocks.json in its config folder is fixed or removed.
                </p>
            )}
            {rows.length > 0 && (
                <div className="plugin-reading">
                    <div className="sec-kicker">
                        <span>Blocked, not offered now</span>
                    </div>
                    {rows.map(r => (
                        <p key={r.key} className="plugin-job-note">
                            {r.name}{' '}
                            {mayChange && (
                                <AnswerLink
                                    label={`Allow ${r.name}`}
                                    words="Allow"
                                    saving={api.isSaving(r.key)}
                                    onPress={() => void r.allow()}
                                />
                            )}
                        </p>
                    ))}
                </div>
            )}
        </>
    );
}

/** SETTINGS-106: the programs no plugin ever reads, by kind. The core's fixed text: no process, no
 * plugin text, nothing of this PC, and it can't be changed from here. */
export function NeverRead() {
    return (
        /* a card, as Reading now is: bare on the page, its text sat on the themes' gold pages */
        <div className="plugin-block never-read">
            <div className="sec-kicker">
                <span>Never read</span>
            </div>
            <p className="plugin-job-note">
                No plugin can read these programs, whatever it lists, and you can&apos;t turn this
                off.
            </p>
            {NEVER_READ.map(kind => (
                <p key={kind.id} className="plugin-job-note">
                    <strong>{kind.title}</strong>
                    {': '}
                    {kind.programs.map(p => p.label).join(', ')}
                </p>
            ))}
        </div>
    );
}
