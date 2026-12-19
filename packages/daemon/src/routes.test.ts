import { describe, expect, it } from 'vitest';
import { findRoute, type Route } from './routes.js';

const route = (name: string, r: Omit<Route, 'handle' | 'who'>): Route & { name: string } => ({
    ...r,
    name,
    who: 'anyone',
    handle: () => {},
});

const table = [
    route('ping', { method: 'OPTIONS', path: '/api/ping' }),
    route('ping-get', { method: 'GET', path: '/api/ping' }),
    route('packs', { method: 'GET', path: '/api/packs/', prefix: true }),
    route('health', { path: '/healthz' }),
    route('assets', { path: '/local-assets/', prefix: true }),
    route('assets-shadowed', { path: '/local-assets/g/', prefix: true }),
];

const found = (method: string | undefined, pathname: string) => {
    const hit = findRoute(table, method, pathname);
    return hit ? { name: table.find(r => r === hit.route)?.name, rest: hit.rest } : undefined;
};

describe('findRoute', () => {
    it.each([
        ['OPTIONS', '/api/ping', { name: 'ping', rest: '' }],
        ['GET', '/api/ping', { name: 'ping-get', rest: '' }],
        ['POST', '/api/ping', undefined],
        ['GET', '/api/ping/', undefined],
        ['GET', '/api/packs/g', { name: 'packs', rest: 'g' }],
        ['GET', '/api/packs/', { name: 'packs', rest: '' }],
        ['GET', '/api/packs', undefined],
        ['HEAD', '/api/packs/g', undefined],
        ['POST', '/healthz', { name: 'health', rest: '' }],
        [undefined, '/healthz', { name: 'health', rest: '' }],
        ['GET', '/healthz/x', undefined],
        ['PUT', '/local-assets/g/a.svg', { name: 'assets', rest: 'g/a.svg' }],
        ['GET', '/nope', undefined],
    ])('%s %s finds %o', (method, pathname, expected) => {
        expect(found(method, pathname)).toEqual(expected);
    });
});
