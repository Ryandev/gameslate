/**
 * The round piece of map from Mabel's icon, in dark greys, with the cursor on it black and
 * outlined by white dashes (SHELL-57). The map's outline is the icon's own (`public/icon.svg`);
 * it is a picture only, so a screen reader skips it.
 */
export function NoGameMark() {
    return (
        <svg
            className="no-game-mark"
            viewBox="0 0 100 100"
            width="120"
            height="120"
            aria-hidden="true"
            focusable="false"
        >
            <clipPath id="no-game-mark-disc">
                <circle cx="50" cy="50" r="46" />
            </clipPath>
            <g clipPath="url(#no-game-mark-disc)">
                <rect width="100" height="100" fill="#1d1c1a" />
                <g transform="translate(-4 -4) scale(1.08)">
                    <path
                        d="M-6 -6H26V8H38V-6H64V8H76V-6H106V30H94V42H106V74H94V64H76V42H84V30H76V18H64V30H56V38H66V68H56V80H68V106H34V80H46V68H34V56H24V70H14V80H24V106H-6V80H4V70H-6V38H4V26H-6Z"
                        fill="#34322f"
                        stroke="#55524c"
                        strokeWidth="1.5"
                        strokeLinejoin="round"
                    />
                </g>
            </g>
            <circle cx="50" cy="50" r="46" fill="none" stroke="#4a4742" strokeWidth="2.4" />
            <polygon
                transform="translate(50 48.5) scale(2.35) translate(-14 -13.5)"
                points="14,2 23,23 14,18 5,23"
                fill="#000"
                stroke="#fcfbf8"
                strokeWidth="1.2"
                strokeLinejoin="round"
                strokeDasharray="2 1.6"
            />
        </svg>
    );
}
