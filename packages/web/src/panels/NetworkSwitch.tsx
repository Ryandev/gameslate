/* Settings → Share with another device's "Let other devices on this network connect"
 * (docs/specs/network-access.md, NETWORK-09..14). Off, the PC answers only itself, so Share
 * offers this switch instead of a QR code no phone could open. */
import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useRef,
    useState,
    type ReactNode,
} from 'react';
import {
    NetworkAccessResponseSchema,
    type AuthorityCheck,
    type NetworkAccessResponse,
} from '@gameslate/sdk';
import { OptionToggle } from './PanelChrome.js';

/** What the PC said about the switch (`undefined` while asked), and why the last ask or change
 * failed, in the PC's own words when it said them. */
export interface NetworkRead {
    view: NetworkAccessResponse | undefined;
    error: string | null;
    /** the PC's code for the refusal, when it gave one (`no-main-device`) */
    code?: string | null;
}

/** The PC's code for a press refused for want of a primary device (network-access.ts). */
export const NO_MAIN_CODE = 'no-main-device';

/** An error that carries the PC's code for it. */
class Refused extends Error {
    constructor(
        message: string,
        readonly code: string | null,
    ) {
        super(message);
    }
}

export const NETWORK_SWITCH_LABEL = 'Let other devices on this network connect';
const UNREAD = "The PC didn't say whether other devices may connect.";

/** The link another device opens, or null while none can (NETWORK-10, PAIRING-05): the PC's own,
 * the landing page on its one https name, on the PC and on every other device alike: a device
 * that hasn't installed GameSlate's certificate can't open this page's https address. */
export function shareLink(view: NetworkAccessResponse | undefined): string | null {
    if (view === undefined || !view.lan) return null;
    return view.link;
}

/** The landing page by the PC's address, for a device that can't open the `.local` link
 * (PAIRING-36), or null while none can or the PC has no home network address. */
export function shareAddressLink(view: NetworkAccessResponse | undefined): string | null {
    if (view === undefined || !view.lan) return null;
    return view.addressLink;
}

/** GameSlate's certificate to compare (PAIRING-20): the PC gives it only to its own page,
 * and only while other devices may connect. */
export function authorityOf(view: NetworkAccessResponse | undefined): AuthorityCheck | null {
    if (view === undefined || !view.lan) return null;
    return view.authority;
}

/** What the PC says is wrong, in its words: why the last ask or change failed, or an address it
 * couldn't listen on; and apart from them, a failed minute check of its secure address
 * (PAIRING-39), so neither hides the other. */
export function problemsOf(network: NetworkRead): string[] {
    const view = network.view;
    const said = network.error ?? view?.problem ?? null;
    const check = view?.lan ? view.checkProblem : null;
    return [said, check].filter(line => line !== null);
}

/** The page's one read of the switch (FIRSTRUN-06): the Connect card and Settings say the same
 * thing, from the same answer. `refresh` asks the PC again. */
export interface NetworkShared {
    network: NetworkRead;
    set: (lan: boolean) => void;
    refresh: () => void;
}

const UNSHARED = createContext<NetworkShared | null>(null);

/** Asks the PC when it opens, again when the window gets focus, and again when the PC says in its
 * heartbeat that the switch is not what this page last read (`told`: the tray, another device or
 * Settings changed it). `active` false reads nothing (a provider above reads for this one). */
