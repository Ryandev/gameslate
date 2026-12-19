import { useEffect, useRef } from 'react';
import { planAddress, readQr, type Pixels, type QrReading } from './qr.js';

/*
 * "Scan a QR code" beside Look up (issue #33). One photo through the file input's `capture` (a
 * laptop gets a file picker): no camera permission to ask for and no live stream. A live
 * `getUserMedia` scanner, possible now the network side is https, is a follow-up. The code is
 * read out of the photo in the page. What it finds is the QR maker's text: it fills the field and
 * nothing more, the same as typing it.
 */

export const NOT_AN_ADDRESS = "That QR code isn't a plugin address.";
export const NO_QR = 'No QR code found in that photo. Try again, closer and in good light.';
export const UNREADABLE = "Couldn't read that photo. Try taking it again.";

/** The address in the photo's QR; throws the sentence the player is shown when there isn't one. */
export async function addressInPhoto(
    file: Blob,
    pixels?: (file: Blob) => Promise<Pixels>,
): Promise<string> {
    const reading: QrReading = await readQr(file, pixels);
    if (reading.kind === 'unreadable') throw new Error(UNREADABLE);
    if (reading.kind === 'none') throw new Error(NO_QR);
    const address = planAddress(reading.text);
    if (address === null) throw new Error(NOT_AN_ADDRESS);
    return address;
}

export function QrButton(props: { disabled: boolean; onPhoto: (photo: Blob) => void }) {
    const input = useRef<HTMLInputElement>(null);
    return (
        <>
            <button
                type="button"
                className="spot-action-btn plugin-qr-btn"
                aria-label="Scan a QR code"
                title="Scan a QR code"
                disabled={props.disabled}
                onClick={() => input.current?.click()}
            >
                <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                    <path
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinejoin="round"
                        d="M3 7h3l2-3h8l2 3h3v13H3z M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"
                    />
                </svg>
            </button>
            <input
                ref={input}
                type="file"
                accept="image/*"
                capture="environment"
                hidden
                aria-label="Photo of a QR code"
                onChange={e => {
                    const photo = e.currentTarget.files?.[0];
                    /* so the same photo can be chosen again after an error */
                    e.currentTarget.value = '';
                    if (photo) props.onPhoto(photo);
                }}
            />
        </>
    );
}

/**
 * Reads a photo inside the caller's busy lock and hands over its address; once the lock is off
 * and Look up is enabled again, focuses it. The player still presses it.
 */
export function useScan(
    busy: boolean,
    run: (op: () => Promise<void>) => Promise<void>,
    fill: (address: string) => void,
    pixels?: (file: Blob) => Promise<Pixels>,
) {
    const lookUpButton = useRef<HTMLButtonElement>(null);
    const focusAfterScan = useRef(false);
    useEffect(() => {
        if (focusAfterScan.current && !busy) {
            focusAfterScan.current = false;
            lookUpButton.current?.focus();
        }
    }, [busy]);
    /* the picker can finish while a Look up runs: that photo is dropped (the button is disabled
     * while busy, so this is only a picker opened before it) */
    const scan = (photo: Blob) => {
        if (busy) return Promise.resolve();
        focusAfterScan.current = false;
        return run(async () => {
            fill(await addressInPhoto(photo, pixels));
            focusAfterScan.current = true;
        });
    };
    return { lookUpButton, scan };
}
