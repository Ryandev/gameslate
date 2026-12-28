import { useEffect, useRef, useState } from 'react';
import {
    ASKED_KEY,
    carryHash,
    openReplacing,
    fetchHostNames,
    findReachableName,
    shouldOfferHostname,
} from '../banners/hostSwitch.js';

export type HostSwitchState =
    | { kind: 'hidden' }
    | { kind: 'offer'; names: string[] }
    | { kind: 'checking'; names: string[] }
    | { kind: 'found'; name: string }
    | { kind: 'unreachable'; names: string[] };

/** What the hook touches outside React, so a test can stand in for the browser. */
export interface HostSwitchEnv {
    location: Pick<Location, 'protocol' | 'hostname' | 'port' | 'pathname' | 'search'>;
    storage: Pick<Storage, 'getItem' | 'setItem'>;
    fetch: typeof fetch;
    navigate: (url: string) => void;
}

/* One object for the app's life, read lazily, so it is a stable effect dependency. */
const browserEnv: HostSwitchEnv = {
    get location() {
        return window.location;
    },
    get storage() {
        return localStorage;
    },
    fetch: (input, init) => fetch(input, init),
    navigate: url => openReplacing(url),
};

/** What differs where the offer is made (the unpaired page, PAIRING-100). */
export interface HostSwitchOptions {
    /** the fragment the new address is opened with, given the name it moves to; the paired app's
     * is the device's saved settings, the unpaired page's is a link's pairing code alone */
    hash?: (name: string) => string;
    /** called once when the offer ends with the device staying here: dismissed, the name not
     * reachable, or the names not got; what was held back for the move is let go then */
    onStay?: () => void;
}

/** The once-per-origin offer to move from an IP address to this machine's .local name. */
export function useHostSwitch(env: HostSwitchEnv = browserEnv, options: HostSwitchOptions = {}) {
    const [state, setState] = useState<HostSwitchState>({ kind: 'hidden' });
    const { location, storage } = env;
    const settings = useRef(options);
    settings.current = options;
    const stayed = useRef(false);
    const stay = () => {
        if (stayed.current) return;
        stayed.current = true;
        settings.current.onStay?.();
    };

    useEffect(() => {
        if (!shouldOfferHostname(env.location.hostname, env.storage)) return;
        let live = true;
        fetchHostNames(env.fetch).then(
            names => {
                if (live) setState({ kind: 'offer', names });
            },
            () => {
                /* Recovered: no names (a PC that can't say), so there is no offer and the page goes on
                 * at this address; what was held for the move is let go. */
                if (live) stay();
            },
        );
        return () => {
            live = false;
        };
    }, [env]);

    const origin = (name: string) =>
        `${location.protocol}//${name}${location.port ? `:${location.port}` : ''}`;

    const check = async () => {
        if (state.kind !== 'offer') return;
        storage.setItem(ASKED_KEY, '1');
        setState({ kind: 'checking', names: state.names });
        const name = await findReachableName(state.names, origin, env.fetch);
        if (name === null) {
            setState({ kind: 'unreachable', names: state.names });
            stay();
            return;
        }
        setState({ kind: 'found', name });
        const hash = options.hash ? options.hash(name) : carryHash(storage);
        env.navigate(`${origin(name)}${location.pathname}${location.search}${hash}`);
    };

    const dismiss = () => {
        storage.setItem(ASKED_KEY, '1');
        setState({ kind: 'hidden' });
        stay();
    };

    return { state, check, dismiss };
}
