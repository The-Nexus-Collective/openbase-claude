import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { devOutDir, importWorker, loadEsbuild, serverBuildOptions } from './bundle.js';
import { c, CliError } from './output.js';
/**
 * Local development loop: the backend is bundled exactly like the platform
 * build and served from this process; data calls go to the app's PREVIEW
 * environment through the builder API. Network and Node-API restrictions are
 * enforced by the platform build and runtime, not here.
 */
export async function runDev(project, creds, api, opts) {
    const root = project.root;
    const vitePath = join(root, 'node_modules', 'vite', 'bin', 'vite.js');
    if (!existsSync(vitePath))
        throw new CliError('vite not found in node_modules. Run `npm install` first.');
    const me = await api.whoami();
    let worker = null;
    let buildError = null;
    const outfile = join(devOutDir(root), 'server.mjs');
    const esbuild = await loadEsbuild(root);
    const options = serverBuildOptions(root, outfile);
    const ctx = await esbuild.context({
        ...options,
        plugins: [
            ...options.plugins,
            {
                name: 'openbase-reload',
                setup(build) {
                    build.onEnd(async (result) => {
                        if (result.errors.length) {
                            buildError = result.errors.map((e) => e.text).join('\n');
                            console.error(c.red(`[openbase] backend build failed:\n${buildError}`));
                            return;
                        }
                        try {
                            worker = await importWorker(outfile);
                            buildError = null;
                            console.log(c.dim('[openbase] backend reloaded'));
                        }
                        catch (err) {
                            buildError = err instanceof Error ? err.message : String(err);
                            console.error(c.red(`[openbase] ${buildError}`));
                        }
                    });
                },
            },
        ],
    });
    await ctx.watch();
    const platformFor = (origin) => ({
        async call(op, args) {
            const res = await fetch(`${creds.url}/v1/apps/${encodeURIComponent(project.app)}/dev/cap`, {
                method: 'POST',
                headers: { authorization: `Bearer ${creds.key}`, 'content-type': 'application/json' },
                body: JSON.stringify({ manifest: worker?.__openbaseManifest, op, args, origin }),
            });
            const { result, error, message, issues, ...details } = (await res.json().catch(() => ({})));
            if (res.ok)
                return { ok: true, result: result ?? null };
            return { ok: false, status: res.status, error: error ?? 'error', message: message ?? 'Platform error', issues, ...(Object.keys(details).length ? { details } : {}) };
        },
    });
    const context = Buffer.from(JSON.stringify({ userId: me.userId, role: 'admin', env: 'preview' })).toString('base64');
    async function handle(req, res) {
        if (!worker) {
            res.writeHead(503, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: 'build_failed', message: buildError ?? 'Backend is still building' }));
            return;
        }
        const chunks = [];
        for await (const chunk of req)
            chunks.push(chunk);
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) {
            if (typeof v !== 'string' || k === 'authorization' || k === 'cookie' || k.startsWith('x-openbase-'))
                continue;
            headers.set(k, v);
        }
        headers.set('x-openbase-context', context);
        const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
        const request = new Request(`http://localhost${req.url ?? '/'}`, {
            method: req.method,
            headers,
            body: hasBody ? Buffer.concat(chunks) : undefined,
        });
        try {
            const origin = req.method === 'POST' && /^\/api\/actions\/[^/?]+(\?|$)/.test(req.url ?? '') ? 'action' : 'data';
            const response = await worker.fetch(request, { PLATFORM: platformFor(origin) });
            res.writeHead(response.status, Object.fromEntries(response.headers));
            res.end(Buffer.from(await response.arrayBuffer()));
        }
        catch (err) {
            console.error(c.red(`[openbase] ${err instanceof Error ? err.stack : String(err)}`));
            res.writeHead(500, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: 'app_error', message: 'The app backend failed' }));
        }
    }
    const server = createServer((req, res) => void handle(req, res));
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(opts.apiPort, '127.0.0.1', () => resolve());
    });
    console.log(`${c.bold('OpenBase.one dev')}  app ${c.cyan(project.app)}  workspace ${c.cyan(project.tenant)}  data ${c.yellow('preview')}`);
    console.log(c.dim(`backend http://127.0.0.1:${opts.apiPort}  (proxied at /api)`));
    const devFrame = `http://localhost:${opts.port}/`;
    const web = me.urls?.web;
    console.log(web
        ? `${c.bold('Open in OpenBase.one')}  ${c.cyan(`${web.replace(/\/$/, '')}/apps/${project.app}?env=preview&dev=${encodeURIComponent(devFrame)}`)}`
        : c.yellow('Open the app in OpenBase.one as preview and add ?dev=' + encodeURIComponent(devFrame)));
    console.log(c.dim('The shell renders the UI; changes reload live.'));
    const vite = spawn(process.execPath, [vitePath, '--port', String(opts.port), '--strictPort'], {
        cwd: root,
        stdio: 'inherit',
        env: { ...process.env, OPENBASE_DEV_API: `http://127.0.0.1:${opts.apiPort}` },
    });
    await new Promise((resolve) => {
        const stop = () => {
            vite.kill('SIGTERM');
            server.close();
            void ctx.dispose().finally(resolve);
        };
        process.once('SIGINT', stop);
        process.once('SIGTERM', stop);
        vite.once('exit', stop);
    });
}
