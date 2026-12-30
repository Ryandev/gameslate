import { guard } from '@mabelguide/sdk';
import type { ConsentAnswer } from './consent-messages.js';

/** Sends the player's answer to the prompt (SETTINGS-107); throws the daemon's reason when it
 * isn't taken (a read-only screen, an answer already given elsewhere). */
export async function postConsentAnswer(promptId: string, answer: ConsentAnswer): Promise<void> {
    const resp = await fetch('/api/plugins/consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ promptId, answer }),
    });
    const body: unknown = resp.ok ? null : await resp.json().catch(() => null);
    const said =
        typeof body === 'object' && body !== null && 'error' in body ? String(body.error) : '';
    guard(resp.ok, () => said || `HTTP ${resp.status}`);
}
