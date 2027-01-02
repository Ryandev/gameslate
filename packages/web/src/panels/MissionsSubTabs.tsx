import { moveAlongButtons } from '../widgets/groupArrows.js';

export type MissionsSubTab = 'main' | 'side';

/* Main and Side Quests, only when Side has something: a dead tab is noise (MISSIONS-10) */
export function SubTabs(props: {
    subTab: MissionsSubTab;
    onChange: (next: MissionsSubTab) => void;
    sideEmpty: boolean;
}) {
    const tab = (id: MissionsSubTab, label: string) => (
        <button
            type="button"
            role="tab"
            aria-selected={props.subTab === id}
            className={`inv-subtab ${props.subTab === id ? 'active' : ''}`}
            onClick={() => props.onChange(id)}
        >
            <span>{label}</span>
        </button>
    );
    if (props.sideEmpty) return null;
    return (
        <div
            className="inv-subtabs"
            role="tablist"
            aria-label="Missions Views"
            onKeyDown={moveAlongButtons}
        >
            {tab('main', 'Main Quests')}
            {tab('side', 'Side Quests')}
        </div>
    );
}
