import { useRef } from 'react';
import { namePins, type GameManifest, type GameState, type PinRule } from '@gameslate/sdk';

/** What names the manifest's pins now: the pins a rule renames and what they are called (MAP-435). */
function signature(manifest: GameManifest): string {
    const parts: string[] = [];
    for (const [id, loc] of Object.entries(manifest.locations))
        for (const layer of loc.map?.layers ?? [])
            for (const lm of layer.landmarks)
                if (lm.ownLabel !== undefined)
                    parts.push(`${id}/${lm.id}=${lm.label}${lm.context === undefined ? '-' : '+'}`);
    return parts.join('\n');
}

/**
 * The registry's manifest with the pins a pack's rules rename shown by their rule's name, worked
 * out as it is read (MAP-434, MAP-435): the one manifest every screen reads, so none keeps the
 * plain name. The same manifest comes back while no pin's name changes, so the state's ticks (many
 * a second) do not make every screen redraw.
 */
export function useNamedManifest(
    manifest: GameManifest | null,
    rules: readonly PinRule[],
    state: GameState | null,
): GameManifest | null {
    const last = useRef<{
        from: GameManifest;
        rules: readonly PinRule[];
        sig: string;
        out: GameManifest;
    } | null>(null);
    if (!manifest) return null;
    const out = namePins(manifest, rules, state);
    if (out === manifest) {
        last.current = null;
        return manifest;
    }
    const sig = signature(out);
    const prev = last.current;
    if (prev && prev.from === manifest && prev.rules === rules && prev.sig === sig) return prev.out;
    last.current = { from: manifest, rules, sig, out };
    return out;
}
