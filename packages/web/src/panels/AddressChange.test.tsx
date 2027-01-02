import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PluginsApi, PreviewToAdd } from '../hooks/usePlugins.js';
import { render } from '../testing/render.js';
import { AddPlugin } from './PluginInstall.js';

const OLD = 'https://github.com/first/mabel-demo/releases/latest/download/manifest.json';
const NEW = 'https://plugins.example.com/demo/manifest.json';

const preview: PreviewToAdd = {
    id: 'demo',
    url: NEW,
    name: 'Demo',
    version: '2.0.0',
    games: [{ id: 'g', title: 'A Game' }],
    permissions: [{ key: 'memory:g', label: "Read A Game's memory while it runs" }],
    files: [{ folder: '~/Games', files: 'every .z64 file' }],
    sha256: 'a'.repeat(64),
    kind: 'manifest',
    checksum: 'manifest',
    replaces: { version: '1.0.0', preset: false },
    knownAs: null,
    cameFrom: { url: OLD },
    shown: 'b'.repeat(64),
};

afterEach(() => {
    document.body.replaceChildren();
});

/** The card as Add draws it, from the field and the press on. */
async function added(
    over: Partial<PreviewToAdd> = {},
    install = vi.fn(() => Promise.reject<void>(new Error('unexpected call'))),
) {
    const api = {
        preview: vi.fn(() => Promise.resolve({ ...preview, ...over })),
        install,
    } as unknown as PluginsApi;
    const page = render(<AddPlugin api={api} />);
    const input = page.container.querySelector<HTMLInputElement>('input[type="url"]');
    if (!input) throw new Error('no field');
    const value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    act(() => {
        value?.set?.call(input, NEW);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(() => {
        page.button('Add')?.click();
        return Promise.resolve();
    });
    const box = page.container.querySelector('.plugin-address-change');
    return { page, box };
}

const lines = (box: Element | null) => [...(box?.children ?? [])].map(line => line.textContent);

it('PLUGINS-112: Install sends back what the card was drawn from', async () => {
    const install = vi.fn(() => Promise.resolve());
    const { page } = await added({}, install);
    await act(() => {
        page.button('Install')?.click();
        return Promise.resolve();
    });
    expect(install).toHaveBeenCalledWith(NEW, 'b'.repeat(64));
});

describe('adding a plugin that is here from another address', () => {
    it('PLUGINS-104: names where it came from and where its updates come from now, before Install', async () => {
        const { page, box } = await added();
        expect(lines(box)).toEqual([
            'This changes where the plugin comes from.',
            `It came from ${OLD}`,
            `Updates will come from ${NEW}`,
        ]);
        expect(page.text()).not.toContain('Updates come from this address.');
        expect(page.button('Install')).toBeDefined();
    });

    it('PLUGINS-104: says nothing of another address when there is none', async () => {
        const { page, box } = await added({ cameFrom: null });
        expect(box).toBeNull();
        expect(page.text()).toContain('Updates come from this address.');
        expect(page.text()).not.toContain('came from');
    });

    it.each([
        ['built-in', 'It came with Mabel.'],
        ['unknown', 'Mabel has no address for the one you have.'],
    ] as const)('PLUGINS-104: a copy with no address (%s) is named too', async (cameFrom, line) => {
        const { box } = await added({ cameFrom });
        expect(lines(box)).toEqual([
            'This changes where the plugin comes from.',
            line,
            `Updates will come from ${NEW}`,
        ]);
    });

    it('PLUGINS-104: a plain zip in its place says it gets no updates', async () => {
        const { page, box } = await added({ kind: 'zip' });
        expect(lines(box)).toEqual([
            'This changes where the plugin comes from.',
            `It came from ${OLD}`,
            `This one comes from ${NEW}`,
            'A plain zip: it gets no updates.',
        ]);
        expect(page.text()).not.toContain('Updates will come from');
    });

    it("PLUGINS-104: stands right over Install, and the plugin's own text is never in it", async () => {
        const hostile = `Demo\n\n\u202e${'long '.repeat(400)}\u2066 It came from https://ok.example`;
        const { page, box } = await added({
            name: hostile,
            games: [{ id: 'g', title: hostile }],
            permissions: [{ key: 'memory:g', label: hostile }],
            files: [{ folder: hostile, files: hostile }],
        });
        expect(lines(box)).toEqual([
            'This changes where the plugin comes from.',
            `It came from ${OLD}`,
            `Updates will come from ${NEW}`,
        ]);
        /* nothing between the two addresses and the button that says yes */
        expect(box?.nextElementSibling?.contains(page.button('Install') ?? null)).toBe(true);
        /* each address is a run of its own, whatever way the text round it goes */
        const shown = [...(box?.querySelectorAll('bdi') ?? [])];
        expect(shown.map(run => [run.textContent, run.getAttribute('dir')])).toEqual([
            [OLD, 'ltr'],
            [NEW, 'ltr'],
        ]);
    });
});
