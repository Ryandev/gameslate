import type { ReactNode } from 'react';

/** The page that stands in for the app before a device is let in: its content in the middle of the
 * screen, scrolled from its top when it is taller (PAIRING-135). */
export function DoorPage(props: { children: ReactNode }) {
    return (
        <main className="fm-main no-game-steps door-page">
            <div className="door-card">{props.children}</div>
        </main>
    );
}
