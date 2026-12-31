import type { PanelId } from '../settings/appConfig.js';
import { hashOfPlace } from '../settings/settings-route.js';
import { tabRows, type TabRules } from '../settings/tabs-shown.js';
import { OptionToggle } from './PanelChrome.js';
import { TAB_LABEL } from './ShellChrome.js';

/** What the Tabs page works from: the tabs the playing game offers, what this device hid, and
 * the way to switch one (SETTINGS-862). */
export interface TabsSettings {
    offered: readonly PanelId[];
    rules: TabRules;
    onToggle: (tab: PanelId) => void;
}

/* "Ref" is the bar's word for the Reference tab; the page has room for the whole name */
const TAB_NAME: Record<PanelId, string> = { ...TAB_LABEL, reference: 'Reference' };

/**
 * Settings → Tabs (SETTINGS-862 to 868): one switch for each tab the game offers. The state is a
 * mark and a word, never colour alone; the last tab shown can't be switched off, and Chat waits
 * for an AI with a link to set one up in place of its switch.
 */
export function TabsPage(props: TabsSettings & { onSetUpAi: () => void }) {
    const rows = tabRows(props.offered, props.rules);
    if (rows.length === 0) {
        return <p className="settings-row-note">Tabs show once a game is playing.</p>;
    }
    return (
        <div className="tabs-page">
            <p className="settings-row-note">
                Choose which tabs show on this device, for every game. A game only shows the tabs it
                has.
            </p>
            <ul className="settings-list">
                {rows.map(row => (
                    <li key={row.id} data-tab-row={row.id}>
                        {row.waitingForAi ? (
                            <div className="opt-row-btn tabs-waiting">
                                <span className="plugin-row-text">
                                    <span className="opt-row-label has-line">
                                        {TAB_NAME[row.id]}
                                    </span>
                                    <span className="plugin-row-line">
                                        ○ Hidden until you set up an AI.
                                    </span>
                                    <a
                                        href={hashOfPlace('ai')}
                                        onClick={e => {
                                            e.preventDefault();
                                            props.onSetUpAi();
                                        }}
                                    >
                                        Set up an AI
                                    </a>
                                </span>
                            </div>
                        ) : (
                            <>
                                <OptionToggle
                                    label={TAB_NAME[row.id]}
                                    line={row.shown ? '● Shown' : '○ Hidden'}
                                    checked={row.shown}
                                    disabled={row.last}
                                    onToggle={() => props.onToggle(row.id)}
                                />
                                {row.last && (
                                    <p className="settings-row-note">At least one tab stays on.</p>
                                )}
                            </>
                        )}
                    </li>
                ))}
            </ul>
        </div>
    );
}
