/*
 * GameSlate.exe's own script (docs/specs/windows.md, WINDOWS-27): it runs the bundle beside the
 * exe. Node 24 runs only a CommonJS script from inside an exe, and the bundle is an ES module
 * that finds its files (koffi.node, the WebAssembly, its threads' entry, its source map) from its
 * own path, so it stays a file in app\ and this script imports it.
 */
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const bundle = path.join(path.dirname(process.execPath), 'gameslate.mjs');
import(pathToFileURL(bundle).href).catch(e => {
    console.error(e);
    process.exit(1);
});
