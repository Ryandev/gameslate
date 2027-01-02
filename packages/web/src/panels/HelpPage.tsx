/* Settings → Help (docs/specs/settings.md, SETTINGS-846, 901 to 904; pairing.md, PAIRING-21, 146):
 * the questions, by topic, one answered at a time. Share's i opens it with the public Wi-Fi question
 * open, and the card at the top of Settings with how to set up a game, or what to try. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { NetworkAccessResponse } from '@mabelguide/sdk';
import { useOpensSetup } from '../banners/SetupAsk.js';
import { BrowserLink, SetupAnswer, StuckAnswer } from '../banners/SetupHelp.js';
import { usedKeys } from '../gamepad/keyedInput.js';
import { GAMES_LIST_URL } from '../settings/appConfig.js';
import {
    hashOfPlace,
    hashOfHelpQuestion,
    helpQuestionFromHash,
    type HelpQuestionId,
    type SettingsPageId,
} from '../settings/settings-route.js';
import { HelpEntry, Whole } from './HelpEntry.js';
import { authorityOf, useNetwork } from './NetworkSwitch.js';

export const SETUP_QUESTION = 'How do I set up Mabel with my game?';
export const NO_SHOW_QUESTION = 'My game doesn’t show up';
export const MAPS_QUESTION = 'Where are my maps?';
export const CONNECT_QUESTION = 'It won’t connect';
export const UNSAFE_QUESTION = 'The browser says it isn’t safe';
export const ANDROID_QUESTION = 'Android won’t open the certificate';
/** The question Share's i asks, and its name to a screen reader. */
export const WIFI_QUESTION = 'Is it safe on public Wi-Fi?';
export const PRIMARY_QUESTION = 'What is the primary device?';
export const SENDS_QUESTION = 'What does Mabel read and send?';
export const STUCK_QUESTION = 'Still stuck?';
type Question =
    | typeof SETUP_QUESTION
    | typeof NO_SHOW_QUESTION
    | typeof MAPS_QUESTION
    | typeof CONNECT_QUESTION
    | typeof UNSAFE_QUESTION
    | typeof ANDROID_QUESTION
    | typeof WIFI_QUESTION
    | typeof PRIMARY_QUESTION
    | typeof SENDS_QUESTION
    | typeof STUCK_QUESTION;

const ADDRESSED: Record<HelpQuestionId, Question> = {
    'set-up': SETUP_QUESTION,
    'no-show': NO_SHOW_QUESTION,
};

/* The PC's answers that a line needs (its system, who keeps the switch, the certificate) leave that line
 * out until they are in: the rest is true without it */
type Pc = NetworkAccessResponse | undefined;

/** What the group's questions are drawn from: a question, whether it is the open one, and its press. */
type EntryOf = (question: Question) => {
    question: Question;
    level: 4;
    open: boolean;
    onToggle: () => void;
};

/** A button that goes to another page of Settings. */
function PageButton(props: { page: SettingsPageId; children: string }) {
    return (
        <div className="no-game-actions">
            <button
                type="button"
                className="tool-btn no-game-action"
                onClick={() => {
                    window.location.hash = hashOfPlace(props.page);
                }}
            >
                {props.children}
            </button>
        </div>
    );
}

function NoShowAnswer({ pc }: { pc: Pc }) {
    return (
        <>
            <ul>
                <li>
                    Look for it on the <BrowserLink href={GAMES_LIST_URL}>games list</BrowserLink>.
                    Its page there says which version works
                </li>
                {pc?.pcOs === 'other' && (
                    <li>Was it already running when you set it up? Close it and start it again</li>
                )}
                <li>Compressed discs, such as .chd and .rvz, can’t be read</li>
                <li>
                    Pressed <Whole>Not now</Whole>? Start the game again to be asked
                </li>
                <li>
                    Pressed Never when Mabel asked to read it? Pick it in Permissions and press{' '}
                    <Whole>Remove permissions</Whole>. It asks again next time
                </li>
            </ul>
            <PageButton page="permissions">Open Permissions</PageButton>
        </>
    );
}

