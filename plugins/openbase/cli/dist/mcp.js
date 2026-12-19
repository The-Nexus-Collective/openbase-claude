import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { ApiClient } from './api.js';
import { askAssistant, cloneAppFolder, createAppFolder, PROJECT_DEMO_NOTE, publicUrl, seedRecords, submitDesignFile, waitForTestRun, writeContractTypes } from './commands.js';
import { findProject, hasLogin, loadCredentials, platformAddress, saveCredentials } from './config.js';
import { deploySmokeCheck, formatInspectToolResult } from './inspect.js';
import { CliError, sleep } from './output.js';
import { claimSandbox, createSandbox, SANDBOX_GUIDANCE, sandboxStatus } from './project-sandbox.js';
import { installedVersion, isNewer, latestRelease, ownVersion } from './self-update.js';
import { latestAnswer, parseRequestNumber, REQUEST_KINDS, REQUEST_STATUSES, requestLabel, requestNews, requestTarget, sdkVersionIn } from './requests.js';
function ok(value) {
    return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] };
}
function fail(err) {
    return { content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }], isError: true };
}
async function guarded(fn) {
    try {
        return ok(await fn());
    }
    catch (err) {
        return fail(err);
    }
}
export function withTemplateSections(own, template) {
    const added = template
        .split(/^(?=## )/m)
        .filter((part) => part.startsWith('## ') && !own.includes(part.slice(0, part.indexOf('\n')).trim()));
    return added.length ? `${own.trimEnd()}\n\n${added.map((part) => part.trimEnd()).join('\n\n')}\n` : own;
}
function docs(root) {
    const local = join(root, 'AGENTS.md');
    const bundled = join(dirname(fileURLToPath(import.meta.url)), '..', 'template', 'AGENTS.md');
    const template = existsSync(bundled) ? readFileSync(bundled, 'utf8') : null;
    if (!existsSync(local))
        return template ?? 'AGENTS.md not found';
    const own = readFileSync(local, 'utf8');
    return template && existsSync(join(root, 'openbase.app.ts')) ? withTemplateSections(own, template) : own;
}
export async function testResultsOf(api, id, tailLines = 200) {
    const { testRun } = await api.testRun(id);
    if (testRun.status === 'queued' || testRun.status === 'running') {
        return {
            testRun,
            inProgress: true,
            note: `Test run ${testRun.id} is still ${testRun.status} on OpenBase.one (not aborted). Its log is written when it finishes; check again instead of starting a new run.`,
        };
    }
    const log = await api.testRunLog(id);
    return { testRun, inProgress: false, log: lastLines(log, tailLines) };
}
function lastLines(text, lines) {
    const all = text.split('\n');
    return all.length > lines ? `…(${all.length - lines} earlier lines omitted)\n${all.slice(-lines).join('\n')}` : text;
}
// The smoke check after a deploy is best-effort: a broken seed file must not turn a good deploy into an error.
function seedRecordsOrNone(root) {
    try {
        return seedRecords(root);
    }
    catch {
        return [];
    }
}
function deploymentSummary(d) {
    return {
        id: d.id,
        commit: d.commitSha.slice(0, 12),
        status: d.status,
        env: d.env,
        createdAt: d.createdAt,
        error: d.error,
        failedChecks: (d.checkReport?.checks ?? []).filter((c) => c.status !== 'pass'),
        collections: d.collections,
        actions: d.actions,
    };
}
async function waitForBuild(api, slug, sha) {
    const deadline = Date.now() + 10 * 60_000;
    while (Date.now() < deadline) {
        const dep = (await api.app(slug)).deployments.find((d) => d.commitSha === sha);
        if (dep && (dep.status === 'ready' || dep.status === 'failed'))
            return dep;
        await sleep(1000);
    }
    throw new Error('Timed out waiting for the build');
}
const QUIET = { log: () => undefined, quiet: true };
const SANDBOX_INSTRUCTIONS = `${SANDBOX_GUIDANCE} Pass the sandbox dir to every tool. Read openbase_docs and use openbase_design, openbase_deploy, openbase_run_tests, openbase_inspect and openbase_try. ` +
    'Check openbase_sandbox_status before openbase_claim_sandbox. Show the person the sign-in URL and one-use code separately.';
const INSTRUCTIONS = 'Start with openbase_workspace. Without a login, offer a temporary project sandbox. Explain its limits and ask permission before openbase_create_sandbox. ' +
    SANDBOX_INSTRUCTIONS +
    ' In a signed-in workspace, create an app with openbase_create_app or check it out with openbase_clone_app, never scaffold by hand. Read openbase_docs with its folder and follow them. ' +
    'Before creating a new workspace app, search the App Store with openbase_store for a ready-made app that already does the core of the wish. When one fits, let the person choose between installing it (openbase_install) alongside a small app of their own that uses its shared data, and building everything new; recommend the first and wait for their answer before building. ' +
    'A key that only uses apps (scope apps:use) runs their actions with openbase_actions and openbase_run_action instead. ' +
    'When the platform or an app does not do what it should, or the person misses something, report it with openbase_request (works with every key) after asking the person once, rather than only describing it to them; openbase_requests shows the answers. ' +
    'A repository can also be a free website (kind "site"): an independent static site built with any framework or plain files, which the platform only builds and hosts — no SDK, manifest, shell, tests or design. openbase_clone_app sets up a website starter; follow its AGENTS.md. ' +
    'To see what a running build actually draws on desktop and phone (including canvas content, console/runtime errors, failed requests and interactive clicks), call openbase_inspect; ' +
    'external builders can also open an interactive browser sandbox with openbase_try. The preview and live URLs need an OpenBase.one login. ' +
    'To see the pages as a visitor does (a public site, or a repository held by a record), open visitorPreview from openbase_preview_url.';
export function siteInstructions(site) {
    const builder = site.heldBy ? `the website builder of ${site.heldBy.name}` : 'a website builder';
    return (`This server is ${builder} for one website, "${site.name}" (repository ${site.slug}): an independent static site made with any framework or plain files, which OpenBase.one builds and hosts. ` +
        'It is not an app: do not create one, and do not add an app SDK, manifest, tests or design. ' +
        `Work in an empty folder: check the website out with openbase_clone_app (slug "${site.slug}"), read openbase_docs with that folder and follow its AGENTS.md. ` +
        'Use openbase_contracts to see which shared contracts the workspace holds; a website may read and call only what apps open to visitors (`visitors` / `visitors:<field>` and `public: true` actions). ' +
        'Declare those under `contracts.asks` / `contracts.calls` in openbase.site.json and call them from the browser with `@openbase/web` (`/_openbase/contracts/...`). ' +
        'Commit, then build a preview with openbase_deploy; openbase_build_log explains a failed build. Look at the preview with openbase_try, or as a visitor with visitorPreview from openbase_preview_url. ' +
        `The website goes live in ${site.heldBy?.name ?? 'the app that manages it'}, not through this server: tell the person when the preview is ready. ` +
        'When the platform or an app does not do what it should, or the person misses something, report it with openbase_request after asking the person once, rather than only describing it to them; openbase_requests shows the answers.');
}
export function serverInstructions(mode) {
    return mode.kind === 'site' ? siteInstructions(mode) : INSTRUCTIONS;
}
/**
 * The name the server reports, spelled as the connect page names the entry it
 * installs: `<app>.<website>`, or `openbase-<website>` when the managing app is unknown.
 */
export function serverName(mode) {
    if (mode.kind === 'app')
        return 'openbase';
    const name = namePart(mode.name) || namePart(mode.slug);
    if (!mode.heldBy)
        return `openbase-${name}`;
    const app = namePart(mode.heldBy.slug) || 'openbase';
    return `${app}.${shorten(name, Math.max(MAX_NAME - app.length - 1, 8))}`;
}
/** Agents name tools `mcp__<server>__<tool>` within 64 characters. */
const MAX_NAME = 40;
function shorten(part, max) {
    if (part.length <= max)
        return part;
    const cut = part.slice(0, max + 1);
    const atWord = cut.lastIndexOf('-');
    return (atWord > 0 ? cut.slice(0, atWord) : part.slice(0, max)).replace(/-+$/, '');
}
function namePart(text) {
    return text
        .normalize('NFC')
        .toLowerCase()
        .replace(/\u00e4/g, 'ae')
        .replace(/\u00f6/g, 'oe')
        .replace(/\u00fc/g, 'ue')
        .replace(/\u00df/g, 'ss')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
}
/** A key bound to a website repository makes a website server; so does a website folder when no key is configured. */
export async function serverMode(me, configured, cwd) {
    if (me?.appId && configured) {
        const apps = await new ApiClient(configured).listApps().then((r) => r.apps, () => []);
        const bound = apps.find((a) => a.id === me.appId);
        if (bound)
            return bound.kind === 'site' ? { kind: 'site', slug: bound.slug, name: bound.name, heldBy: bound.heldBy ?? null } : { kind: 'app' };
    }
    const project = findProject(cwd);
    return project?.kind === 'site' ? { kind: 'site', slug: project.app, name: project.app, heldBy: null } : { kind: 'app' };
}
/** The tools a website server offers; the others are about apps (SDK, tests, design, App Store, actions). */
export const SITE_TOOLS = new Set([
    'openbase_workspace',
    'openbase_clone_app',
    'openbase_docs',
    'openbase_status',
    'openbase_deploy',
    'openbase_build_log',
    'openbase_try',
    'openbase_preview_url',
    'openbase_contracts',
    'openbase_request',
    'openbase_requests',
]);
/** Keeps the handle of every tool registered on `server` by name, so a mode can take tools away again. */
function trackTools(server) {
    const tools = new Map();
    const register = server.registerTool.bind(server);
    server.registerTool = ((name, ...rest) => {
        const tool = register(name, ...rest);
        tools.set(name, tool);
        return tool;
    });
    return tools;
}
const MEMBERS_ONLY = 'For signed-in workspace members: a browser without an OpenBase.one login lands on the sign-in page. To look at the app yourself, use openbase_try (no sign-in).';
/** The shell URLs, labelled so nobody tries to look at the app through them without a login. */
function memberUrls(urls, opts = {}) {
    return {
        preview: opts.preview === false ? null : urls.shellPreview,
        live: opts.live === false ? null : urls.shellLive,
        note: MEMBERS_ONLY,
    };
}
const dirInput = z
    .string()
    .max(1000)
    .optional()
    .describe('Absolute path of the app folder (the one with openbase.json); default: the folder this server runs in');
function folder(dir) {
    if (!dir)
        return process.cwd();
    if (!isAbsolute(dir))
        throw new CliError(`dir must be an absolute path, got "${dir}"`);
    return dir;
}
function appContext(dir) {
    const project = findProject(folder(dir));
    if (!project) {
        throw new CliError(`No OpenBase.one app in ${folder(dir)}. Create one with openbase_create_app or check one out with openbase_clone_app, then pass its folder as dir.`);
    }
    return { project, api: new ApiClient(loadCredentials(project)) };
}
/** A free website has no data model or tests; `what` says so for the app-only tools. */
function websiteNote(project, what) {
    return project.kind === 'site' ? `${what} is for apps, not for a website. The platform builds and hosts the files — deploy with openbase_deploy and open it with openbase_try.` : null;
}
function workspaceCredentials(dir) {
    return loadCredentials(findProject(folder(dir)));
}
/**
 * A key configured for the server (OPENBASE_KEY/OPENBASE_URL in the MCP
 * config) is stored like `openbase login`, so the server an app folder
 * declares itself and the CLI in a terminal find it too.
 */
async function rememberConfiguredKey() {
    const key = process.env.OPENBASE_KEY;
    if (!key || !process.env.OPENBASE_URL)
        return { me: null, configured: null };
    const api = new ApiClient({ url: platformAddress(process.env.OPENBASE_URL), key });
    const configured = { url: api.baseUrl, key };
    try {
        const me = await api.whoami();
        saveCredentials({ ...configured, tenantSlug: me.tenant.slug });
        return { me, configured };
    }
    catch {
        // An unreachable platform or a revoked key surfaces on the first tool call.
        return { me: null, configured };
    }
}
async function sdkUpdates(project) {
    const installed = installedVersion(project.root, '@openbase/app-sdk');
    const latest = await latestRelease(project.platform, 'app-sdk');
    if (!installed || !latest || !isNewer(latest.version, installed))
        return null;
    return {
        sdk: { installed, latest: latest.version },
        howTo: `Run \`npm install ${latest.url}\` in the app folder, fix what typecheck or the build reports, then deploy and run the tests.`,
    };
}
/**
 * stdio MCP server for Cursor, Codex and Claude. It runs outside the agent's
 * terminal sandbox, so it is how agents create, check out and build apps
 * without installing or logging in to the CLI themselves.
 */
export async function runMcp(transport = new StdioServerTransport()) {
    const sandbox = findProject()?.sandbox;
    const { me, configured } = sandbox ? { me: null, configured: null } : await rememberConfiguredKey();
    const mode = await serverMode(me, configured, process.cwd());
    const site = mode.kind === 'site';
    const server = new McpServer({ name: serverName(mode), version: ownVersion() }, { instructions: sandbox ? SANDBOX_INSTRUCTIONS : serverInstructions(mode) });
    const tools = trackTools(server);
    server.registerTool('openbase_workspace', {
        description: site
            ? `Which website this server builds${mode.heldBy ? ` for ${mode.heldBy.name}` : ''}, the workspace hosting it, what the key may do, and the repositories it reaches.`
            : 'The OpenBase.one workspace the builder key belongs to, what the key may do, and the apps in it.',
        inputSchema: { dir: dirInput },
    }, ({ dir }) => guarded(async () => {
        const project = findProject(folder(dir));
        if (project?.sandbox)
            return sandboxStatus(project.root);
        if (!hasLogin())
            return { workspace: null, next: 'No login. Ask permission before openbase_create_sandbox.', guidance: SANDBOX_GUIDANCE };
        const api = new ApiClient(loadCredentials(project));
        const me = await api.whoami();
        const builds = me.scopes.some((s) => s !== 'apps:use');
        const { apps } = builds ? await api.listApps() : { apps: [] };
        // A use-only key sees only its own requests, so it keeps its own mark beside other keys on this computer.
        const news = await requestNews(api, builds ? me.tenant.slug : `${me.tenant.slug}:${me.keyId}`);
        return {
            workspace: me.tenant,
            scopes: me.scopes,
            boundToApp: me.appId,
            apps: apps.map((a) => ({ slug: a.slug, name: a.name, description: a.description, published: Boolean(a.liveDeploymentId), archived: a.archived })),
            ...(me.scopes.includes('apps:use') ? { uses: 'This key runs the actions of some apps as its person; list them with openbase_actions.' } : {}),
            ...(builds ? {} : { note: 'This key only uses apps: it cannot create, check out, build or publish them. It can still report problems and wishes with openbase_request.' }),
            ...(news.length
                ? {
                    requestNews: news.map((r) => ({ request: requestLabel(r.number), status: r.status, title: r.title, answer: latestAnswer(r) })),
                    requestNote: 'Publishers answered these requests since you last looked. Tell the person; openbase_requests with number shows one, and a request that needs_info waits for a reply.',
                }
                : {}),
        };
    }));
    server.registerTool('openbase_actions', {
        description: 'The actions of the apps this key uses (scope apps:use), with their inputs. They are what the apps let a person do; a call runs as the person who created the key, with their rights in the app, and the app sees the key as the agent.',
        inputSchema: { dir: dirInput },
    }, ({ dir }) => guarded(async () => (await new ApiClient(workspaceCredentials(dir)).actions()).tools));
    server.registerTool('openbase_run_action', {
        description: 'Runs one action from openbase_actions with its input. Write actions take an optional _idempotencyKey in input: the same key with the same input runs the action once, so a call whose answer was lost can be repeated safely.',
        inputSchema: {
            name: z.string().max(200).describe('The action name from openbase_actions'),
            input: z.record(z.unknown()).default({}).describe('The action input, matching its inputSchema'),
            dir: dirInput,
        },
    }, async ({ name, input, dir }) => {
        try {
            const { result } = await new ApiClient(workspaceCredentials(dir)).runAction(name, input);
            return { content: result.content, isError: result.isError };
        }
        catch (err) {
            return fail(err);
        }
    });
    server.registerTool('openbase_create_sandbox', {
        description: `Creates a temporary app project without signup in an empty folder. Explain the limits and obtain explicit permission first. ${SANDBOX_GUIDANCE}`,
        inputSchema: {
            slug: z.string().min(3).max(40),
            name: z.string().max(80).optional(),
            dir: z.string().min(1).max(1000).describe('Absolute path of the new, empty app folder'),
            consent: z.literal(true).describe('The person explicitly agreed to create this temporary project.'),
        },
    }, ({ slug, name, dir, consent }) => guarded(() => createSandbox(slug, { name, dir: folder(dir), consent })));
    server.registerTool('openbase_sandbox_status', {
        description: 'Shows a temporary project’s expiry, deployment and eligibility to claim it. Does not issue a code.',
        inputSchema: { dir: dirInput },
    }, ({ dir }) => guarded(() => sandboxStatus(folder(dir))));
    server.registerTool('openbase_claim_sandbox', {
        description: 'Requests a claim page and separate one-use code only after tests pass and the person explicitly chooses to keep this build. The person signs in and enters the code. Never put the code in a URL.',
        inputSchema: {
            dir: dirInput,
            deploymentId: z.string().min(1),
            consent: z.literal(true).describe('The person explicitly chose to claim this tested build.'),
        },
    }, ({ dir, deploymentId, consent }) => guarded(() => claimSandbox({ dir: folder(dir), deploymentId, consent })));
    server.registerTool('openbase_create_app', {
        description: 'Creates a new OpenBase.one app: registers it in the OpenBase.one workspace and sets up its repository from the OpenBase.one template in dir (installs dependencies, sets up git). Then read openbase_docs with the same dir and pass dir to every other openbase tool.',
        inputSchema: {
            slug: z.string().describe('3-40 characters: lowercase letters, digits and single hyphens'),
            name: z.string().max(80).optional().describe('Name people see in OpenBase.one'),
            description: z.string().max(500).optional(),
            dir: z.string().max(1000).describe('Absolute path of the new, empty app folder, usually inside the folder you work in'),
        },
    }, ({ slug, name, description, dir }) => guarded(async () => {
        const { root, app, tenant } = await createAppFolder(workspaceCredentials(undefined), slug, { name, description, root: folder(dir), install: true }, QUIET);
        return { app: { slug: app.slug, name: app.name }, workspace: tenant.name, dir: root, next: 'Read openbase_docs with this dir, then design the app with openbase_design.' };
    }));
    server.registerTool('openbase_clone_app', {
        description: 'Checks out an existing app or website repository of the workspace into dir (installs dependencies, sets up git). An empty repository is scaffolded from its starter — the SDK app template, or the website starter for a free site (kind "site"). Read openbase_docs with the same dir and follow its AGENTS.md; a website needs no design, tests or review.',
        inputSchema: { slug: z.string().max(40), dir: z.string().max(1000).describe('Absolute path of the new app folder') },
    }, ({ slug, dir }) => guarded(async () => {
        const { root, app } = await cloneAppFolder(workspaceCredentials(undefined), slug, { root: folder(dir), install: true }, QUIET);
        return { app: { slug: app.slug, name: app.name }, dir: root, next: 'Read openbase_docs with this dir.' };
    }));
    server.registerTool('openbase_docs', {
        description: site
            ? 'The AGENTS.md of this website folder: how the site is built, hosted, given its contact form and consent banner, and deployed. Read it before building.'
            : 'The OpenBase.one app developer guide: data model, backend actions, frontend hooks, tests, workflow and platform limits. Read it before building.',
        inputSchema: { dir: dirInput },
    }, async ({ dir }) => {
        const project = findProject(folder(dir));
        const guide = docs(project?.root ?? folder(dir));
        return ok(project?.sandbox ? `${SANDBOX_INSTRUCTIONS} Skip workspace-only steps below.\n\n${guide}` : guide);
    });
    server.registerTool('openbase_status', {
        description: site
            ? 'Current state of this website: its preview and live addresses, recent deployments with failed checks, and whether the live version can be updated.'
            : 'Current state of this app on OpenBase.one: preview and live URLs for signed-in members, recent deployments with failed checks, latest test runs, whether the publish gate is open, what publishing would change in the live data, and newer versions of the app SDK.',
        inputSchema: { dir: dirInput },
    }, ({ dir }) => guarded(async () => {
        const { project, api } = appContext(dir);
        const [d, updates] = await Promise.all([api.app(project.app), project.kind === 'site' ? null : sdkUpdates(project)]);
        const app = { slug: d.app.slug, name: d.app.name, kind: d.app.kind ?? 'app', published: Boolean(d.app.liveDeploymentId), liveDeploymentId: d.app.liveDeploymentId };
        if (project.sandbox) {
            return {
                app, guidance: SANDBOX_GUIDANCE,
                deployments: d.deployments.slice(0, 5).map(deploymentSummary),
                testRuns: d.testRuns.slice(0, 3),
            };
        }
        if (d.app.kind === 'site') {
            return {
                app,
                urls: { preview: d.app.urls.runtimePreview, live: d.app.liveDeploymentId ? d.app.urls.runtimeLive : null, note: 'The website addresses; open the preview with openbase_try (no sign-in).' },
                deployments: d.deployments.slice(0, 5).map(deploymentSummary),
                publishGate: d.publishGate,
                note: 'A website needs no tests, design or App Store page.',
            };
        }
        return {
            ...(updates ? { updates } : {}),
            app,
            urls: memberUrls(d.app.urls, { live: Boolean(d.app.liveDeploymentId) }),
            deployments: d.deployments.slice(0, 5).map(deploymentSummary),
            testRuns: d.testRuns.slice(0, 3),
            publishGate: d.publishGate,
            store: d.store ?? null,
            storeContent: d.storeContent ?? null,
        };
    }));
    server.registerTool('openbase_deploy', {
        description: site
            ? 'Pushes the committed HEAD of the website and waits for its preview build. Returns the deployment with any failed checks. Uncommitted changes are not included.'
            : 'Pushes the committed HEAD to the OpenBase.one git remote and waits for the build and static checks. Returns the deployment with any failed checks, plus a quick runtime/UI smoke check on "/" when the build is ready (pass skipSmoke: true when calling openbase_inspect right after). Commit changes first.',
        inputSchema: {
            dir: dirInput,
            skipSmoke: z.boolean().optional().describe('Skip the post-deploy browser smoke check when calling openbase_inspect right after'),
        },
    }, ({ dir, skipSmoke }) => guarded(async () => {
        const { project, api } = appContext(dir);
        const dirty = spawnSync('git', ['status', '--porcelain'], { cwd: project.root, encoding: 'utf8' }).stdout.trim();
        if (dirty) {
            throw new Error('There are uncommitted changes in the repository. Run `git add -A && git commit -m "..."` first so your latest edits are deployed.');
        }
        const sha = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: project.root, encoding: 'utf8' }).stdout.trim();
        const push = spawnSync('git', ['push', 'openbase', 'HEAD:main'], { cwd: project.root, encoding: 'utf8' });
        if (push.status !== 0)
            throw new Error(`git push failed:\n${push.stderr}`);
        const dep = await waitForBuild(api, project.app, sha);
        const log = dep.status === 'failed' ? lastLines(await api.deploymentLog(dep.id), 80) : undefined;
        const smokeCheck = !skipSmoke && dep.status === 'ready' && project.kind !== 'site' ? await deploySmokeCheck(api, project.app, dep.id, seedRecordsOrNone(project.root)) : undefined;
        return { deployment: deploymentSummary(dep), ...(log ? { buildLogTail: log } : {}), ...(smokeCheck ? { smokeCheck } : {}) };
    }));
    server.registerTool('openbase_inspect', {
        description: 'Opens a ready build (default: the latest preview build) in a real headless browser inside a temporary seeded test environment (seed.json and the test people; never real workspace data). ' +
            'Returns desktop and phone screenshots directly as images as the shell draws them (including Canvas iframes), plus console errors, uncaught page errors, failed requests, runtime/action errors, canvas dimensions/status and phone layout checks. ' +
            'Optionally runs a few interactive steps (click, type, press, wait) on the first page before taking its screenshot so you can verify buttons, forms and canvases actually respond.',
        inputSchema: {
            paths: z.array(z.string().max(200)).max(4).optional().describe('Pages to visit, e.g. ["/", "/settings"]; default: up to 3 pages of the app starting with "/"'),
            as: z.enum(['admin', 'manager', 'employee', 'colleague', 'member']).optional().describe('Test person to open the app as (default: admin)'),
            devices: z.array(z.enum(['desktop', 'phone'])).min(1).max(2).optional().describe('Viewports to capture (default: ["desktop", "phone"])'),
            steps: z
                .array(z.discriminatedUnion('action', [
                z.object({
                    action: z.literal('click'),
                    text: z.string().min(1).max(120).optional().describe('Visible label of the button, tab or link to click'),
                    selector: z.string().min(1).max(200).optional().describe('CSS selector to click'),
                    canvas: z.boolean().optional().describe('Click the center of the canvas iframe to focus it'),
                    index: z.number().int().min(0).max(20).optional(),
                }),
                z.object({
                    action: z.literal('type'),
                    text: z.string().max(500).describe('Text to type'),
                    label: z.string().min(1).max(120).optional().describe('Field label, placeholder or aria-label'),
                    selector: z.string().min(1).max(200).optional(),
                    clear: z.boolean().optional().describe('Replace existing value first (default: true)'),
                }),
                z.object({ action: z.literal('press'), key: z.string().min(1).max(30).describe('Keyboard key, e.g. "Enter", "Space", "ArrowRight"') }),
                z.object({ action: z.literal('wait'), ms: z.number().int().min(50).max(5000).describe('Pause in milliseconds (50-5000)') }),
            ]))
                .max(10)
                .optional()
                .describe('Optional interactive steps run on the first page before taking its screenshot'),
            deploymentId: z.string().uuid().optional(),
            dir: dirInput,
        },
    }, async ({ paths, as, devices, steps, deploymentId, dir }) => {
        try {
            const { project, api } = appContext(dir);
            const result = await api.inspect(project.app, {
                ...(deploymentId ? { deploymentId } : {}),
                ...(as ? { as } : {}),
                ...(paths ? { paths } : {}),
                ...(devices ? { devices } : {}),
                ...(steps ? { steps } : {}),
                records: seedRecords(project.root),
                screenshots: true,
            });
            return formatInspectToolResult(result, join(project.root, '.openbase', 'inspect'));
        }
        catch (err) {
            return fail(err);
        }
    });
    server.registerTool('openbase_build_log', {
        description: 'Build log of a deployment (default: the most recent one). Use it to diagnose failed builds or checks.',
        inputSchema: { deploymentId: z.string().uuid().optional(), tailLines: z.number().int().min(10).max(2000).optional(), dir: dirInput },
    }, ({ deploymentId, tailLines, dir }) => guarded(async () => {
        const { project, api } = appContext(dir);
        const id = deploymentId ?? (await api.app(project.app)).deployments[0]?.id;
        if (!id)
            throw new Error('No deployments yet. Deploy first.');
        return lastLines(await api.deploymentLog(id), tailLines ?? 200);
    }));
    server.registerTool('openbase_run_tests', {
        description: 'Runs the tests/ suite against a deployment (default: the latest ready one) in a fresh, empty test environment. ' +
            'If a test run for that deployment is already queued or running, attaches to it instead of starting a duplicate. ' +
            'Check openbase_status or openbase_test_results first if a test run was already started; pass wait: false to return the run id immediately without waiting.',
        inputSchema: {
            deploymentId: z.string().uuid().optional(),
            wait: z.boolean().optional().describe('Wait for the test run to finish (default: true). Pass false to start or attach and return its current status immediately.'),
            dir: dirInput,
        },
    }, ({ deploymentId, wait, dir }) => guarded(async () => {
        const { project, api } = appContext(dir);
        const note = websiteNote(project, 'Tests');
        if (note)
            return { note };
        const { testRun, reused } = await api.startTestRun(project.app, deploymentId);
        if (wait === false) {
            return {
                testRun,
                reused: Boolean(reused),
                inProgress: testRun.status === 'queued' || testRun.status === 'running',
                note: 'The test run runs on OpenBase.one. Check its status with openbase_test_results or openbase_status instead of starting another run.',
            };
        }
        const run = await waitForTestRun(api, testRun.id);
        const log = run.status === 'passed' ? undefined : lastLines(await api.testRunLog(run.id), 120);
        const review = run.report?.review;
        const report = run.report ? { ...run.report, review: review ? { status: review.status, reason: review.reason, findings: review.findings } : undefined } : null;
        return { testRun: { ...run, report }, ...(reused ? { reused: true } : {}), logTail: log, next: review ? 'Look at the UI walkthrough with openbase_review' : undefined };
    }));
    server.registerTool('openbase_publish', {
        description: 'Makes a tested deployment (default: the one the publish gate names) live for everyone in the workspace. Only when the person you work for asks for it. An app already in the OpenBase.one App Store gets it as its new store version, and workspaces with automatic updates (the default) run it right away. store: true also lists the app in the App Store if it is not there yet (only when the person asks to share it with every workspace); store: false keeps the store on its current version. With store: true, hidden: true lists the app without showing it (live only in this workspace, to try it first) and hidden: false shows it to every workspace. The App Store takes a version only when the build has its store page (texts, release notes, images) under store/<language>/, complete in each language it has and at least in the app\'s own (openbase_guide("store")). Needs a builder key with the publish right; without it, an admin of the workspace publishes the app under Apps in OpenBase.one.',
        inputSchema: {
            deploymentId: z.string().uuid().optional(),
            store: z.boolean().optional(),
            hidden: z.boolean().optional().describe('With store: true. true lists the app hidden, live only in this workspace; false shows it to every workspace.'),
            category: z.string().optional().describe('App Store category when listing; defaults to the manifest.'),
            dir: dirInput,
        },
    }, ({ deploymentId, store, hidden, category, dir }) => guarded(async () => {
        const { project, api } = appContext(dir);
        const result = await api.publish(project.app, { deploymentId, store, hidden, category });
        return {
            published: deploymentSummary(result.deployment),
            urls: memberUrls(result.app.urls, { preview: false }),
            store: result.store ? { ...result.store, newVersion: result.store.listed && result.store.latestVersion?.deploymentId === result.deployment.id } : null,
        };
    }));
    server.registerTool('openbase_bundle', {
        description: 'App Store bundles: one store page for several apps this workspace shares in the App Store (e.g. an office suite). The apps stay separate listings that install, update and uninstall on their own; the bundle page installs the missing ones in one step. list: the workspace\'s bundles. publish: shares or updates the bundle with bundle.slug; bundle.apps are 2-12 slugs of apps already in the App Store, bundle.store has { name, subtitle, description } in every supported language (openbase_guide("store")). withdraw: takes the bundle with slug out of the store, its apps stay. publish and withdraw only when the person you work for asks for it; they need the publish right.',
        inputSchema: {
            action: z.enum(['list', 'publish', 'withdraw']),
            bundle: z.record(z.unknown()).optional().describe('publish: the bundle.json content, including slug'),
            slug: z.string().optional().describe('withdraw: the bundle slug'),
            dir: dirInput,
        },
    }, ({ action, bundle, slug, dir }) => guarded(async () => {
        const api = new ApiClient(workspaceCredentials(dir));
        if (action === 'list')
            return api.bundles();
        if (action === 'withdraw') {
            if (!slug)
                throw new CliError('withdraw needs slug');
            return api.withdrawBundle(slug);
        }
        const { slug: bundleSlug, ...rest } = bundle ?? {};
        if (typeof bundleSlug !== 'string')
            throw new CliError('publish needs bundle with a slug');
        return api.shareBundle(bundleSlug, rest);
    }));
    server.registerTool('openbase_review', {
        description: 'UI walkthrough of a test run (default: the most recent one): every page as every test person, right after publish (no data, no role assignments) and after the tests, on a computer and on a phone (the mobile app\'s screen and bar), with findings and screenshot files to look at. Look at the phone screenshots as closely as the computer ones: the same page has to read well on both.',
        inputSchema: { testRunId: z.string().uuid().optional(), dir: dirInput },
    }, ({ testRunId, dir }) => guarded(async () => {
        const { project, api } = appContext(dir);
        const note = websiteNote(project, 'A UI walkthrough');
        if (note)
            return { note };
        const id = testRunId ?? (await api.app(project.app)).testRuns[0]?.id;
        if (!id)
            throw new Error('No test runs yet.');
        const { testRun } = await api.testRun(id);
        if (testRun.status === 'queued' || testRun.status === 'running') {
            throw new Error(`Test run ${testRun.id} is still ${testRun.status} on OpenBase.one. Wait for it to finish instead of starting another run.`);
        }
        const review = testRun.report?.review;
        if (!review)
            throw new Error('This test run has no UI walkthrough. Run the tests again.');
        const out = join(project.root, '.openbase', 'review');
        mkdirSync(out, { recursive: true });
        const pages = [];
        for (const v of review.visits) {
            for (const p of v.pages) {
                const name = p.shot?.split('/').pop()?.replace(/\.jpg$/, '');
                const file = name ? join(out, `${name}.jpg`) : null;
                if (name && file)
                    writeFileSync(file, await api.reviewShot(testRun.id, name));
                const device = v.formFactor ?? 'desktop';
                pages.push({ pass: v.pass, persona: v.persona, device, path: p.path, title: p.title, controls: p.controls, banners: p.banners, errors: p.errors, ...(p.phone ? { phone: p.phone } : {}), screenshot: file });
            }
            if (v.error)
                pages.push({ pass: v.pass, persona: v.persona, device: v.formFactor ?? 'desktop', error: v.error });
        }
        return { status: review.status, reason: review.reason, findings: review.findings, pages };
    }));
    server.registerTool('openbase_test_results', {
        description: 'Result and log of a test run (default: the most recent one). Shows whether a run is still queued or running on OpenBase.one without starting a new one.',
        inputSchema: { testRunId: z.string().uuid().optional(), tailLines: z.number().int().min(10).max(2000).optional(), dir: dirInput },
    }, ({ testRunId, tailLines, dir }) => guarded(async () => {
        const { project, api } = appContext(dir);
        const id = testRunId ?? (await api.app(project.app)).testRuns[0]?.id;
        if (!id)
            throw new Error('No test runs yet.');
        return testResultsOf(api, id, tailLines ?? 200);
    }));
    server.registerTool('openbase_reference', {
        description: 'Reference catalogs of established business software, as schema facts with source links: models, fields with German labels, states and the methods that change them, validation rules with their messages, permissions per group, record rules and default data. Each model view says how its fields map onto OpenBase.one field types and lists the essential facts an app cites in reference.json. Without arguments it lists sources and modules; with query it searches models; with model it returns one model.',
        inputSchema: {
            source: z.string().optional().describe('Reference source: odoo-18.0 (HR, default), odoo-18.0-crm (sales pipeline, UTM, mass mailing, blacklist, lead mining), frappe-crm (leads, deals, SLAs, enrichment runs) or erpnext (finance: accounts, selling, buying, regional, e-invoicing)'),
            query: z.string().min(2).max(200).optional().describe('Words to search for in model names, descriptions and field labels'),
            model: z.string().max(100).optional().describe('Technical model name from a search result'),
            dir: dirInput,
        },
    }, ({ source, query, model, dir }) => guarded(async () => {
        const api = new ApiClient(workspaceCredentials(dir));
        const src = source ?? 'odoo-18.0';
        if (model)
            return api.referenceModel(src, model);
        if (query)
            return api.searchReference(src, query);
        return api.references();
    }));
    server.registerTool('openbase_store', {
        description: 'Ready-made App Store apps this workspace can install that match the words or meaning, with their ids, what data each shares (contracts it holds, defines or asks for), whether it is installed here, any bundles containing matches, and its store page; related results (match "meaning") matched by meaning, so check they fit.',
        inputSchema: {
            query: z.string().trim().min(2).max(200).describe('Words describing the app or need to search in the App Store'),
            dir: dirInput,
        },
    }, ({ query, dir }) => guarded(async () => new ApiClient(workspaceCredentials(dir)).store(query)));
    server.registerTool('openbase_install', {
        description: 'Installs an App Store app or bundle in the workspace for the person, and pins it in their dock. Call it only after the person chose to install it. ' +
            'Only an admin installs, with a key that holds the publish right; in a build turn the person allows it when asked. ' +
            'When the person is not an admin, it asks the workspace\'s admins to install it instead (once a day per app) and says so: outcome "requested".',
        inputSchema: {
            id: z.string().uuid().describe('The id of the app or bundle in the App Store search result'),
            kind: z.enum(['app', 'bundle']).default('app'),
            dir: dirInput,
        },
    }, ({ id, kind, dir }) => guarded(async () => new ApiClient(workspaceCredentials(dir)).storeInstall({ kind, id })));
    server.registerTool('openbase_contracts', {
        description: 'Shared contracts this workspace can use before an app keeps its own copy of shared data: built-in formats, contracts other apps published, and definitions of the workspace not published yet. Each hit says whether it is official, which apps of the workspace hold it ("held here by …"), or which store app offers it when nothing here holds it, with its fields, actions, states and events. Ask for one an app needs (formats: { asks }) instead of copying the data; hold one when the app keeps such records for others. With query it searches words in keys, labels, field and action names; with key it returns the full definition; with pull it writes openbase.contracts.d.ts with the types of every contract the app defines, holds or asks for.',
        inputSchema: {
            query: z.string().max(200).optional().describe('Words to find, e.g. "employee leave" or a field name'),
            key: z.string().max(90).optional().describe('One contract key from a result, e.g. employee@1 or acme/ticket@1'),
            pull: z.boolean().optional().describe('Write openbase.contracts.d.ts into the app'),
            dir: dirInput,
        },
    }, ({ query, key, pull, dir }) => guarded(async () => {
        if (pull) {
            const { project, api } = appContext(dir);
            return writeContractTypes(api, project.root);
        }
        const api = new ApiClient(workspaceCredentials(dir));
        if (key)
            return api.contract(key);
        return api.contracts(query);
    }));
    server.registerTool('openbase_design', {
        description: 'Reviews the design of this app before code is written. Submit the draft data model (collections, roles, actions in the defineApp shape), the reference models it implements, domain rules with what enforces each, Given/When/Then scenarios and the domain expert\'s answers. Returns blocking findings on the model, open questions only the domain expert can answer (derived from the reference), what to do next, and writes design.json and domain.md into the repository. Without a design it resubmits design.json. Publishing requires the latest design to be confirmed and its scenarios proven by tests.',
        inputSchema: {
            design: z
                .object({
                summary: z.string(),
                collections: z.record(z.unknown()),
                roles: z.record(z.unknown()).optional(),
                actions: z.record(z.object({ effect: z.enum(['read', 'write']), description: z.string() })).optional(),
                reference: z.object({ source: z.string(), models: z.record(z.union([z.string(), z.object({ omit: z.string() })])) }).optional(),
                rules: z
                    .array(z.object({
                    id: z.string(),
                    text: z.string(),
                    settles: z.array(z.string()).optional(),
                    enforcedBy: z
                        .array(z.string())
                        .optional()
                        .describe('what makes the rule hold for every client: an action, collection.transition, collection.field, collection.unique or collection.unique(field,field) for a declared key, collection.access / .lifecycle / .journal / .writes, or pages when the design says pages: true'),
                }))
                    .optional(),
                scenarios: z
                    .array(z.object({
                    id: z.string(),
                    rule: z.string().optional(),
                    covers: z.array(z.string()).optional().describe('action names, collection.transition, or pages for a step that reads a server-rendered page'),
                    expect: z.enum(['allowed', 'refused']).optional(),
                    given: z.string(),
                    when: z.string(),
                    then: z.string(),
                }))
                    .optional(),
                answers: z.record(z.string()).optional(),
                confirmed: z.boolean().optional(),
                pages: z.boolean().optional().describe('true when the backend renders pages for readers without the shell (definePages); rules and scenarios may then name pages'),
                contracts: z
                    .object({
                    holds: z.record(z.object({ collection: z.string(), consumer: z.string() })).optional(),
                    asks: z.record(z.object({ for: z.string() })).optional(),
                    keeps: z.record(z.string()).optional(),
                })
                    .optional()
                    .describe('Shared data. Keeping data to the app is the default. holds: contract key -> the collection that keeps it for other apps and the consumer expected to use it; asks: contract key (from openbase_contracts) -> what the app reads it for, instead of keeping a copy; keeps: collection -> why it stays the app\'s own although it resembles a contract of the workspace or the store'),
            })
                .optional()
                .describe('The full design; omit to resubmit design.json'),
            dir: dirInput,
        },
    }, ({ design, dir }) => guarded(() => {
        const { project, api } = appContext(dir);
        const note = websiteNote(project, 'A design');
        if (note)
            return Promise.resolve({ note });
        // The design stores `pages` only when it is on; "false" is the same as not saying it.
        const normalized = design ? (design.pages ? { ...design, pages: true } : (({ pages: _pages, ...rest }) => rest)(design)) : design;
        return submitDesignFile(api, project.root, project.app, normalized);
    }));
    server.registerTool('openbase_request', {
        description: 'Sends a request to the publisher of an app or of the platform (ADR 0094), or replies to a publisher\'s question. Works with every key; a key that only uses apps sends bug and app only. Before sending, ask the person once, since a request to another publisher leaves the workspace; with a key that builds apps, also search the guide (openbase_guide with search) and try it in the sandbox first. ' +
            'Kinds: bug (the platform, the SDK, the CLI or an app does not do what it should; details: steps, expected, actual, errorId), docs (you could not find something; details: searched), ' +
            'os (a missing SDK or OS building block; details: worksToday = why today\'s SDK is not enough, limit = network_or_devices | background | shell_state | shared_truth | guarantee | unsure, block = the smallest block without a domain word; most limits are app work), app (a wish for an app; details: example). ' +
            'docs and os go to the platform; app names the app; bug either. No personal data: no real email addresses, phone numbers or IBANs; use made-up examples. To reply, pass number and reply only.',
        inputSchema: {
            kind: z.enum(REQUEST_KINDS).optional().describe('What it is about; leave out when replying'),
            app: z.string().trim().min(1).max(80).optional().describe('The app it is about, by slug in this workspace; for bug and app'),
            platform: z.boolean().optional().describe('true: it is about the platform; implied for docs and os'),
            title: z.string().trim().min(3).max(200).optional().describe('One line'),
            body: z.string().trim().min(1).max(8000).optional().describe('The request in a few sentences, in domain words'),
            details: z.record(z.unknown()).optional().describe('The fields of the kind, see above'),
            number: z.string().trim().max(20).optional().describe('REQ-142: the request to reply to'),
            reply: z.string().trim().min(1).max(8000).optional().describe('The answer to the publisher\'s question'),
            dir: dirInput,
        },
    }, ({ kind, app, platform, title, body, details, number, reply, dir }) => guarded(async () => {
        const project = findProject(folder(dir));
        const api = new ApiClient(loadCredentials(project));
        if (number || reply) {
            if (!number || !reply)
                throw new CliError('A reply needs number and reply');
            const view = await api.replyToRequest(parseRequestNumber(number), reply);
            return { request: requestLabel(view.number), status: view.status };
        }
        if (!kind || !title || !body)
            throw new CliError('A request needs kind, title and body');
        const k = kind;
        const target = requestTarget(k, { app, platform, projectApp: project?.kind === 'site' ? undefined : project?.app });
        const sdk = sdkVersionIn(project?.root ?? null);
        const sent = await api.sendRequest({ kind: k, target, title, body, details: details ?? {}, versions: { cli: ownVersion(), ...(sdk ? { sdk } : {}) } });
        return {
            request: requestLabel(sent.number),
            status: sent.status,
            ...(sent.origin === 'internal' ? { note: 'It stays in this workspace.' } : {}),
            next: 'openbase_requests with this number shows what the publisher answers; openbase_workspace reports answers when you start next time.',
        };
    }));
    server.registerTool('openbase_requests', {
        description: 'The workspace\'s requests to publishers and what they answered (ADR 0094); a key that only uses apps sees only the requests it sent. With number (REQ-142): that request with its history. A request that needs_info waits for a reply with openbase_request.',
        inputSchema: {
            number: z.string().trim().max(20).optional().describe('REQ-142: one request with its history'),
            status: z.enum(REQUEST_STATUSES).optional().describe('Only requests in this status'),
            dir: dirInput,
        },
    }, ({ number, status, dir }) => guarded(async () => {
        const api = new ApiClient(workspaceCredentials(dir));
        if (number)
            return api.getRequest(parseRequestNumber(number));
        const { requests } = await api.listRequests(status ? { status: status } : {});
        return {
            requests: requests.map((r) => ({
                request: requestLabel(r.number),
                status: r.status,
                kind: r.kind,
                about: r.target.kind === 'platform' ? 'platform' : r.target.slug,
                publisher: r.publisher,
                title: r.title,
                answer: latestAnswer(r),
            })),
        };
    }));
    server.registerTool('openbase_ai_models', {
        description: 'The AI model catalog app server code calls through ctx.ai: text, image, video and embedding models of OpenRouter and Higgsfield, each with its catalog id, features (reasoning, schema output, image input, frames, audio), allowed parameters (durations, resolutions, aspect ratios, image counts), list prices in USD and deprecation date. The app chooses the model and declares its id in models of defineApp. Optional for text: `roles` lists names such as openbase:fast that follow the platform\'s model for the role instead of a fixed id. Read openbase_guide("models") for how to call them.',
        inputSchema: {
            capability: z.enum(['text', 'image', 'video', 'embed']).optional(),
            query: z.string().max(100).optional().describe('Words that must appear in the id, name or description'),
            id: z.string().max(200).optional().describe('One catalog id; unknown ids return close matches'),
            dir: dirInput,
        },
    }, ({ capability, query, id, dir }) => guarded(async () => new ApiClient(workspaceCredentials(dir)).aiModels({ capability, q: query, id })));
    server.registerTool('openbase_guide', {
        description: 'Chapters on the OpenBase.one platform primitives and the rules the gates enforce. Without a topic it lists the topics; gate messages name the topic to read. `search` returns the sections of all chapters that mention its words: look there before concluding that the platform lacks something. Chapter "shell" says what the shell does by itself and what it cannot do yet.',
        inputSchema: { topic: z.string().max(40).optional(), search: z.string().max(200).optional(), dir: dirInput },
    }, ({ topic, search, dir }) => guarded(async () => {
        const api = new ApiClient(workspaceCredentials(dir));
        if (search)
            return (await api.searchGuide(search)).results;
        return topic ? api.guide(topic) : (await api.guideTopics()).topics;
    }));
    server.registerTool('openbase_try', {
        description: site
            ? 'Opens a ready build of the website (default: the latest preview build) for 30 minutes. Returns links that open it in a browser without signing in, so you can click through the pages.'
            : 'Starts a 30-minute sandbox of a ready build (default: the latest preview build) with the example records from seed.json and the five test people. Returns one link per person that opens the app in a browser without signing in, so you can click through it, change data and watch the UI react. Changes stay in the sandbox and are deleted when it expires.',
        inputSchema: {
            path: z.string().max(200).optional().describe('Page to open first, e.g. "/" (default)'),
            deploymentId: z.string().uuid().optional(),
            dir: dirInput,
        },
    }, ({ path, deploymentId, dir }) => guarded(async () => {
        const { project, api } = appContext(dir);
        const result = await api.sandbox(project.app, { deploymentId, path, records: seedRecords(project.root) });
        if (project.sandbox)
            return {
                ...result,
                note: PROJECT_DEMO_NOTE,
                next: 'Give the person a test link in this conversation with its expiry, explain the note in their language and suggest one change to try. Get explicit consent for this exact version before requesting a code.',
            };
        return {
            ...result,
            note: 'Each link is a credential for this sandbox only; do not share it outside this session.' + (result.links.visitor ? ' The visitor link needs no credential and shows the app as a visitor sees it.' : ''),
        };
    }));
    server.registerTool('openbase_assistant', {
        description: 'Sends a message to the person\'s assistant, working in a sandbox of a ready build as one of the test people, with the same prompt, tools and rules it has in the workspace. ' +
            'Returns its answer and every step it took (tool, arguments, result), how many of the app\'s tools it loaded and how many tool searches found nothing. ' +
            'A new conversation opens a sandbox with seed.json; continue: true sends the next message of the last one. ' +
            'Write the message as the person would, in their words, without tool or action names. The returned link opens the sandbox as that person to look at the result.',
        inputSchema: {
            message: z.string().min(1).max(20_000).describe('What the person says'),
            as: z.enum(['admin', 'manager', 'employee', 'colleague', 'member']).optional().describe('Test person (default admin); fixed for a conversation'),
            continue: z.boolean().optional().describe('Next message in the last conversation'),
            path: z.string().max(200).optional().describe('Page the person has open, e.g. "/" — leave out when they talk to the assistant from elsewhere'),
            allTools: z.boolean().optional().describe('Send all of the app\'s tools up front instead of loading them on demand as in a workspace with many apps'),
            deploymentId: z.string().uuid().optional(),
            dir: dirInput,
        },
    }, ({ message, as, continue: next, path, allTools, deploymentId, dir }) => guarded(async () => {
        const { project, api } = appContext(dir);
        const result = await askAssistant(api, project.root, project.app, { message, as, continue: next, path, allTools, deployment: deploymentId });
        return { ...result, note: 'The link is a credential for this sandbox only; do not share it outside this session.' };
    }));
    server.registerTool('openbase_preview_url', {
        description: site
            ? 'URLs of the latest preview build of this website. visitorPreview opens the preview in any browser without signing in, exactly as a visitor sees it.'
            : 'URLs of the latest preview build of this app. visitorPreview opens the preview in any browser without signing in, as a visitor sees it: ' +
                'the pages and the data and files the app opens to visitors (a public site, a portal). For a repository held by a record this is the only way to its preview. ' +
                'preview and live are for signed-in members inside OpenBase.one; public is the live address of an app that opens pages or data to visitors (no login; the visitor shell draws the pages of the app). To click through member screens yourself, use openbase_try.',
        inputSchema: {
            hours: z.number().int().min(1).max(720).optional().describe('How long visitorPreview stays valid, default 24'),
            dir: dirInput,
        },
    }, ({ hours, dir }) => guarded(async () => {
        const { project, api } = appContext(dir);
        if (project.sandbox)
            return { visitorPreview: null, note: 'This project only offers test-person links through openbase_try.' };
        const { app, deployments } = await api.app(project.app);
        const ready = deployments.find((d) => d.status === 'ready');
        const link = ready ? await api.previewLink(project.app, hours) : null;
        return {
            ...memberUrls(app.urls, { preview: Boolean(ready), live: Boolean(app.liveDeploymentId) }),
            visitorPreview: link ? { ...link, note: 'A credential for the preview; do not share it outside this session.' } : null,
            /** The live address of an app that opens pages or data to visitors: no login, the app's pages drawn for them. */
            public: publicUrl(app),
            latestReadyDeploymentId: ready?.id ?? null,
        };
    }));
    if (site) {
        for (const [name, tool] of tools)
            if (!SITE_TOOLS.has(name))
                tool.remove();
    }
    await server.connect(transport);
}
