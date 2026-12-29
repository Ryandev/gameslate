import type http from 'node:http';

/** Answers with `body` as JSON no device keeps: it is true only now. */
export function replyNoStore(res: http.ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
}
