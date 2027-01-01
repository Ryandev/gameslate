import {
    mapPercent as pct,
    findProjectWorldToMap3D,
    type MapView3D,
} from './map/map-projection.js';
import { partnerHue, partnerLabel, type PartnerOnMap } from './partners.js';

/*
 * A co-op partner's mark (COOP-05): the player's own arrow, in the partner's colour, edged in
 * white so it reads on the floor as on the dark; a dot where the game doesn't say which way they
 * face. Also drawn by Settings → How to read Mabel, so the key is the Map's own mark.
 */
export function PartnerMark(props: { player: number; screenHeadingDeg: number | null }) {
    return (
        <svg
            className={`partner-mark partner-hue-${partnerHue(props.player)}`}
            viewBox="0 0 28 28"
            width="24"
            height="24"
            aria-hidden="true"
        >
            {props.screenHeadingDeg === null ? (
                <circle cx="14" cy="14" r="7" className="partner-fill" strokeWidth="2.5" />
            ) : (
                <polygon
                    data-testid="partner-facing"
                    points="14,2 23,23 14,18 5,23"
                    className="partner-fill"
                    strokeWidth="2"
                    transform={`rotate(${props.screenHeadingDeg.toFixed(1)} 14 14)`}
                />
            )}
        </svg>
    );
}

/*
 * A partner on the Map: their mark, and their name on the Map ("Player 2") beside it, which is
 * the legend. Unlike the player's arrow, it isn't moved by the animation loop: it follows each
 * state frame. Nothing to open, so it takes no taps.
 */
function PartnerPin({ partner, view }: { partner: PartnerOnMap; view: MapView3D }) {
    const p = findProjectWorldToMap3D(view, {
        x: partner.x,
        y: partner.y,
        z: partner.z,
        headingDeg: partner.headingDeg ?? 0,
        roomId: null /* a partner carries no room (COOP-02): unplaced on a floor with roomShift */,
    });
    if (!p) return null;
    return (
        <div
            className={`partner-pin partner-hue-${partnerHue(partner.player)}`}
            data-player={partner.player}
            data-facing={partner.headingDeg === undefined ? 'unknown' : 'known'}
            style={{ left: pct(p.u, view.vbW), top: pct(p.v, view.vbH) }}
        >
            <PartnerMark
                player={partner.player}
                screenHeadingDeg={partner.headingDeg === undefined ? null : p.screenHeadingDeg}
            />
            <span className="partner-tag">{partnerLabel(partner.player)}</span>
        </div>
    );
}

/** Every partner drawn on the floor shown. */
export function PartnerPins(props: { partners: readonly PartnerOnMap[]; view: MapView3D }) {
    return (
        <>
            {props.partners.map(partner => (
                <PartnerPin key={partner.player} partner={partner} view={props.view} />
            ))}
        </>
    );
}
