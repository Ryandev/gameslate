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

const TOP_DOWN = { yawDeg: 0, pitchDeg: 90 };

/* SPOILERS-85: the picture cut to the cells the Map draws; the shapes and fog are the Map's alone */
function CutPlace({ place, cut }: { place: PlacePicture; cut: PlaceCut }) {
    const [vbW, vbH] = cut.viewBox;
    return (
        <span
            className="step-pic-place step-pic-cut"
            style={{
                aspectRatio: `${vbW} / ${vbH}`,
                ...(place.at
                    ? { transform: `translate(${-place.at.fu * 100}%, ${-place.at.fv * 100}%)` }
                    : {}),
            }}
        >
            <RenderedCells
                url={place.url}
                plan={cut.plan}
                view={{ layer: cut.layer, vbW, vbH, angles: TOP_DOWN }}
                cellView={cut.cellView}
                pictureOnly
            />
        </span>
    );
}

export function StepPic({ art: given, variant }: { art: StepArt | null; variant: StepPicVariant }) {
    /* a picture that reaches here uncut is a step's card in its chapter, drawn once its picture is
     * allowed: its directions count as open */
    const art = useCutArt(given, true);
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