function MapsAnswer() {
    return (
        <>
            <ul>
                <li>
                    Mabel draws them from your own copy of the game, so they have to be built once
                </li>
                <li>
                    Press <Whole>Build maps</Whole> when it asks, and keep playing: each map shows
                    as soon as it’s built
                </li>
                <li>
                    Said <Whole>Not now</Whole>? Pick the game in Supported games and build them
                    there
                </li>
                <li>No game files found? The game’s page there says where Mabel looked</li>
            </ul>
            <PageButton page="games">Open Supported games</PageButton>
        </>
    );
}

function ConnectAnswer({ pc }: { pc: Pc }) {
    return (
        <ul>
            <li>Put both on the same Wi-Fi, and turn off any VPN</li>
            {pc?.pcOs === 'windows' && (
                <li>If Windows asks on the PC whether to allow Mabel, choose Allow</li>
            )}
            <li>On an iPhone or iPad, install the certificate when the page asks</li>
            <li>
                Code not working? Press <Whole>Add a device</Whole> again, on the PC or the primary
                device, for a new one
            </li>
            <li>
                It worked before? Your PC’s address may have changed: scan a new code the same way
            </li>
        </ul>
    );
}

/* PAIRING-21, 146: past a warning only on Mabel's own page, at the PC's own address, and why; what a
 * device that went past it can't do; and when a warning is one to stop at */
function UnsafeAnswer({ pc }: { pc: Pc }) {
    const authority = authorityOf(pc);
    return (
        <>
            <ul>
                <li>
                    Expected on Mabel’s own page only: your PC makes its own certificate, which the
                    browser doesn’t know
                </li>
                <li>
                    Go on only if you scanned the code on your own PC, on your own Wi-Fi, and the
                    address is the one under that code. Anywhere else, don’t
                </li>
                <li>
                    Android or a computer: in Chrome, tap <Whole>Advanced</Whole>, then{' '}
                    <Whole>Proceed</Whole>. The device then can’t check it’s really your PC
                </li>
                <li>
                    iPhone and iPad install the certificate instead. On any device it stops the
                    warning, and lets the device check
                </li>
                <li>Installed it, and warned about it again later? Don’t go on</li>
            </ul>
            {authority !== null && (
                <p className="help-certificate">
                    To check a device has the right certificate, compare: {authority.fingerprint},{' '}
                    valid until {authority.validUntil}
                </p>
            )}
        </>
    );
}

/* #1347: Android refuses to open the file it just downloaded, though nothing is wrong with it */
function AndroidAnswer({ pc }: { pc: Pc }) {
    return (
        <ul>
            <li>That’s expected: it is installed from the phone’s own Settings</li>
            <li>
                Open them, search for “CA certificate”, tap <Whole>Install anyway</Whole> and choose
                the file you downloaded from Mabel’s page, on your own Wi-Fi
            </li>
            <li>
                Install it only on your own devices: a device that has it trusts any site this PC
                signs for
            </li>
            {authorityOf(pc) !== null && (
                <li>To check it’s the right one, compare the line under “{UNSAFE_QUESTION}”</li>
            )}
        </ul>
    );
}

function WifiAnswer({ pc }: { pc: Pc }) {
    return (
        <ul>
            <li>
                {pc?.fixed === true
                    ? 'This PC keeps sharing on, so add devices only on your own Wi-Fi'
                    : 'Turn the switch off there, and add devices only on your own Wi-Fi'}
            </li>
            <li>Only devices you pair can see your game, and what they send is encrypted</li>
            {pc !== undefined && !pc.here && !pc.fixed && (
                <li>Turning it off disconnects this device too: only the PC can turn it back on</li>
            )}
        </ul>
    );
}

function SendsAnswer() {
    return (
        <ul>
            <li>
                It reads your game’s memory while you play, and its files to build maps. It never
                changes the game or your saves
            </li>
            <li>
                No account and no tracking. If you set up Chat, it sends your questions, progress
                and notes to the AI you chose
            </li>
            <li>A problem report goes only when you send it, and you read it first</li>
            <li>It goes online for plugins, updates, files plugins need and guide sites you add</li>
        </ul>
    );
}