function useNetworkRead(active: boolean, told: boolean | null): NetworkShared {
    const [view, setView] = useState<NetworkAccessResponse | undefined>(undefined);
    const [error, setError] = useState<string | null>(null);
    const [code, setCode] = useState<string | null>(null);
    const take = useCallback(async (r: Response) => {
        const json: unknown = await r.json().catch(() => null);
        if (!r.ok) {
            const said = json && typeof json === 'object' && 'error' in json ? json.error : null;
            const code = json && typeof json === 'object' && 'code' in json ? json.code : null;
            throw new Refused(
                typeof said === 'string' ? said : `HTTP ${r.status}`,
                typeof code === 'string' ? code : null,
            );
        }
        setView(NetworkAccessResponseSchema.parse(json));
        setError(null);
        setCode(null);
    }, []);
    const fail = useCallback((e: unknown) => {
        console.warn('[network]', e);
        setError(e instanceof Error ? e.message : UNREAD);
        setCode(e instanceof Refused ? e.code : null);
    }, []);
    const stopped = useRef(false);
    const refresh = useCallback(() => {
        fetch('/api/network', { cache: 'no-store' })
            .then(r => (stopped.current ? undefined : take(r)))
            .catch((e: unknown) => {
                if (!stopped.current) fail(new Error(UNREAD, { cause: e }));
            });
    }, [take, fail]);
    useEffect(() => {
        if (!active) return undefined;
        stopped.current = false;
        refresh();
        window.addEventListener('focus', refresh);
        return () => {
            stopped.current = true;
            window.removeEventListener('focus', refresh);
        };
    }, [active, refresh]);
    /* the PC says it changed: read it again (once for each change it tells) */
    const seen = useRef<boolean | null>(null);
    const lan = view?.lan;
    useEffect(() => {
        /* nothing to compare with until the first read is in */
        if (!active || told === null || lan === undefined || told === seen.current) return;
        seen.current = told;
        if (lan !== told) refresh();
    }, [active, told, lan, refresh]);
    /* a page not yet paired was refused its first read; the PC's heartbeat is the first sign it is
     * paired now (PAIRING-82), so ask again then */
    const refused = view === undefined && error !== null;
    const heard = told !== null;
    useEffect(() => {
        if (active && refused && heard) refresh();
    }, [active, refused, heard, refresh]);
    const set = useCallback(
        (next: boolean) => {
            void fetch('/api/network', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ lan: next }),
            })
                .then(take)
                .catch(fail);
        },
        [take, fail],
    );
    return { network: { view, error, code }, set, refresh };
}

/** Gives the page's one read of the switch to everything below it. */
export function NetworkProvider(props: { told: boolean | null; children: ReactNode }) {
    const shared = useNetworkRead(true, props.told);
    return <UNSHARED.Provider value={shared}>{props.children}</UNSHARED.Provider>;
}

/** The switch, from the page's one read when there is one, else read on its own (Settings in a
 * test); `set` sends a change and takes the answer (a refusal's reason is the PC's own words). */
export function useNetwork(): NetworkShared {
    const shared = useContext(UNSHARED);
    const own = useNetworkRead(shared === null, null);
    return shared ?? own;
}

/** What turning it on means, said before and after (NETWORK-13): Windows' own question, and
 * public Wi-Fi. */
export function NetworkNote(props: { pcOs: NetworkAccessResponse['pcOs'] }) {
    return (
        <div className="settings-plate network-note">
            {props.pcOs === 'windows' && (
                <p>
                    Windows may ask whether to allow GameSlate on public and private networks.
                    Choose Allow.
                </p>
            )}
            <p>
                On public Wi-Fi (a café, a hotel, a train), anyone on that network could open
                GameSlate: turn this off there.
            </p>
        </div>
    );
}

/** The switch and what goes with it; nothing while the PC hasn't answered. */
export function NetworkSwitch(props: { network: NetworkRead; set: (lan: boolean) => void }) {
    const network = props.network.view;
    const said = problemsOf(props.network);
    const error = said.length > 0 && (
        <>
            {said.map(line => (
                <p key={line} className="settings-plate update-warning" role="alert">
                    {line}
                </p>
            ))}
        </>
    );
    if (network === undefined) return error;
    /* this page is on the PC itself, as the PC judged the request (`isThisComputer`, NETWORK-03) */
    const local = network.here;
    if (network.fixed)
        return (
            <>
                <p className="settings-plate network-fixed">
                    {/* not "no screen of its own": the PC's own browser is the primary (pairing.md,
                        decided 2026-12-18) */}
                    Other devices on this network can connect: this PC keeps it that way, so a phone
                    can't switch it off and lock itself out.
                </p>
                {error}
            </>
        );
    if (!network.lan && !local)
        return (
            <>
                <p className="settings-plate">
                    Other devices can be let in only from GameSlate on the PC itself.
                </p>
                {error}
            </>
        );
    return (
        <>
            {!network.lan && (
                <p className="qr-help">
                    GameSlate answers only this computer. To open it on a phone or tablet, turn this
                    on:
                </p>
            )}
            <OptionToggle
                label={NETWORK_SWITCH_LABEL}
                checked={network.lan}
                onToggle={() => props.set(!network.lan)}
            />
            <NetworkNote pcOs={network.pcOs} />
            {network.lan && !local && (
                <p className="qr-help">
                    Turning it off disconnects this device too: only the PC can turn it back on.
                </p>
            )}
            {error}
        </>
    );
}
