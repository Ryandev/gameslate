import type { NowView } from './now-view.js';
import {
    hashOfHelpQuestion,
    hashOfPlace,
    type SettingsPageId,
} from '../settings/settings-route.js';
import { SettingsButton } from './SettingsButton.js';
import { SettingsIcon } from './SettingsIcons.js';

const ACTIONS = {
    'set-up': { label: 'How to set up a game', address: hashOfHelpQuestion('set-up') },
    'no-show': { label: 'What to try', address: hashOfHelpQuestion('no-show') },
    plugins: { label: 'Open Plugins', address: hashOfPlace('plugins') },
} as const;

function Devices(props: { count: number | null; className: string }) {
    if (props.count === null) return null;
    return (
        <p className={props.className}>
            {props.count === 1 ? '1 device connected' : `${props.count} devices connected`}
        </p>
    );
}

/** The card at the top of Settings: what is playing or why nothing is, what to do about it, and the
 * page's one lead action (SETTINGS-167, 896 to 899). */
export function NowCard(props: { now: NowView; onGo: (id: SettingsPageId) => void }) {
    const { card, devices } = props.now;
    const action = card.action === null ? null : ACTIONS[card.action];
    return (
        <section className="settings-head" aria-label="Now">
            {/* said aloud when it changes: with no game this is the only place that says so (SHELL-31) */}
            <div role="status">
                <p className="settings-head-line">
                    {card.playing && <span className="settings-head-dot" aria-hidden="true" />}
                    {card.title}
                </p>
                {card.hint !== null && <p className="settings-head-sub">{card.hint}</p>}
            </div>
            {card.playing && <Devices count={devices} className="settings-head-sub" />}
            <div className="settings-head-btns">
                {action && (
                    <SettingsButton
                        kind="plain"
                        onClick={() => {
                            window.location.hash = action.address;
                        }}
                    >
                        {action.label}
                    </SettingsButton>
                )}
                <button
                    type="button"
                    className="settings-btn settings-btn-next settings-lead"
                    onClick={() => props.onGo('share')}
                >
                    <SettingsIcon name="phone" size={20} />
                    Add a phone or tablet
                </button>
            </div>
            {!card.playing && <Devices count={devices} className="settings-head-devices" />}
        </section>
    );
}