function Group(props: { id: string; title: string; children: ReactNode }) {
    return (
        <section className="settings-group" aria-labelledby={props.id}>
            <h3 className="settings-group-title" id={props.id}>
                {props.title}
            </h3>
            <div className="unpaired-help share-help">{props.children}</div>
        </section>
    );
}

function Groups({ entry, pc }: { entry: EntryOf; pc: Pc }) {
    return (
        <>
            <Group id="help-games" title="Your games">
                <HelpEntry {...entry(SETUP_QUESTION)}>
                    <div className="no-game-q-body">
                        <SetupAnswer pc={pc} />
                    </div>
                </HelpEntry>
                <HelpEntry {...entry(NO_SHOW_QUESTION)}>
                    <NoShowAnswer pc={pc} />
                </HelpEntry>
                <HelpEntry {...entry(MAPS_QUESTION)}>
                    <MapsAnswer />
                </HelpEntry>
            </Group>
            <Group id="help-sharing" title="Sharing with other devices">
                <HelpEntry {...entry(CONNECT_QUESTION)}>
                    <ConnectAnswer pc={pc} />
                </HelpEntry>
                <HelpEntry {...entry(UNSAFE_QUESTION)}>
                    <UnsafeAnswer pc={pc} />
                </HelpEntry>
                <HelpEntry {...entry(ANDROID_QUESTION)}>
                    <AndroidAnswer pc={pc} />
                </HelpEntry>
                <HelpEntry {...entry(WIFI_QUESTION)}>
                    <WifiAnswer pc={pc} />
                </HelpEntry>
                <HelpEntry {...entry(PRIMARY_QUESTION)}>
                    <p>
                        The one device that can add and remove others, as the PC can. To change it,
                        open a device in the list on the PC and press <Whole>Make primary</Whole>.
                    </p>
                </HelpEntry>
            </Group>
            <Group id="help-more" title="Anything else">
                <HelpEntry {...entry(SENDS_QUESTION)}>
                    <SendsAnswer />
                </HelpEntry>
                <HelpEntry {...entry(STUCK_QUESTION)}>
                    <div className="no-game-q-body">
                        <StuckAnswer />
                    </div>
                </HelpEntry>
            </Group>
        </>
    );
}

export function HelpPage(props: { open: Question | null }) {
    const { network } = useNetwork();
    const [shown, setShown] = useState<Question | null>(props.open);
    const box = useRef<HTMLDivElement>(null);
    /* opened at a question: it is in view, and by key or controller in focus */
    useEffect(() => {
        const asked = box.current?.querySelector<HTMLElement>('[aria-expanded="true"]');
        if (!asked) return;
        if (usedKeys()) asked.focus({ preventScroll: true });
        asked.closest('section')?.scrollIntoView?.({ block: 'nearest' });
    }, []);
    const entry: EntryOf = question => ({
        question,
        level: 4,
        open: shown === question,
        onToggle: () => setShown(shown === question ? null : question),
    });
    return (
        <div className="help-page" ref={box}>
            <Groups entry={entry} pc={network.view} />
        </div>
    );
}

/** Help as the address says: its list, or the question the address names (SETTINGS-901). Back and
 * Forward between the two draw it anew. */
export function HelpFromAddress() {
    const [asked, setAsked] = useState(() => helpQuestionFromHash(window.location.hash));
    useEffect(() => {
        const onHash = () => setAsked(helpQuestionFromHash(window.location.hash));
        window.addEventListener('hashchange', onHash);
        return () => window.removeEventListener('hashchange', onHash);
    }, []);
    /* "Show me how" while Help is in front: its steps anew, though the address may be theirs already */
    const [presses, setPresses] = useState(0);
    useOpensSetup(() => {
        window.location.hash = hashOfHelpQuestion('set-up');
        setAsked('set-up');
        setPresses(presses + 1);
    });
    return (
        <HelpPage
            key={`${asked ?? 'list'}-${presses}`}
            open={asked === null ? null : ADDRESSED[asked]}
        />
    );
}
