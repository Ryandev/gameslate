// jsdom has no WebGL: a context that does nothing but remember what it was asked
/* A graphics context that does nothing but remember what it was asked, with compile and link
 * succeeding (or not). */
export function fakeGl(o: { compiles?: boolean; error?: number; refusesPicture?: boolean } = {}) {
    const calls: Array<[string, ...unknown[]]> = [];
    const gl: unknown = new Proxy(
        {},
        {
            get: (_t, name) => {
                if (typeof name !== 'string') return undefined;
                if (/^[A-Z0-9_]+$/.test(name)) return name;
                return (...args: unknown[]) => {
                    calls.push([name, ...args]);
                    if (name === 'getShaderParameter') return o.compiles ?? true;
                    if (name === 'getProgramParameter') return true;
                    if (name === 'isContextLost') return false;
                    if (name === 'getError') return o.error ?? 'NO_ERROR';
                    if (name === 'texImage2D' && o.refusesPicture)
                        throw new DOMException('refused', 'SecurityError');
                    if (name === 'getUniformLocation') return args[1];
                    if (name.startsWith('create')) return { made: name };
                    return undefined;
                };
            },
        },
    );
    const canvas = Object.assign(document.createElement('canvas'), {
        getContext: () => gl,
    });
    return { calls, canvas, gl, named: (n: string) => calls.filter(c => c[0] === n) };
}
