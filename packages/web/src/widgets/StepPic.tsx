import { RenderedCells } from '../map/MapRenderedCells.js';
import { isSmallArt, type PlaceCut, type PlacePicture, type StepArt } from './step-art.js';
import { useCutArt } from './useCutArt.js';

/*
 * MISSIONS-42, 45, 46, 48: a step's picture. The place's own map around the pin behind, who or
 * what the step is about in front, or a gold ring on the spot when nobody is. With no art it is
 * a bare space of the same size, never a frame. How it is cropped is the stylesheet's
 * (widgets/step-pictures.css); the picture is moved so the pin's spot is at its centre.
 */

export type StepPicVariant = 'hero' | 'card' | 'round' | 'mini' | 'time';

/* the pictures that sit in a row of others: they hold their place when nothing is drawn (SPOILERS-85) */
const KEEPS_PLACE: ReadonlySet<StepPicVariant> = new Set(['round', 'card']);

const drawsNothing = (given: StepArt | null, cut: StepArt | null, variant: StepPicVariant) =>
    given !== null && cut === null && !KEEPS_PLACE.has(variant);

const TOP_DOWN = { yawDeg: 0, pitchDeg: 90 };

/* SPOILERS-85: the picture cut to the cells the Map draws; the shapes and fog are the Map's alone */
function CutPlace({ place, cut }: { place: PlacePicture; cut: PlaceCut }) {
    const [vbW, vbH] = cut.viewBox;
    return (
        <span
            className="step-pic-place step-pic-cut"
            style={
                place.at
                    ? {
                          aspectRatio: `${vbW} / ${vbH}`,
                          transform: `translate(${-place.at.fu * 100}%, ${-place.at.fv * 100}%)`,
                      }
                    : undefined
            }
        >
            {/* the whole picture fills its card and covers it, as the picture it replaces did */}
            <RenderedCells
                url={place.url}
                plan={cut.plan}
                view={{ layer: cut.layer, vbW, vbH, angles: TOP_DOWN }}
                cellView={cut.cellView}
                pictureOnly
                fit={place.at ? 'none' : 'xMidYMid slice'}
            />
        </span>
    );
}

export function StepPic({ art: given, variant }: { art: StepArt | null; variant: StepPicVariant }) {
    /* a picture that reaches here uncut is a step's card in its chapter, drawn once its picture is
     * allowed: its directions count as open */
    const art = useCutArt(given, true);
    /* SPOILERS-85: a picture the cut left nothing of (or that waits for its drawing) is no picture,
     * but a card and a trail stop keep their place as a plain space of the same size, so nothing
     * moves when the drawing arrives or fails; the Next card and the mini picture draw nothing */
    if (drawsNothing(given, art, variant)) return null;
    const { place, subjects } = art ?? { place: null, subjects: [] };
    return (
        <span
            className={`step-pic is-${variant} ${art ? '' : 'is-bare'} ${place && !place.at ? 'is-whole' : ''}`}
            aria-hidden="true"
        >
            {place?.cut && <CutPlace place={place} cut={place.cut} />}
            {place && !place.cut && (
                <img
                    className="step-pic-place"
                    style={
                        place.at
                            ? {
                                  transform: `translate(${-place.at.fu * 100}%, ${-place.at.fv * 100}%)`,
                              }
                            : undefined
                    }
                    src={place.url}
                    alt=""
                    loading="lazy"
                    decoding="async"
                />
            )}
            {subjects.length > 0 ? (
                <span className={`step-pic-subjects has-${subjects.length}`}>
                    {subjects.map(src => (
                        <img
                            key={src}
                            src={src}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            onLoad={e =>
                                e.currentTarget.classList.toggle(
                                    'is-small-art',
                                    isSmallArt(e.currentTarget.naturalHeight),
                                )
                            }
                        />
                    ))}
                </span>
            ) : (
                place?.at && <span className="step-pic-ring" />
            )}
        </span>
    );
}
