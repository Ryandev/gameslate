/*
 * The pure verdicts of tools/ui-check-map-closeup.mjs that look at when a picture was asked for, what
 * is still held after a drop, and what a lost request led to (docs/specs/map.md, MAP-614 to MAP-617,
 * MAP-620). No page, no browser: tests/ui-check-map-closeup.test.ts runs each on made-up samples,
 * with a row that must fail beside the one that passes.
 */

/** The close pictures' address of a retry carries `again=` (CloseUpEnv.urlOf). */
export const isRetryUrl = url => /[?&]again=\d+/.test(url);

/**
 * MAP-615, MAP-612: every ask, looked at the moment the page made it (`asks`: { id, zoom, zooming },
 * the camera's zoom as a multiple of the whole map and whether a zoom was under way): none while the
 * zoom was under the layer's `from`, none while zooming.
 */
export function judgeAsks(at, asks, from, expect) {
    const early = asks.filter(a => a.zoom < from);
    const moving = asks.filter(a => a.zooming);
    expect(
        early.length === 0,
        `${at}: ${early.length} close pictures were asked for with the zoom under the layer's from of ${from} (${early.map(a => a.id).join(', ')}) (MAP-615)`,
    );
    expect(
        moving.length === 0,
        `${at}: ${moving.length} close pictures were asked for while a zoom was under way (${moving.map(a => a.id).join(', ')}) (MAP-612)`,
    );
}

/**
 * MAP-616: after a zoom out, or a change of floor, no picture the page ever made still holds its
 * `src`, one still decoding included (`held`: the ids those hold; `when` says which look it was).
 */
export function judgeNothingHeld(at, when, held, expect) {
    expect(
        held.length === 0,
        `${at}: after ${when} the page still held ${held.length} close pictures (${held.join(', ')}) (MAP-616)`,
    );
}

/**
 * MAP-617: the first request for one picture was lost (`aborted` of them), and then a retry under its
 * own address followed (`urls` are every address asked for, in order), the room was drawn, and no
 * frame had a room with neither drawing (`neither`).
 */
export function judgeLostRequest(at, { aborted, urls, picture, drawn, neither }, expect) {
    expect(
        aborted > 0,
        `${at}: the request for ${picture} was never lost, so the retry was not tried (MAP-617, MAP-620)`,
    );
    if (aborted === 0) return;
    expect(
        urls.some(url => url.includes(picture) && isRetryUrl(url)),
        `${at}: after the request for ${picture} was lost no retry under its own address followed (MAP-617)`,
    );
    expect(
        drawn,
        `${at}: the room of ${picture} was never drawn after its request was lost (MAP-617)`,
    );
    expect(
        neither.length === 0,
        `${at}: while ${picture} was lost a frame had a room with neither drawing: ${neither.join(', ')} (MAP-617)`,
    );
}
