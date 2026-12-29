import { useEffect, useRef, useState } from 'react';
import {
    ASKED_KEY,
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

/** The once-per-origin offer to move from an IP address to this machine's .local name. It moves
 * with nothing in the address: no settings, and no code (PAIRING-101). It stops when the page that
 * holds it is gone (a reset, or a code sent while it looks): no move follows. */
export function useHostSwitch(env: HostSwitchEnv = browserEnv) {
    const [state, setState] = useState<HostSwitchState>({ kind: 'hidden' });
    const { location, storage } = env;
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);

    useEffect(() => {
        if (!shouldOfferHostname(env.location.hostname, env.storage)) return;
        let live = true;
        fetchHostNames(env.fetch).then(
            names => {
                if (live) setState({ kind: 'offer', names });
            },
            () => {
                /* Recovered: no names (a PC that can't say, or slowly): no offer, and the page goes on
                 * at this address. */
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
        if (!mounted.current) return;
        if (name === null) {
            setState({ kind: 'unreachable', names: state.names });
            return;
        }
        setState({ kind: 'found', name });
        env.navigate(`${origin(name)}${location.pathname}${location.search}`);
    };

    const dismiss = () => {
        storage.setItem(ASKED_KEY, '1');
        setState({ kind: 'hidden' });
    };

    return { state, check, dismiss };
}
