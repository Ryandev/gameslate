/* Settings → How to read GameSlate (SETTINGS-63): every mark the app uses, drawn by the same
 * components and CSS the screens use, so the key can't drift from them. The one place the marks
 * are explained: no mark is tappable for help (the maintainer, 2026-12-15). */
import type { ReactNode } from 'react';
import { CollectPicture } from '../widgets/CollectMark.js';
import { UntrackedCount } from '../widgets/MissionList.js';
import { DoneMark, InlineUnknownCount, StatusMark, UnknownMark } from '../widgets/GuideBits.js';
import { UnseenMark } from '../widgets/Spoilers.js';
import { FOG_INK } from '../map/MapVectorShapes.js';
import { PartnerMark } from '../MapPartners.js';

/* a neutral picture, no game's: a gem in two colours, so dimmed and greyed read against it */
const KEY_PICTURE = `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">' +
        '<path d="M16 3 27 12 16 29 5 12Z" fill="#3f9fd8"/>' +
        '<path d="M16 3 21 12 16 29 11 12Z" fill="#8fd3ff"/>' +
        '<path d="M5 12h22" stroke="#1d5f8c" stroke-width="1.5"/>' +
        '</svg>',
)}`;

const KEY: readonly { mark: ReactNode; text: string }[] = [
    { mark: <DoneMark />, text: 'Done or collected.' },
    { mark: <StatusMark status="not_done" kind="step" />, text: 'Still to do.' },
    {
        mark: <UnknownMark />,
        text: "Not tracked: GameSlate can't read it, so it may be done or not.",
    },
    {
        mark: <CollectPicture src={KEY_PICTURE} status="collected" />,
        text: 'In colour: you have it.',
    },
    { mark: <CollectPicture src={KEY_PICTURE} status="missing" />, text: 'Dimmed: still missing.' },
    {
        mark: <CollectPicture src={KEY_PICTURE} status="untracked" />,
        text: 'Grey in a dashed frame: not tracked.',
    },
    {
        /* the screens' own empty slot (SPOILERS-08, SPOILERS-11): solid, never dashed (design
         * rule 8) */
        mark: <span className="mm-mask-slot is-blank reading-key-slot" />,
        text: 'An empty place: not found yet, kept hidden.',
    },
    {
        mark: <CollectPicture src={null} status="untracked" />,
        text: 'A question mark: no picture yet.',
    },
    {
        mark: <InlineUnknownCount count="10/19" untracked={2} />,
        text: '10 of 19 done, held or collected, and 2 more not tracked.',
    },
    {
        mark: <UntrackedCount count="4/6" untracked={2} />,
        text: 'In Missions: 4 of 6 done, and under it 2 more not tracked.',
    },
    {
        /* SPOILERS-08: the screens' own "?" slot */
        mark: (
            <span className="mm-mask-slot is-unseen reading-key-slot">
                <UnseenMark />
            </span>
        ),
        text: 'A “?” you can reveal: not seen yet. Tap it, then Reveal, to see it.',
    },
    {
        /* MAP-29: the map's own veil, by its CSS */
        mark: <MapCellKey className="map-cell-left" />,
        text: 'A pale veil on the map: a place a list counts as still left.',
    },
    {
        /* MAP-29: a cell the game isn't reporting, dashed as every not-tracked mark is */
        mark: <MapCellKey className="map-cell-unread" />,
        text: 'A dashed edge on the map: a place the game isn’t reporting.',
    },
    {
        /* MAP-30 */
        mark: <MapCellKey className="map-cell-picked" />,
        text: 'Edged in gold on the map: the place a list opened.',
    },
    {
        /* MAP-19: the map's own fog, by its ink and CSS */
        mark: (
            <svg
                className="reading-key-cell"
                viewBox="0 0 24 24"
                width="24"
                height="24"
                aria-hidden
            >
                <g className="map-unexplored">
                    <rect x="3" y="3" width="18" height="18" style={{ fill: FOG_INK }} />
                </g>
            </svg>
        ),
        text: 'A grey shadow on the map: a place you haven’t been to yet.',
    },
    {
        /* COOP-05: the Map's own partner mark */
        mark: <PartnerMark player={2} screenHeadingDeg={0} />,
        text: 'A coloured arrow, Player 2 and up: another player in co-op.',
    },
    {
        /* MAP-50: ground shaded by height, a darker step beside a lighter one */
        mark: (
            <svg
                className="reading-key-cell reading-key-height"
                viewBox="0 0 24 24"
                width="24"
                height="24"
                aria-hidden
            >
                <rect x="3" y="3" width="9" height="18" fill="#5b6b82" />
                <rect x="12" y="3" width="9" height="18" fill="#9fb0c8" />
            </svg>
        ),
        text: 'Lighter ground on the map is higher than you, not the veil.',
    },
];

function MapCellKey({ className }: { className: string }) {
    return (
        <svg className="reading-key-cell" viewBox="0 0 24 24" width="24" height="24" aria-hidden>
            <rect x="3" y="3" width="18" height="18" className={className} />
        </svg>
    );
}

export function ReadingKeySection() {
    return (
        <div className="settings-section">
            <ul className="settings-plate reading-key">
                {KEY.map(({ text, mark }) => (
                    <li key={text}>
                        <span className="reading-key-mark">{mark}</span>
                        <span>{text}</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}
