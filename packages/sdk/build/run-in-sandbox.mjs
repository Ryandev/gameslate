import releaseSync from '@jitl/quickjs-wasmfile-release-sync';
import * as esbuild from 'esbuild';
import {
    newQuickJSWASMModuleFromVariant,
    shouldInterruptAfterDeadline,
} from 'quickjs-emscripten-core';

/*
 * For tests: runs `code` (TypeScript, importing relative to `dir`) in QuickJS as the core's
 * sandbox does, and returns what it leaves in `globalThis.result`. Some costs exist only there:
 * QuickJS copies a whole string on every `+=`, so a long string built a piece at a time is
 * quadratic in the sandbox and linear in Node. Such a test fails by running out of `budgetMs`.
 */
export async function runInSandbox(code, dir, budgetMs) {
    const out = await esbuild.build({
        stdin: { contents: code, resolveDir: dir, loader: 'ts' },
        bundle: true,
        format: 'iife',
        platform: 'neutral',
        write: false,
        logLevel: 'silent',
    });
    const [file] = out.outputFiles;
    if (!file) throw new Error('esbuild wrote no bundle');
    const quickJs = await newQuickJSWASMModuleFromVariant(releaseSync);
    const runtime = quickJs.newRuntime();
    runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + budgetMs));
    const vm = runtime.newContext();
    try {
        vm.unwrapResult(vm.evalCode(file.text)).dispose();
        const result = vm.getProp(vm.global, 'result');
        const value = vm.dump(result);
        result.dispose();
        return value;
    } finally {
        vm.dispose();
        runtime.dispose();
    }
}
