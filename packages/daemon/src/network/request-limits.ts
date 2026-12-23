/*
 * What a slow client may cost the daemon (NETWORK-18). Node's defaults are 60 s for the headers and
 * 300 s for the whole request, checked every 30 s: a device on the Wi-Fi could open sockets, send
 * a byte now and then, and hold them. Ours are written down, shorter, and checked more often.
 * Every http and https server the daemon makes is created with `HTTP_SERVER_LIMITS`
 * (tests/network-limits.test.ts fails on one that isn't).
 *
 * A request here is a small JSON body at most (`MAX_BODY_CHARS` in each route), so a minute for all
 * of it is generous even on a phone at the edge of the Wi-Fi. A response isn't covered: a large
 * local asset may take as long as it needs.
 */

export interface HttpServerLimits {
    /** From the connection opening to the end of the request's headers. */
    headersTimeout: number;
    /** From the connection opening to the end of the request (headers and body). */
    requestTimeout: number;
    /** How often Node looks for requests past those two. */
    connectionsCheckingInterval: number;
}

export const HTTP_SERVER_LIMITS: HttpServerLimits = {
    headersTimeout: 15_000,
    requestTimeout: 60_000,
    connectionsCheckingInterval: 5_000,
};
