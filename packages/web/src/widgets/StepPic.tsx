import { isSmallArt, type StepArt } from './step-art.js';

/*
 * MISSIONS-42, 45, 46, 48: a step's picture. The place's own map around the pin behind, who or
 * what the step is about in front, or a gold ring on the spot when nobody is. With no art it is
 * a bare space of the same size, never a frame. How it is cropped is the stylesheet's
 * (widgets/step-pictures.css); the picture is moved so the pin's spot is at its centre.
 */

export type StepPicVariant = 'hero' | 'card' | 'round' | 'mini' | 'time';

export function StepPic({ art, variant }: { art: StepArt | null; variant: StepPicVariant }) {
    const { place, subjects } = art ?? { place: null, subjects: [] };
    return (
        <span
            className={`step-pic is-${variant} ${art ? '' : 'is-bare'} ${place && !place.at ? 'is-whole' : ''}`}
            aria-hidden="true"
        >
            {place && (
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

/** MISSIONS-51: the small picture beside a time on Clear times; nothing without one. */
export function TimePic({ pictures }: { pictures: readonly string[] }) {
    return pictures.length > 0 ? (
        <StepPic art={{ place: null, subjects: pictures }} variant="time" />
    ) : null;
}
