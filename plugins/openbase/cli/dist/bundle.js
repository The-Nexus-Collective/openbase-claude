import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CliError } from './output.js';
export async function loadEsbuild(root) {
    const path = join(root, 'node_modules', 'esbuild', 'lib', 'main.js');
    if (!existsSync(path))
        throw new CliError('esbuild not found in node_modules. Run `npm install` first.');
    const mod = (await import(pathToFileURL(path).href));
    return mod.default ?? mod;
}
export function serverEntry(root) {
    const entry = ['server/index.ts', 'server/index.js'].map((p) => join(root, p)).find(existsSync);
    if (!entry)
        throw new CliError('server/index.ts not found');
    return entry;
}
const WASM_URL = /new URL\(\s*(["'])([^"'\n]+\.wasm)\1\s*,\s*import\.meta\.url\s*\)/g;
/**
 * Backend WebAssembly as a WebAssembly.Module, like the platform build makes
 * it (there as a precompiled sibling module, here compiled from disk).
 */
const wasmPlugin = {
    name: 'openbase-wasm',
    setup(b) {
        b.onLoad({ filter: /\.(m?js|cjs)$/ }, (args) => {
            const src = readFileSync(args.path, 'utf8');
            if (!src.includes('.wasm') || !src.includes('import.meta.url'))
                return undefined;
            const imports = [];
            const code = src.replace(WASM_URL, (_m, _q, rel) => {
                const id = `__openbase_wasm_${imports.length}`;
                imports.push(`import ${id} from ${JSON.stringify(`openbase-wasm:${resolve(dirname(args.path), rel)}`)};`);
                return id;
            });
            return imports.length ? { contents: `${imports.join('\n')}\n${code}`, loader: 'js', resolveDir: dirname(args.path) } : undefined;
        });
        b.onResolve({ filter: /\.wasm$/ }, (args) => {
            const file = args.path.startsWith('openbase-wasm:') ? args.path.slice('openbase-wasm:'.length) : resolve(args.resolveDir, args.path);
            return existsSync(file) ? { path: file, namespace: 'openbase-wasm' } : { errors: [{ text: `WebAssembly file not found: ${args.path}` }] };
        });
        b.onLoad({ filter: /.*/, namespace: 'openbase-wasm' }, (args) => ({
            contents: `export default new WebAssembly.Module(process.getBuiltinModule('node:fs').readFileSync(${JSON.stringify(args.path)}))`,
            loader: 'js',
        }));
    },
};
/** Same bundling options the platform build uses, so local and deployed backends match. */
export function serverBuildOptions(root, outfile) {
    return {
        entryPoints: [serverEntry(root)],
        outfile,
        bundle: true,
        format: 'esm',
        platform: 'neutral',
        target: 'es2022',
        mainFields: ['module', 'main'],
        conditions: ['workerd', 'worker', 'browser', 'import'],
        logLevel: 'warning',
        plugins: [wasmPlugin],
    };
}
export function devOutDir(root) {
    const dir = join(root, '.openbase', 'dev');
    mkdirSync(dir, { recursive: true });
    return dir;
}
export async function importWorker(file) {
    const mod = (await import(`${pathToFileURL(file).href}?t=${Date.now()}`));
    if (!mod.default || typeof mod.default.fetch !== 'function') {
        throw new CliError('server/index.ts must `export default createWorker(app, { actions })`');
    }
    return mod.default;
}
export async function localManifest(root) {
    const esbuild = await loadEsbuild(root);
    const outfile = join(devOutDir(root), 'manifest-probe.mjs');
    await esbuild.build(serverBuildOptions(root, outfile));
    const worker = await importWorker(outfile);
    if (!worker.__openbaseManifest)
        throw new CliError('Could not read the app manifest from server/index.ts');
    return worker.__openbaseManifest;
}
