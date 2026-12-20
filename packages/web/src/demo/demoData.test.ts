import { describe, expect, it } from 'vitest';
import { parseDemoData } from './demoData.js';

describe('the demo snapshot', () => {
    it('DEMO-03: a message the app would not take fails the whole snapshot', () => {
        expect(() =>
            parseDemoData({
                gameId: 'g',
                pluginId: 'p',
                inputs: [],
                routes: {},
                messages: [{ type: 'hello' }],
            }),
        ).toThrow();
    });
    it('DEMO-03: a route with no status fails the snapshot', () => {
        expect(() =>
            parseDemoData({
                gameId: 'g',
                pluginId: 'p',
                inputs: [],
                routes: { '/api/x': { contentType: 'a', body: '' } },
                messages: [],
            }),
        ).toThrow();
    });
    it('DEMO-34: a snapshot without the sizes of the files the page downloads fails', () => {
        expect(() =>
            parseDemoData({ gameId: 'g', pluginId: 'p', inputs: [], routes: {}, messages: [] }),
        ).toThrow(/sizes/);
    });
    it('DEMO-03: a well-formed snapshot parses', () => {
        const data = parseDemoData({
            gameId: 'g',
            pluginId: 'p',
            inputs: [{ name: 'a.wad', path: 'game/a.wad' }],
            routes: { '/api/x': { status: 200, contentType: 'a', body: '{}' } },
            messages: [],
            sizes: { 'game/a.wad': 3 },
        });
        expect(data.routes['/api/x']?.status).toBe(200);
        expect(data.sizes['game/a.wad']).toBe(3);
    });
});
