/* Settings → Share → Add a device (docs/specs/pairing.md, PAIRING-141, 142): a page of its own, in
 * two steps. The QR code is the landing page's address alone; the eight digits are typed once the
 * new device is on the secure one (PAIRING-12, 101). */
import { useEffect, useRef, type ReactNode } from 'react';
import type { PairingCode } from '@mabelguide/sdk';
import { usedKeys } from '../gamepad/keyedInput.js';
import type { ManagingView } from '../hooks/usePairing.js';
import { LandingQr, LandingWords, type LandingAddresses } from './LandingCode.js';
import { SettingsButton } from './SettingsButton.js';

/** Said in place of the digits once wrong tries have used them up (PAIRING-77). */
export const CODE_USED_UP = 'That code stopped working after five wrong tries.';

/** What the button that makes a code says while the PC makes it. */
export const MAKING_CODE = 'Making a code…';

function Step(props: { number: number; title: string; children: ReactNode }) {
    return (
        <li className="add-step">
            <span className="add-number" aria-hidden="true">
                {props.number}
            </span>
            <h3>{props.title}</h3>
            {props.children}
        </li>
    );
}

/* a box a digit, as the new device's own page has them; said as one code to a screen reader */
function Digits(props: { shortCode: string }) {
    return (
        <div className="code-boxes" role="img" aria-label={`Code ${props.shortCode}`}>
            {props.shortCode.split(' ').map((four, g) => (
                <span key={g} className="code-group">
                    {[...four].map((digit, i) => (
                        <span key={i} className="code-box">
                            {digit}
                        </span>
                    ))}
                </span>
            ))}
        </div>
    );
}

export function AddDevice(props: {
    code: PairingCode;
    pending: ManagingView['pending'];
    network: LandingAddresses;
    /** a new code is on its way */
    renewing: boolean;
    onRenew: () => void;
    onDone: () => void;
}) {
    const { code } = props;
    const waiting = props.pending.find(p => p.id === code.id);
    const usedUp = waiting?.typedUsedUp === true;
    /* as the PC last counted them */
    const minutes = Math.ceil((waiting ?? code).expiresInS / 60);
    const page = useRef<HTMLDivElement>(null);
    /* a new code: by key or controller the ring is on Done, or on what makes a new code, and the
     * page is seen from its first step (STEAMENTRY-15) */
    useEffect(() => {
        if (usedKeys())
            page.current?.querySelector<HTMLElement>('.settings-btn')?.focus({
                preventScroll: true,
            });
    }, [code.id, usedUp]);
    return (
        <div className="add-view" ref={page}>
            <ol className="add-steps">
                <Step number={1} title="Scan this with your phone’s camera">
                    <LandingQr network={props.network} />
                    <LandingWords network={props.network} />
                </Step>
                <Step number={2} title="Type this code when it asks">
                    {usedUp ? (
                        <>
                            <p role="status">{CODE_USED_UP}</p>
                            <SettingsButton
                                kind="next"
                                onClick={props.onRenew}
                                busy={props.renewing}
                            >
                                {props.renewing ? MAKING_CODE : 'Make a new code'}
                            </SettingsButton>
                        </>
                    ) : (
                        <>
                            <p className="add-small">Follow the steps on your phone first</p>
                            <Digits shortCode={code.shortCode} />
                            <p className="add-small">
                                Works once, for {minutes} {minutes === 1 ? 'minute' : 'minutes'}
                            </p>
                        </>
                    )}
                </Step>
            </ol>
            <SettingsButton kind="plain" onClick={props.onDone}>
                Done
            </SettingsButton>
        </div>
    );
}
