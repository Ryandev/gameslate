import { useState } from 'react';
import type { JobStatus } from '@gameslate/sdk';
import type { PluginsApi } from '../hooks/usePlugins.js';
import type { GameEntry } from '../settings/games-list.js';
import { mapsCardOf, type MapsButton } from '../settings/game-maps.js';
import { hashOfPlace } from '../settings/settings-route.js';
import { SettingsButton, SettingsButtons } from './SettingsButton.js';
import { SettingsIcon } from './SettingsIcons.js';

/* One game's page under Settings → Games: its maps, its permissions and its plugin
 * (SETTINGS-226 to 232). */

export interface GamePageProps {
    entry: GameEntry;
    job: JobStatus | null;
    /** the PC or a paired device (PAIRING-16); undefined while that isn't known */
    mayChange: boolean | undefined;
    api: Pick<PluginsApi, 'startJob' | 'cancelJob'>;
    onPlugins: () => void;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Presses of the Maps card: a build starts from the folder the card chose, Stop cancels; the PC's
 * refusal is shown under them. */
function useMapsPress(api: GamePageProps['api'], gameId: string) {
    const [problem, setProblem] = useState<string | null>(null);
    const [starting, setStarting] = useState(false);
    const press = (b: MapsButton) => {
        setProblem(null);
        if (b.kind === 'stop') {
            api.cancelJob().then(undefined, (e: unknown) => setProblem(errorText(e)));
            return;
        }
        if (b.folder === undefined) return;
        setStarting(true);
        api.startJob(gameId, b.folder).then(
            () => setStarting(false),
            (e: unknown) => {
                setStarting(false);
                setProblem(errorText(e));
            },
        );
    };
    return { problem, starting, press };
}

function MapsCard(props: GamePageProps) {
    const { entry, job, mayChange } = props;
    const card = mapsCardOf({ game: entry.game, job, filesAccepted: entry.filesAccepted });
    const { problem, starting, press } = useMapsPress(props.api, entry.game.id);
    const may = mayChange === true;
    return (
        <section className="games-card" aria-label="Maps">
            <div className="games-maps-top">
                <p className="games-headline">{card.headline}</p>
                {may && (card.buttons.length > 0 || card.showDelete) && (
                    <SettingsButtons>
                        {card.buttons.map(b => (
                            <SettingsButton
                                key={b.kind}
                                kind="plain"
                                disabled={b.off !== undefined || starting}
                                onClick={() => press(b)}
                            >
                                {b.label}
                            </SettingsButton>
                        ))}
                        {card.showDelete && (
                            <SettingsButton kind="danger" disabled onClick={() => undefined}>
                                Delete
                            </SettingsButton>
                        )}
                    </SettingsButtons>
                )}
            </div>
            <dl className="games-now">
                <dt>Now</dt>
                <dd>{card.now}</dd>
                {may &&
                    card.buttons.map(b => (
                        <div key={b.kind} className="games-now-row">
                            <dt>{b.label}</dt>
                            <dd>{b.help}</dd>
                        </div>
                    ))}
            </dl>
            {may &&
                card.buttons.flatMap(b =>
                    b.off === undefined
                        ? []
                        : [
                              <p key={b.kind} className="games-note">
                                  {b.off}
                              </p>,
                          ],
                )}
            {may && card.showDelete && <p className="games-note">{card.deleteNote}</p>}
            {mayChange === false && (
                <p className="games-note">Only the PC or a paired device changes maps.</p>
            )}
            {problem !== null && (
                <p className="games-note is-error" role="alert">
                    {problem}
                </p>
            )}
        </section>
    );
}

/** A game's page: what its maps are doing, whether reading it is allowed, and who provides it. */
export function GamePage(props: GamePageProps) {
    const { entry } = props;
    return (
        <div className="games-game">
            <p className="games-system">{entry.pluginName}</p>
            <h3 className="settings-group-title">Maps</h3>
            <MapsCard {...props} />
            <ul className="settings-list">
                <li>
                    <div className="settings-row">
                        <span className="settings-row-title">Permissions</span>
                        <span className="settings-state">
                            <span aria-hidden="true">● </span>
                            {entry.game.blocked ? 'Reading blocked' : 'Reading allowed'}
                        </span>
                    </div>
                </li>
                <li>
                    <a
                        className="settings-row"
                        href={hashOfPlace('plugins')}
                        onClick={e => {
                            e.preventDefault();
                            props.onPlugins();
                        }}
                    >
                        <span className="settings-row-title">
                            Provided by
                            <span className="games-sub">{entry.pluginName} plugin</span>
                        </span>
                        <span className="settings-state">{entry.version}</span>
                        <span className="settings-chevron">
                            <SettingsIcon name="chevron" size={16} />
                        </span>
                    </a>
                </li>
            </ul>
        </div>
    );
}
