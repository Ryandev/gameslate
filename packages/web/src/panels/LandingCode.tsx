/* The address another device opens first, as Add a device and the Connect card show it (PAIRING-141,
 * FIRSTRUN-103): the landing page over plain http, which holds no code (PAIRING-12). */
import type { NetworkAccessResponse } from '@mabelguide/sdk';
import { Whole } from './HelpEntry.js';
import { QrCode } from './QrCode.js';

export type LandingAddresses = Pick<
    Extract<NetworkAccessResponse, { lan: true }>,
    'link' | 'addressLink'
>;

const plain = (link: string) => link.replace(/\/$/, '');

/** By the PC's own address where it has one (an Android phone may not find a `.local` name), with
 * the name to try where that doesn't open. */
export function addressesOf(network: LandingAddresses): { link: string; otherwise: string | null } {
    return network.addressLink === null
        ? { link: network.link, otherwise: null }
        : { link: network.addressLink, otherwise: network.link };
}

export const LandingQr = (props: { network: LandingAddresses }) => (
    <QrCode url={addressesOf(props.network).link} />
);

/** The same address in words, for a device with no camera, and what to try where it doesn't open. */
export function LandingWords(props: { network: LandingAddresses }) {
    const { link, otherwise } = addressesOf(props.network);
    return (
        <>
            <p className="add-address">{plain(link)}</p>
            {otherwise !== null && (
                <p className="add-small">
                    Doesn’t open? Try <Whole>{plain(otherwise)}</Whole>
                </p>
            )}
        </>
    );
}
