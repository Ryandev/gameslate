/* Settings → Help (docs/specs/settings.md, SETTINGS-846): the questions, by topic, one answered at a
 * time. Share's i opens it with the public Wi-Fi question open. */
import { useEffect, useRef, useState } from 'react';
import type { NetworkAccessResponse } from '@gameslate/sdk';
import { usedKeys } from '../gamepad/keyedInput.js';
import { HelpEntry, Whole } from './HelpEntry.js';
import { authorityOf, useNetwork } from './NetworkSwitch.js';

/** The question Share's i asks, and its name to a screen reader. */
export const WIFI_QUESTION = 'Is it safe on public Wi-Fi?';
export const CONNECT_QUESTION = 'It won’t connect';
export const PRIMARY_QUESTION = 'What is the primary device?';
type Question = typeof WIFI_QUESTION | typeof CONNECT_QUESTION | typeof PRIMARY_QUESTION;

/* The answers that need the PC's word (who keeps the switch, the certificate) leave their line out
 * until it is in: the rest is true without it */
function WifiAnswer({ network }: { network: NetworkAccessResponse | undefined }) {
    const authority = authorityOf(network);
    return (
        <ul>
            <li>
                {network?.fixed === true
                    ? 'This PC keeps sharing on, so add devices only on your own Wi-Fi'
                    : 'Turn the switch off there, and add devices only on your own Wi-Fi'}
            </li>
            <li>Only devices you pair can see your game, and what they send is encrypted</li>
            <li>
                Install the certificate only on your own devices: a device that has it trusts any
                site this PC signs for
            </li>
            <li>A device that went past the browser’s warning can’t check it is really your PC</li>
            <li>If a browser warns about the certificate again later, don’t continue</li>
            {network !== undefined && !network.here && !network.fixed && (
                <li>Turning it off disconnects this device too: only the PC can turn it back on</li>
            )}
            {authority !== null && (
                <li>
                    To check a device has the right certificate, compare: {authority.fingerprint},{' '}
                    valid until {authority.validUntil}
                </li>
            )}
        </ul>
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
    const entry = (question: Question) => ({
        question,
        level: 4 as const,
        open: shown === question,
        onToggle: () => setShown(shown === question ? null : question),
    });
    return (
        <section className="settings-group" aria-labelledby="help-sharing">
            <h3 className="settings-group-title" id="help-sharing">
                Sharing with other devices
            </h3>
            <div className="unpaired-help share-help" ref={box}>
                <HelpEntry {...entry(WIFI_QUESTION)}>
                    <WifiAnswer network={network.view} />
                </HelpEntry>
                <HelpEntry {...entry(CONNECT_QUESTION)}>
                    <ul>
                        <li>Put both on the same Wi-Fi, and turn off any VPN</li>
                        {network.view?.pcOs === 'windows' && (
                            <li>
                                If Windows asks on the PC whether to allow GameSlate, choose Allow
                            </li>
                        )}
                        <li>On an iPhone or iPad, install the certificate when the page asks</li>
                        <li>
                            Code not working? Press <Whole>Add a device</Whole> again, on the PC or
                            the primary device, for a new one
                        </li>
                    </ul>
                </HelpEntry>
                <HelpEntry {...entry(PRIMARY_QUESTION)}>
                    <p>
                        The one device that can add and remove others, as the PC can. To change it,
                        open a device in the list on the PC and press <Whole>Make primary</Whole>.
                    </p>
                </HelpEntry>
            </div>
        </section>
    );
}
