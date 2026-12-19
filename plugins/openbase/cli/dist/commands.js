import { spawnSync } from 'node:child_process';
import { appendFileSync, closeSync, cpSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ApiClient, } from './api.js';
import { localManifest } from './bundle.js';
import { findProject, loadCredentials, movedOrigin, platformAddress, PROJECT_FILE, removeCredentials, requireProject, sandboxCredentials, saveCredentials, writeProject, } from './config.js';
import { c, CliError, printJson, sleep, statusColor } from './output.js';
import { parseRequestNumber, REQUEST_KINDS, REQUEST_STATUSES, requestLabel, requestTarget, sdkVersionIn } from './requests.js';
import { ownVersion } from './self-update.js';
const APP_SLUG = /^[a-z][a-z0-9-]{1,38}[a-z0-9]$/;
const CLI_ENTRY = fileURLToPath(new URL('./index.js', import.meta.url));
function client(creds) {
    return new ApiClient(creds);
}
export function projectContext() {
    const project = requireProject();
    const creds = loadCredentials(project);
    return { project, creds, api: client(creds) };
}
/** A free website has no data model or tests; `what` says so and returns true for the app-only commands to stop. */
function notForWebsites(project, what) {
    if (project.kind !== 'site')
        return false;
    console.log(c.dim(`${what} is for apps and is not needed for a website. The platform builds and hosts the files — ${c.cyan('openbase deploy')}, then ${c.cyan('openbase try')}.`));
    return true;
}
function git(cwd, args, opts = {}) {
    const r = spawnSync('git', args, { cwd, encoding: 'utf8', stdio: opts.quiet ? 'pipe' : ['ignore', 'pipe', 'inherit'] });
    if (r.error)
        throw new CliError('git is not installed or not on PATH');
    if (r.status !== 0)
        throw new CliError(`git ${args[0]} failed${r.stderr ? `:\n${r.stderr.trim()}` : ''}`);
    return (r.stdout ?? '').trim();
}
// ---------------------------------------------------------------------------
// login / logout / whoami
// ---------------------------------------------------------------------------
export async function login(opts) {
    const key = opts.key ?? process.env.OPENBASE_KEY;
    if (!key)
        throw new CliError('Usage: openbase login --key <builder key> [--url <platform url>]');
    const api = client({ url: platformAddress(opts.url ?? process.env.OPENBASE_URL ?? findProject()?.platform ?? 'http://localhost:4500'), key });
    const me = await api.whoami();
    const url = api.baseUrl;
    const path = saveCredentials({ url, key, tenantSlug: me.tenant.slug });
    console.log(`Logged in to ${c.bold(me.tenant.name)} (${me.tenant.slug}) at ${url}`);
    console.log(c.dim(`scopes: ${me.scopes.join(', ')}${me.appId ? ' · bound to one app' : ''} · saved to ${path}`));
}
export function logout() {
    removeCredentials();
    console.log('Logged out.');
}
export async function whoami(opts) {
    const project = findProject();
    const me = await client(loadCredentials(project)).whoami();
    if (opts.json)
        return printJson(me);
    console.log(`${c.bold(me.tenant.name)} (${me.tenant.slug})`);
    console.log(`scopes   ${me.scopes.join(', ')}`);
    console.log(`platform ${me.urls.platform}`);
    console.log(`web      ${me.urls.web}`);
    if (project)
        console.log(`app      ${project.app}`);
}
/** The actions of the apps the key uses (apps:use); `--json` prints them with their inputs. */
export async function actions(opts) {
    const { tools } = await client(loadCredentials(findProject())).actions();
    if (opts.json)
        return printJson(tools);
    for (const t of tools)
        console.log(`${c.bold(t.name)}${t.annotations.readOnlyHint ? '' : ' (changes data)'}\n  ${t.description.split('\n')[0]}`);
    if (!tools.length)
        console.log('No actions: the key uses no apps, or they describe none.');
}
/** Runs one action of an app the key uses, with its input as JSON (inline or `--file`). */
export async function run(name, input, opts) {
    if (!name)
        throw new CliError('Usage: openbase run <action> [input-json | --file input.json]');
    const text = opts.file ? readFileSync(resolve(opts.file), 'utf8') : input ?? '{}';
    let args;
    try {
        args = JSON.parse(text);
    }
    catch {
        throw new CliError('The input must be a JSON object');
    }
    if (!args || typeof args !== 'object' || Array.isArray(args))
        throw new CliError('The input must be a JSON object');
    const { result } = await client(loadCredentials(findProject())).runAction(name, args);
    printJson(result.structuredContent.result);
    if (result.isError)
        process.exitCode = 1;
}
/** Reference catalogs: list sources, search models, or show one model with its essential facts. */
export async function reference(words, opts) {
    const api = client(loadCredentials(findProject()));
    const source = opts.source ?? 'odoo-18.0';
    if (opts.model)
        return printJson(await api.referenceModel(source, opts.model));
    if (words.length)
        return printJson(await api.searchReference(source, words.join(' ')));
    return printJson(await api.references());
}
function formatContractList(list) {
    return list.map((k) => (k.label && k.label !== k.key ? `${k.key} (${k.label})` : k.key)).join(', ');
}
export function formatStoreResults(result) {
    if (!result.storeEnabled)
        return c.dim('The App Store is switched off for this workspace.');
    if (!result.items.length && !result.bundles.length) {
        return c.dim('No matching App Store apps for this workspace. Try other words if one may exist under another name.');
    }
    const blocks = [];
    for (const app of result.items) {
        const badges = [
            app.official ? 'official' : '',
            app.experimental ? 'experimental' : '',
            app.installed ? 'installed' : '',
            app.match === 'meaning' ? 'related' : '',
        ].filter(Boolean);
        const lines = [`${c.bold(app.name)}${badges.length ? ` ${c.dim(`[${badges.join(', ')}]`)}` : ''}`];
        if (app.subtitle?.trim())
            lines.push(`  ${app.subtitle.trim()}`);
        const shared = [];
        if (app.contracts.holds.length)
            shared.push(`holds ${formatContractList(app.contracts.holds)}`);
        const heldKeys = new Set(app.contracts.holds.map((k) => k.key));
        const extraDefines = app.contracts.defines.filter((k) => !heldKeys.has(k.key));
        if (extraDefines.length)
            shared.push(`defines ${formatContractList(extraDefines)}`);
        if (app.contracts.asks.length)
            shared.push(`asks ${formatContractList(app.contracts.asks)}`);
        if (shared.length)
            lines.push(c.dim(`  shared data: ${shared.join('; ')}`));
        lines.push(`  ${c.dim(app.url)}`);
        if (!app.installed)
            lines.push(c.dim(`  install: openbase install ${app.id}`));
        blocks.push(lines.join('\n'));
    }
    if (result.bundles.length) {
        const bundleLines = [c.bold('Bundles')];
        for (const b of result.bundles) {
            const marker = b.match === 'meaning' ? ` ${c.dim('[related]')}` : '';
            bundleLines.push(`${c.bold(b.name)}${marker}${b.apps.length ? c.dim(` (${b.apps.join(', ')})`) : ''}`);
            bundleLines.push(`  ${c.dim(b.url)}`);
            bundleLines.push(c.dim(`  install: openbase install ${b.id} --bundle`));
        }
        blocks.push(bundleLines.join('\n'));
    }
    blocks.push(c.dim('Ask the person before installing. An admin installs; for anyone else, install asks the workspace\'s admins.'));
    return blocks.join('\n\n');
}
/** Ready-made App Store apps this workspace can install that match the words. */
export async function store(words, opts) {
    const query = words.join(' ').trim();
    if (query.length < 2)
        throw new CliError('Usage: openbase store <words…> [--json]  (at least 2 characters)');
    const result = await client(loadCredentials(findProject())).store(query);
    if (opts.json)
        return printJson(result);
    console.log(formatStoreResults(result));
}
export function formatStoreInstall(result) {
    if (result.outcome === 'requested') {
        if (result.already)
            return `The workspace's admins were already asked to install ${result.name} today.`;
        return result.notified
            ? `Only an admin installs. ${result.notified === 1 ? 'The admin was' : `${result.notified} admins were`} asked to install ${result.name}.`
            : `Only an admin installs, and no admin could be asked. The person asks one to install ${result.name}.`;
    }
    const lines = result.installed.map((a) => `${c.bold(a.name)} installed (${a.slug})`);
    if (result.skipped)
        lines.push(c.dim(`${result.skipped} already installed`));
    for (const f of result.failed)
        lines.push(`${f.name ?? 'An app'} not installed (${f.code})`);
    return lines.join('\n') || `${result.name}: nothing new to install.`;
}
/** Installs an App Store app or bundle for the key's person; someone who is not an admin asks the admins instead. */
export async function install(id, opts) {
    if (!id)
        throw new CliError('Usage: openbase install <id> [--bundle] [--no-pin] [--json]  (the id from openbase store)');
    const result = await client(loadCredentials(findProject())).storeInstall({ kind: opts.bundle ? 'bundle' : 'app', id, pin: opts.pin === false ? 'none' : 'me' });
    if (opts.json)
        return printJson(result);
    console.log(formatStoreInstall(result));
}
/** Shared contracts the workspace can use, best first; `--key` shows one with its definition. */
export async function contracts(words, opts) {
    const api = client(loadCredentials(findProject()));
    if (opts.key)
        return printJson(await api.contract(opts.key));
    const { items } = await api.contracts(words.join(' ') || undefined);
    if (opts.json)
        return printJson(items);
    if (!items.length)
        console.log(c.dim('No contract matches. Keep the data in your own collections, or define a contract with a consumer in sight.'));
    for (const h of items) {
        const where = h.heldHere.length ? `held here by ${h.heldHere.join(', ')}` : h.offeredInStore ? `offered by ${h.offeredInStore.name} in the store` : 'no holder here';
        const from = h.official ? 'official' : h.publisher.workspace ? `by ${h.publisher.workspace}` : '';
        console.log(`${c.bold(h.key)} ${h.label.en ?? ''} ${c.dim([from, h.published ? '' : 'not published', where].filter(Boolean).join(' · '))}`);
        console.log(c.dim(`  fields: ${Object.entries(h.fields).map(([n, t]) => `${n} ${t}`).join(', ')}${h.events.length ? `; events: ${h.events.join(', ')}` : ''}`));
    }
}
export const CONTRACT_TYPES_FILE = 'openbase.contracts.d.ts';
/**
 * Writes the TypeScript of every contract the app defines, holds or asks for
 * into openbase.contracts.d.ts, from the app's own manifest and the
 * workspace's registry. Built-in formats are typed by the SDK.
 */
export async function writeContractTypes(api, root) {
    const manifest = (await localManifest(root));
    const f = manifest.formats ?? {};
    const keys = [...new Set([...Object.keys(f.defines ?? {}), ...Object.keys(f.holds ?? {}), ...(f.asks ?? [])])];
    const { source, builtIn, missing } = await api.contractTypes(keys, f.defines);
    const file = join(root, CONTRACT_TYPES_FILE);
    writeFileSync(file, source);
    return { file, keys, builtIn, missing };
}
export async function pullContracts() {
    const project = requireProject();
    const out = await writeContractTypes(client(loadCredentials(project)), project.root);
    console.log(`${c.bold(relative(process.cwd(), out.file) || out.file)}: ${out.keys.length - out.builtIn.length - out.missing.length} contract(s)`);
    if (out.builtIn.length)
        console.log(c.dim(`  built in, typed by the SDK: ${out.builtIn.join(', ')}`));
    if (out.missing.length)
        console.log(c.red(`  not found in this workspace: ${out.missing.join(', ')}`));
}
const PRICE_UNITS = [['inputPerMTok', 'in/M tok'], ['outputPerMTok', 'out/M tok'], ['perImage', '/image'], ['perSecond', '/s'], ['perRequest', '/call']];
/** The AI models apps may call (`ctx.ai`); `--json` prints them whole. */
export async function aiModels(words, opts) {
    const api = client(loadCredentials(findProject()));
    const { items, roles = [] } = await api.aiModels({ capability: opts.capability, q: words.join(' ') || undefined, id: opts.id });
    if (opts.json || opts.id)
        return printJson(items);
    if (!items.length)
        console.log(c.dim('No model matches.'));
    for (const m of items) {
        const price = PRICE_UNITS.filter(([k]) => m.pricing[k] !== undefined).map(([k, unit]) => `$${m.pricing[k]}${unit}`).join(' ');
        const flags = [m.status === 'deprecated' ? c.red(`deprecated ${m.deprecatedAt?.slice(0, 10) ?? ''}`) : '', m.regions.includes('eu') ? 'EU' : '', ...Object.keys(m.features).filter((f) => m.features[f])].filter(Boolean).join(', ');
        console.log(`${c.bold(m.id)} ${c.dim(m.capability)} ${price}${flags ? c.dim(` · ${flags}`) : ''}`);
    }
    if (roles.length && !words.length) {
        console.log(c.dim("\nOptional for text: a role instead of an id follows the platform's model for it."));
        for (const r of roles)
            console.log(`${c.bold(r.name)} ${c.dim(`today ${r.model}`)}`);
    }
}
/** Guide chapters on the platform primitives; without a topic lists them, with `search` finds the sections that mention it. */
export async function guide(topic, search) {
    const api = client(loadCredentials(findProject()));
    if (search) {
        const { results } = await api.searchGuide(search);
        if (!results.length)
            console.log(c.dim(`Nothing in the guide mentions "${search}".`));
        for (const r of results)
            console.log(`${c.bold(`${r.topic} › ${r.section}`)}\n${r.text}\n`);
        return;
    }
    if (!topic) {
        const { topics } = await api.guideTopics();
        for (const [t, summary] of Object.entries(topics))
            console.log(`${c.bold(t.padEnd(14))} ${summary}`);
        return;
    }
    console.log(await api.guide(topic));
}
export const DESIGN_FILE = 'design.json';
export const DOMAIN_FILE = 'domain.md';
/**
 * Submits design.json (or the given design, which is saved to design.json
 * first) and writes the platform's domain.md next to it.
 */
export async function submitDesignFile(api, root, slug, design) {
    const path = join(root, DESIGN_FILE);
    if (design !== undefined)
        writeFileSync(path, `${JSON.stringify(design, null, 2)}\n`);
    if (!existsSync(path))
        throw new CliError(`${DESIGN_FILE} not found; write the design first (see openbase guide acceptance)`);
    let body;
    try {
        body = JSON.parse(readFileSync(path, 'utf8'));
    }
    catch {
        throw new CliError(`${DESIGN_FILE} is not valid JSON`);
    }
    const result = await api.submitDesign(slug, body);
    writeFileSync(join(root, DOMAIN_FILE), result.domainMd);
    return result;
}
export async function design(opts) {
    const { project, api } = projectContext();
    if (notForWebsites(project, 'A design'))
        return;
    const result = opts.show ? (await api.latestDesign(project.app)).result : await submitDesignFile(api, project.root, project.app);
    if (opts.json)
        return printJson(result);
    const color = result.status === 'confirmed' ? c.green : result.status === 'ready' ? c.yellow : c.red;
    console.log(`${c.bold(`design v${result.version}`)}  ${color(result.status)}`);
    for (const f of result.findings)
        console.log(`  ${f.level === 'block' ? c.red('block') : c.dim('hint ')} ${f.topic}: ${f.text}`);
    const open = result.questions.filter((q) => !q.answer);
    if (open.length) {
        console.log(c.bold(`\nQuestions for the domain expert (${open.length})`));
        for (const q of open)
            console.log(`  ${c.bold(q.id)}\n    ${q.text}`);
    }
    console.log(c.bold('\nNext'));
    for (const n of result.next)
        console.log(`  - ${n}`);
    if (!opts.show)
        console.log(c.dim(`\n${DOMAIN_FILE} written`));
}
// ---------------------------------------------------------------------------
// create / clone
// ---------------------------------------------------------------------------
function templateDir(kind = 'app') {
    const here = dirname(CLI_ENTRY);
    const folder = kind === 'site' ? 'site-template' : 'template';
    const marker = kind === 'site' ? 'openbase.site.json' : 'openbase.app.ts';
    const candidates = [join(here, '..', folder), join(here, '..', '..', 'app-template', folder)];
    const dir = candidates.find((d) => existsSync(join(d, marker)));
    if (!dir)
        throw new CliError(`${kind === 'site' ? 'Website' : 'App'} template not found in the CLI package`);
    return dir;
}
async function resolveTarball(platform, name) {
    const res = await fetch(`${platform}/sdk/${name}.tgz`, { redirect: 'manual' }).catch(() => null);
    const location = res?.headers.get('location');
    if (!location)
        throw new CliError(`The platform does not serve @openbase/${name} yet (${platform}/sdk/${name}.tgz)`);
    return new URL(location, platform).toString();
}
function walkFiles(dir) {
    return readdirSync(dir).flatMap((name) => {
        const p = join(dir, name);
        return statSync(p).isDirectory() ? walkFiles(p) : [p];
    });
}
/**
 * The platform may serve git under another address than the one the key was
 * stored for; the helper answers for that origin too, and only for it.
 */
function credentialHelpers(creds, gitUrl, entry) {
    const login = new URL(creds.url).origin;
    const sandbox = creds.sandbox ? `OPENBASE_GIT_SANDBOX='${creds.sandbox}' ` : '';
    const helper = `${sandbox}'${process.execPath}' '${entry}' git-credential`;
    const out = [[login, `!${helper}`]];
    const remote = new URL(gitUrl);
    if (remote.origin !== login && remote.protocol === 'https:') {
        out.push([remote.origin, `!OPENBASE_GIT_ORIGIN='${remote.origin}' ${helper}`]);
    }
    return out;
}
function configureGitRemote(root, creds, gitUrl) {
    const localCli = join(root, 'node_modules', '@openbase', 'cli', 'dist', 'index.js');
    const entry = existsSync(localCli) ? localCli : CLI_ENTRY;
    for (const [origin, helper] of credentialHelpers(creds, gitUrl, entry)) {
        git(root, ['config', `credential.${origin}.helper`, ''], { quiet: true });
        git(root, ['config', '--add', `credential.${origin}.helper`, helper], { quiet: true });
    }
    const remotes = git(root, ['remote'], { quiet: true }).split('\n');
    git(root, remotes.includes('openbase') ? ['remote', 'set-url', 'openbase', gitUrl] : ['remote', 'add', 'openbase', gitUrl], { quiet: true });
}
const CONSOLE = { log: (line) => console.log(line), quiet: false };
// Windows cannot spawn npm.cmd directly. Use the npm bundled with the running Node,
// including when OpenBuild lives under a path with spaces.
export function npmInstallCommand(platform, node) {
    const args = ['install', '--prefer-offline', '--no-audit', '--no-fund'];
    if (platform !== 'win32')
        return ['npm', args];
    const npm = win32.join(win32.dirname(node), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    return [node, [npm, ...args]];
}
function npmInstall(root, out) {
    out.log('Installing dependencies…');
    const [command, args] = npmInstallCommand(process.platform, process.execPath);
    const r = spawnSync(command, args, {
        cwd: root,
        stdio: out.quiet ? ['ignore', 'ignore', 'pipe'] : 'inherit',
        encoding: 'utf8',
    });
    if (r.error) {
        const code = 'code' in r.error && typeof r.error.code === 'string' ? r.error.code : 'unknown error';
        throw new CliError(`npm install failed to start (${code})`);
    }
    if (r.status !== 0)
        throw new CliError(`npm install failed${r.stderr ? `:\n${r.stderr.trim().slice(-2000)}` : ''}`);
}
export function assertAppSlug(slug) {
    if (!slug || !APP_SLUG.test(slug) || slug.includes('--')) {
        throw new CliError('An app slug has 3-40 characters: lowercase letters, digits and single hyphens');
    }
}
export function emptyAppFolder(dir) {
    const root = resolve(dir);
    if (existsSync(root) && readdirSync(root).length)
        throw new CliError(`${root} exists and is not empty`);
    return root;
}
/** The OpenBase.one template in `root`, filled in for the app `slug`. A free website gets the website starter and none of the SDK wiring. */
async function scaffoldTemplate(root, creds, app) {
    const kind = app.kind === 'site' ? 'site' : 'app';
    const replacements = { __APP_SLUG__: app.slug, __APP_NAME__: app.name };
    if (kind === 'app') {
        const [sdkUrl, cliUrl] = await Promise.all([resolveTarball(creds.url, 'app-sdk'), resolveTarball(creds.url, 'cli')]);
        replacements.__SDK_URL__ = sdkUrl;
        replacements.__CLI_URL__ = cliUrl;
    }
    cpSync(templateDir(kind), root, { recursive: true });
    renameSync(join(root, '_gitignore'), join(root, '.gitignore'));
    if (existsSync(join(root, '_npmrc')))
        renameSync(join(root, '_npmrc'), join(root, '.npmrc'));
    for (const file of walkFiles(root)) {
        const text = readFileSync(file, 'utf8');
        const next = text.replace(/__APP_SLUG__|__APP_NAME__|__SDK_URL__|__CLI_URL__/g, (m) => replacements[m] ?? m);
        if (next !== text)
            writeFileSync(file, next);
    }
    writeProject(root, { app: app.slug, tenant: app.tenant, platform: creds.url, sandbox: creds.sandbox, ...(kind === 'site' ? { kind: 'site' } : {}) });
}
function commitTemplate(root) {
    git(root, ['add', '-A']);
    const hasIdentity = spawnSync('git', ['config', 'user.email'], { cwd: root, encoding: 'utf8' }).stdout?.trim();
    const identity = hasIdentity ? [] : ['-c', 'user.name=OpenBase.one', '-c', 'user.email=apps@openbase.local'];
    git(root, [...identity, 'commit', '-q', '-m', 'Create app from the OpenBase.one template']);
}
/** Creates the app on the platform and its repository from the template in `root`. */
export async function createAppFolder(creds, slug, opts, out) {
    assertAppSlug(slug);
    const root = emptyAppFolder(opts.root);
    const api = client(creds);
    const me = await api.whoami();
    const name = opts.name ?? slug.replace(/-/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
    const { app } = await api.createApp({ slug, name, description: opts.description });
    out.log(`Created app ${app.name} in ${me.tenant.name}`);
    await scaffoldTemplate(root, creds, { slug, name, tenant: me.tenant.slug });
    git(root, ['init', '-q', '-b', 'main']);
    if (opts.install)
        npmInstall(root, out);
    configureGitRemote(root, creds, app.gitUrl);
    commitTemplate(root);
    return { root, app, tenant: me.tenant };
}
export async function create(slug, opts) {
    if (!slug)
        throw new CliError('Usage: openbase create <slug>  (3-40 chars: lowercase letters, digits, single hyphens)');
    const { root } = await createAppFolder(loadCredentials(), slug, { ...opts, root: opts.dir ?? slug }, CONSOLE);
    const dir = relative(process.cwd(), root) || '.';
    console.log(`
${c.green('Ready.')} Next steps:
  cd ${dir}
  ${opts.install ? '' : 'npm install\n  '}openbase dev              ${c.dim('# local app against preview data')}
  openbase deploy           ${c.dim('# git push + wait for build and checks')}
  openbase test             ${c.dim('# run tests/ against the preview build')}
  openbase publish          ${c.dim('# make it live for the workspace')}

Open the folder in Cursor or Codex and describe the app you want. AGENTS.md tells the agent how.`);
}
/** Checks out an existing app into `root`, with the git remote and credential helper set up. */
export async function cloneAppFolder(creds, slug, opts, out) {
    const { app } = await client(creds).app(slug);
    const root = resolve(opts.root);
    const helpers = credentialHelpers(creds, app.gitUrl, CLI_ENTRY).flatMap(([origin, helper]) => ['-c', `credential.${origin}.helper=`, '-c', `credential.${origin}.helper=${helper}`]);
    const r = spawnSync('git', [...helpers, 'clone', '-o', 'openbase', app.gitUrl, root], {
        stdio: out.quiet ? ['ignore', 'ignore', 'pipe'] : 'inherit',
        encoding: 'utf8',
    });
    if (r.status !== 0)
        throw new CliError(`git clone failed${r.stderr ? `:\n${r.stderr.trim()}` : ''}`);
    // A repository OpenBase.one created without code (one a record of another app holds) starts from the template.
    const empty = spawnSync('git', ['rev-parse', '--verify', '--quiet', 'HEAD'], { cwd: root, encoding: 'utf8' }).status !== 0;
    if (empty) {
        git(root, ['symbolic-ref', 'HEAD', 'refs/heads/main'], { quiet: true });
        const tenant = creds.sandbox ? creds.tenantSlug : (await client(creds).whoami()).tenant.slug;
        await scaffoldTemplate(root, creds, { slug: app.slug, name: app.name, tenant, kind: app.kind });
    }
    else if (app.kind !== 'site' && !existsSync(join(root, PROJECT_FILE))) {
        // A claimed snapshot deliberately omits the old project's identity. Bind the checkout locally.
        const tenant = (await client(creds).whoami()).tenant.slug;
        writeProject(root, { app: app.slug, tenant, platform: creds.url, sandbox: creds.sandbox }, 'wx');
        mkdirSync(join(root, '.git', 'info'), { recursive: true });
        appendFileSync(join(root, '.git', 'info', 'exclude'), `\n/${PROJECT_FILE}\n`);
    }
    // The remote first: a failed install must not leave a checkout that cannot push.
    configureGitRemote(root, creds, app.gitUrl);
    if (opts.install)
        npmInstall(root, out);
    if (empty)
        commitTemplate(root);
    return { root, app };
}
export async function clone(slug, opts) {
    if (!slug)
        throw new CliError('Usage: openbase clone <slug>');
    const { root, app } = await cloneAppFolder(loadCredentials(), slug, { root: opts.dir ?? slug, install: opts.install }, CONSOLE);
    console.log(`${c.green('Cloned')} ${app.name} into ${relative(process.cwd(), root)}`);
}
// ---------------------------------------------------------------------------
// git credential helper
// ---------------------------------------------------------------------------
export async function gitCredential(action) {
    if (action !== 'get')
        return;
    const chunks = [];
    for await (const chunk of process.stdin)
        chunks.push(chunk);
    const fields = Object.fromEntries(Buffer.concat(chunks)
        .toString('utf8')
        .split('\n')
        .map((l) => l.split('='))
        .filter(([k, v]) => k && v !== undefined));
    if (!fields.protocol || !fields.host)
        return;
    let creds;
    try {
        const id = process.env.OPENBASE_GIT_SANDBOX;
        creds = id ? sandboxCredentials(id) : loadCredentials(findProject());
    }
    catch {
        if (process.env.OPENBASE_GIT_SANDBOX)
            process.stdout.write('quit=1\n');
        return;
    }
    const asked = `${fields.protocol}://${fields.host}`;
    const login = new URL(creds.url).origin;
    // A push that started before the app moved still asks for the address the platform left.
    if (asked !== login && asked !== process.env.OPENBASE_GIT_ORIGIN && movedOrigin(asked) !== login)
        return;
    process.stdout.write(`username=openbase\npassword=${creds.key}\n`);
}
// ---------------------------------------------------------------------------
// status / deploy / logs
// ---------------------------------------------------------------------------
function shortSha(sha) {
    return sha.slice(0, 8);
}
function printChecks(dep) {
    for (const check of dep.checkReport?.checks ?? []) {
        if (check.status === 'pass')
            continue;
        console.log(`    ${statusColor(check.status)} ${check.label}`);
        for (const d of check.details ?? [])
            console.log(c.dim(`      ${d.split('\n').join('\n      ')}`));
    }
}
function printDeployment(dep, liveId) {
    const live = dep.id === liveId ? c.green(' LIVE') : '';
    console.log(`  ${shortSha(dep.commitSha)}  ${statusColor(dep.status).padEnd(16)} ${c.dim(dep.createdAt)}  ${c.dim(dep.id)}${live}`);
    if (dep.error)
        console.log(`    ${c.red(dep.error)}`);
    printChecks(dep);
}
function printTestRun(run) {
    const r = run.report;
    const counts = r?.total !== undefined ? ` (${r.passed ?? 0}/${r.total})` : '';
    console.log(`  ${statusColor(run.status)}${counts}  ${c.dim(run.id)}`);
    if (r?.reason)
        console.log(`    ${c.red(r.reason)}`);
    for (const f of r?.failures ?? []) {
        console.log(`    ${c.red('✗')} ${f.test}`);
        if (f.message)
            console.log(c.dim(`      ${f.message.split('\n').slice(0, 8).join('\n      ')}`));
    }
    const review = r?.review;
    if (review) {
        const tone = review.status === 'fail' || review.notRun === 'failed' ? c.red : review.status === 'pass' ? c.green : c.yellow;
        console.log(`  UI walkthrough: ${tone(review.status)}${review.reason ? c.dim(` (${review.reason})`) : ''} — look at it with ${c.cyan('openbase review')}`);
        for (const f of review.findings.filter((x) => x.level !== 'info').slice(0, 8)) {
            console.log(`    ${f.level === 'fail' ? c.red('✗') : c.yellow('!')} ${f.text}`);
        }
    }
}
export async function status(opts) {
    const { project, api } = projectContext();
    const detail = await api.app(project.app);
    if (opts.json)
        return printJson(detail);
    printStatus(detail, Boolean(project.sandbox));
}
export function printStatus(detail, temporary = false) {
    const { app, deployments, testRuns, publishGate } = detail;
    if (app.kind === 'site')
        return printSiteStatus(detail);
    console.log(`${c.bold(app.name)} (${app.slug})${app.liveDeploymentId ? c.green('  published') : c.yellow('  not published')}${app.archived ? c.red('  archived') : ''}`);
    if (!temporary) {
        console.log(`  preview  ${app.urls.shellPreview}  ${c.dim('(OpenBase.one login)')}`);
        console.log(`  live     ${app.urls.shellLive}  ${c.dim('(OpenBase.one login)')}`);
    }
    const publicLine = publicAddress(detail);
    if (publicLine)
        console.log(`  public   ${publicLine}`);
    console.log(`  try      ${c.cyan('openbase try')}  ${c.dim('(sandbox links, no sign-in)')}`);
    console.log(`  git      ${app.gitUrl}`);
    console.log(`\n${c.bold('Deployments')}`);
    if (!deployments.length)
        console.log(c.dim('  none yet — run `openbase deploy` (or `git push openbase main`)'));
    for (const dep of deployments.slice(0, 5))
        printDeployment(dep, app.liveDeploymentId);
    const latestRun = testRuns[0];
    console.log(`\n${c.bold('Latest test run')}`);
    if (latestRun)
        printTestRun(latestRun);
    else
        console.log(c.dim('  none yet — run `openbase test`'));
    if (temporary)
        return console.log(`\nTemporary project. Check expiry and claim eligibility with ${c.cyan('openbase sandbox status')}.`);
    console.log(`\n${c.bold('Publish gate')} ${publishGate.ok ? c.green('open') : c.yellow('closed')}`);
    for (const reason of publishGate.reasons)
        console.log(`  - ${reason}`);
    if (publishGate.changes?.length) {
        console.log(`\n${c.bold('Publishing changes live data')}`);
        for (const change of publishGate.changes)
            console.log(`  - ${change}`);
    }
    const store = detail.store;
    console.log(`\n${c.bold('App Store')} ${store?.listed ? c.green('listed') : store ? c.yellow('withdrawn') : c.dim('not listed')}`);
    if (store?.latestVersion)
        console.log(`  version  ${shortSha(store.latestVersion.commitSha)}${store.latestVersion.deploymentId === app.liveDeploymentId ? '' : c.yellow('  (behind live)')}  ${store.url}`);
    if (detail.storeContent?.reasons.length) {
        console.log(`  ${c.yellow('store page incomplete')} in the latest build:`);
        for (const r of detail.storeContent.reasons)
            console.log(`  - ${r}`);
    }
    else if (detail.storeContent)
        console.log(c.dim('  store page complete'));
}
/** A free website's status: addresses, builds and the publish gate, without the app-only sections (tests, design, App Store). */
function printSiteStatus(detail) {
    const { app, deployments, publishGate } = detail;
    console.log(`${c.bold(app.name)} (${app.slug})  ${c.dim('website')}${app.liveDeploymentId ? c.green('  published') : c.yellow('  not published')}${app.archived ? c.red('  archived') : ''}`);
    console.log(`  preview  ${app.urls.runtimePreview}`);
    console.log(`  live     ${app.urls.runtimeLive}${app.liveDeploymentId ? '' : c.dim('  (after openbase publish)')}`);
    console.log(`  try      ${c.cyan('openbase try')}  ${c.dim('(no sign-in)')}`);
    console.log(`  git      ${app.gitUrl}`);
    console.log(`\n${c.bold('Deployments')}`);
    if (!deployments.length)
        console.log(c.dim('  none yet — run `openbase deploy` (or `git push openbase main`)'));
    for (const dep of deployments.slice(0, 5))
        printDeployment(dep, app.liveDeploymentId);
    console.log(`\n${c.bold('Publish gate')} ${publishGate.ok ? c.green('open') : c.yellow('closed')}`);
    for (const reason of publishGate.reasons)
        console.log(`  - ${reason}`);
}
/** What a visitor gets at the public address: the app's pages drawn by the visitor shell, no login (see the visitors guide). */
export const PUBLIC_ADDRESS_NOTE = 'visitors, no login';
/** The live address visitors open, when the live build opens pages or data to them; the platform says so from the live build itself. */
export function publicUrl(app) {
    return app.urls.public ?? null;
}
/**
 * The line `status` prints: the public address of a live visitor-open app,
 * or, before the first publish, the address the latest ready build will get.
 */
export function publicAddress(detail) {
    const { app, deployments } = detail;
    const live = publicUrl(app);
    if (live)
        return `${live}  ${c.dim(`(${PUBLIC_ADDRESS_NOTE})`)}`;
    const latest = deployments.find((d) => d.status === 'ready');
    if (!app.liveDeploymentId && latest?.visitors)
        return `${app.urls.runtimeLive}  ${c.dim(`(${PUBLIC_ADDRESS_NOTE}; after openbase publish)`)}`;
    return null;
}
export const PREVIEW_LINK_MAX_HOURS = 720;
/** `--hours` as the platform takes it: whole hours from 1 to 720. */
export function previewLinkHours(value) {
    if (value === undefined)
        return undefined;
    const hours = /^\d+$/.test(value) ? Number(value) : NaN;
    if (!Number.isInteger(hours) || hours < 1 || hours > PREVIEW_LINK_MAX_HOURS)
        throw new CliError(`--hours takes whole hours from 1 to ${PREVIEW_LINK_MAX_HOURS}, not "${value}"`);
    return hours;
}
async function waitForDeployment(api, slug, sha, timeoutMs = 10 * 60_000) {
    const deadline = Date.now() + timeoutMs;
    let last = '';
    while (Date.now() < deadline) {
        const { deployments } = await api.app(slug);
        const dep = deployments.find((d) => d.commitSha === sha);
        if (dep && dep.status !== last) {
            last = dep.status;
            console.log(c.dim(`  ${shortSha(sha)} ${dep.status}`));
        }
        if (dep && (dep.status === 'ready' || dep.status === 'failed'))
            return dep;
        await sleep(1000);
    }
    throw new CliError(`Timed out waiting for the build of ${shortSha(sha)}`);
}
export async function deploy() {
    const { project, api } = projectContext();
    if (git(project.root, ['status', '--porcelain'], { quiet: true })) {
        console.log(c.yellow('Uncommitted changes are not deployed. Commit them first to include them.'));
    }
    const sha = git(project.root, ['rev-parse', 'HEAD'], { quiet: true });
    console.log(`Pushing ${shortSha(sha)} to openbase/main…`);
    const push = spawnSync('git', ['push', 'openbase', 'HEAD:main'], { cwd: project.root, stdio: 'inherit' });
    if (push.status !== 0)
        throw new CliError('git push failed');
    const dep = await waitForDeployment(api, project.app, sha);
    printDeployment(dep, null);
    if (dep.status !== 'ready') {
        console.log(`\nBuild failed. Details: ${c.cyan('openbase logs')}`);
        throw new CliError('', 1);
    }
    if (project.sandbox)
        return console.log(`\n${c.green('Build ready.')} Run ${c.cyan('openbase test')} and open a private demo with ${c.cyan('openbase try')}.`);
    const { app } = await api.app(project.app);
    console.log(`\n${c.green('Preview ready:')} ${app.urls.shellPreview} ${c.dim('(OpenBase.one login; to look at it yourself: openbase try)')}\nNext: ${c.cyan('openbase test')}`);
}
export async function logs(opts) {
    const { project, api } = projectContext();
    if (opts.test) {
        const id = opts.id ?? (await api.app(project.app)).testRuns[0]?.id;
        if (!id)
            throw new CliError('No test runs yet. Run `openbase test`.');
        const { testRun } = await api.testRun(id);
        if (testRun.status === 'queued' || testRun.status === 'running') {
            console.log(`Test run ${id} is still ${testRun.status} on OpenBase.one. The log will be available when it finishes.`);
            return;
        }
        process.stdout.write(await api.testRunLog(id));
        return;
    }
    const id = opts.id ?? (await api.app(project.app)).deployments[0]?.id;
    if (!id)
        throw new CliError('No deployments yet. Run `openbase deploy`.');
    process.stdout.write(await api.deploymentLog(id));
}
/**
 * The UI walkthrough of a test run: what each test person sees on each page,
 * right after publish and after the tests, on a computer and on a phone, with
 * screenshots to look at.
 */
export async function review(opts) {
    const { project, api } = projectContext();
    if (notForWebsites(project, 'A UI walkthrough'))
        return;
    const id = opts.id ?? (await api.app(project.app)).testRuns[0]?.id;
    if (!id)
        throw new CliError('No test runs yet. Run `openbase test`.');
    const { testRun } = await api.testRun(id);
    if (testRun.status === 'queued' || testRun.status === 'running') {
        throw new CliError(`Test run ${testRun.id} is still ${testRun.status} on OpenBase.one. Wait for it to finish instead of starting another run.`);
    }
    const rv = testRun.report?.review;
    if (!rv)
        throw new CliError('This test run has no UI walkthrough. Run `openbase test` again.');
    if (opts.json)
        return printJson(rv);
    const out = resolve(project.root, opts.out ?? '.openbase/review');
    mkdirSync(out, { recursive: true });
    const md = [`# UI walkthrough ${testRun.id}`, '', `Status: ${rv.status}${rv.reason ? ` (${rv.reason})` : ''}`, ''];
    console.log(`${c.bold('UI walkthrough')} ${rv.status}${rv.reason ? c.dim(` (${rv.reason})`) : ''}`);
    for (const f of rv.findings) {
        const mark = f.level === 'fail' ? c.red('✗') : f.level === 'warn' ? c.yellow('!') : c.dim('·');
        console.log(`  ${mark} ${f.text}`);
        md.push(`- ${f.level}: ${f.text}`);
    }
    const sections = [
        ['start', undefined],
        ['after-tests', undefined],
        ['start', 'phone'],
        ['after-tests', 'phone'],
    ];
    for (const [pass, formFactor] of sections) {
        const visits = rv.visits.filter((v) => v.pass === pass && v.formFactor === formFactor);
        if (!visits.length)
            continue;
        const when = pass === 'start' ? 'Right after publish (no data, no role assignments)' : 'After the tests (their data and roles)';
        const heading = formFactor === 'phone' ? `On the phone, ${when.charAt(0).toLowerCase()}${when.slice(1)}` : when;
        console.log(`\n${c.bold(heading)}`);
        md.push('', `## ${heading}`);
        for (const v of visits) {
            md.push('', `### ${v.persona}`);
            if (v.error) {
                console.log(`  ${v.persona}: ${c.red(v.error)}`);
                md.push(`App did not load: ${v.error}`);
                continue;
            }
            for (const p of v.pages) {
                let file = '';
                if (p.shot) {
                    const name = p.shot.split('/').pop().replace(/\.jpg$/, '');
                    file = join(out, `${name}.jpg`);
                    writeFileSync(file, await api.reviewShot(testRun.id, name));
                }
                const notes = p.banners.map((b) => `${b.tone}: ${b.text}`).join(' | ');
                console.log(`  ${v.persona.padEnd(10)} ${p.path.padEnd(16)} ${String(p.controls).padStart(3)} controls  ${c.dim(file ? relative(process.cwd(), file) : '')}${notes ? `\n${' '.repeat(13)}${c.dim(notes)}` : ''}`);
                md.push(`- ${p.title} (${p.path}): ${p.controls} controls${notes ? `; ${notes}` : ''}${file ? `\n\n  ![${v.persona} ${p.path}](${relative(out, file)})` : ''}`);
            }
        }
    }
    writeFileSync(join(out, 'review.md'), md.join('\n') + '\n');
    console.log(`\nScreenshots and summary: ${c.cyan(relative(process.cwd(), join(out, 'review.md')))} — look at them as each person would, on the computer and on the phone.`);
}
// ---------------------------------------------------------------------------
// test / publish / rollback / seed
// ---------------------------------------------------------------------------
export async function waitForTestRun(api, id, timeoutMs = 15 * 60_000) {
    const deadline = Date.now() + timeoutMs;
    let lastStatus = 'queued';
    while (Date.now() < deadline) {
        const { testRun } = await api.testRun(id);
        lastStatus = testRun.status;
        if (testRun.status !== 'queued' && testRun.status !== 'running')
            return testRun;
        await sleep(2000);
    }
    throw new CliError(`Stopped waiting for test run ${id}. Its last status on OpenBase.one was ${lastStatus}. Stopping the wait does not cancel the run. Check \`openbase status\` or \`openbase logs --test --id ${id}\` before starting another run.`);
}
export async function test(opts) {
    const { project, api } = projectContext();
    if (notForWebsites(project, 'Tests'))
        return;
    const { testRun, reused } = await api.startTestRun(project.app, opts.deployment);
    if (!opts.wait) {
        if (opts.json)
            return printJson({ ...testRun, ...(reused ? { reused: true } : {}) });
        console.log(reused ? `Test run ${testRun.id} is already ${testRun.status} for deployment ${c.dim(testRun.deploymentId)}.` : `Test run ${testRun.id} queued.`);
        return;
    }
    if (!opts.json) {
        console.log(reused
            ? `Test run ${testRun.id} is already ${testRun.status} for deployment ${c.dim(testRun.deploymentId)}; waiting for it…`
            : `Running tests against deployment ${c.dim(testRun.deploymentId)} in a fresh test environment…`);
    }
    const run = await waitForTestRun(api, testRun.id);
    if (opts.json)
        printJson(run);
    else
        printTestRun(run);
    if (run.status !== 'passed') {
        if (!opts.json)
            console.log(`\nFull output: ${c.cyan('openbase logs --test')}`);
        throw new CliError('', 1);
    }
    if (!opts.json)
        console.log(`\n${c.green('Tests passed.')} Publish with ${c.cyan('openbase publish')}`);
}
export async function publish(opts) {
    if (opts.store && opts.workspaceOnly)
        throw new CliError('Choose --store or --workspace-only, not both');
    if (opts.hidden && opts.visible)
        throw new CliError('Choose --hidden or --visible, not both');
    if ((opts.hidden || opts.visible) && !opts.store)
        throw new CliError('--hidden and --visible go with --store');
    const { project, api } = projectContext();
    const { deployment, app, store } = await api.publish(project.app, {
        deploymentId: opts.deployment,
        store: opts.store ? true : opts.workspaceOnly ? false : undefined,
        hidden: opts.hidden ? true : opts.visible ? false : undefined,
        category: opts.category,
    });
    console.log(`${c.green('Published')} ${shortSha(deployment.commitSha)} — live for the workspace at ${app.urls.shellLive}`);
    if (deployment.visitors)
        console.log(`  public for visitors at ${app.urls.runtimeLive}  ${c.dim(`(${PUBLIC_ADDRESS_NOTE})`)}`);
    if (store?.listed && store.hidden)
        console.log(c.yellow(`App Store hidden: only this workspace has it; \`openbase publish --store --visible\` shows it to every workspace: ${store.url}`));
    else if (store?.listed && store.latestVersion?.deploymentId === deployment.id)
        console.log(`${c.green('App Store')} new version — installs with automatic updates get it now: ${store.url}`);
    else if (store?.listed)
        console.log(c.yellow(`App Store unchanged, still ${shortSha(store.latestVersion?.commitSha ?? '')}: ${store.url}`));
    else
        console.log(c.dim('  Not in the App Store; `openbase publish --store` lists it for every workspace.'));
}
export async function rollback() {
    const { project, api } = projectContext();
    const { deployment } = await api.rollback(project.app);
    console.log(`${c.green('Rolled back')} — live is now ${shortSha(deployment.commitSha)}`);
}
/**
 * Store bundles: one App Store page for several apps this workspace shares
 * there. `bundle.json` names the apps by slug and carries the store texts in
 * every supported language; the apps stay separate listings.
 */
export async function bundle(sub, arg, opts) {
    const api = client(loadCredentials(findProject()));
    if (sub === 'publish') {
        const path = resolve(arg ?? 'bundle.json');
        if (!existsSync(path))
            throw new CliError(`No ${relative(process.cwd(), path) || path}; see \`openbase guide store\` for bundle.json`);
        let def;
        try {
            def = JSON.parse(readFileSync(path, 'utf8'));
        }
        catch {
            throw new CliError(`${path} is not valid JSON`);
        }
        const { slug, ...rest } = def;
        if (typeof slug !== 'string' || !APP_SLUG.test(slug))
            throw new CliError('bundle.json needs a "slug": 3-40 chars, lowercase letters, digits, single hyphens');
        const { bundle: b } = await api.shareBundle(slug, rest);
        if (opts.json)
            return printJson(b);
        console.log(`${c.green('App Store')} bundle ${c.bold(b.name)} (${b.slug}) with ${b.apps} apps${b.official ? ' · official' : ''}`);
        return;
    }
    if (sub === 'withdraw') {
        if (!arg)
            throw new CliError('Usage: openbase bundle withdraw <slug>');
        await api.withdrawBundle(arg);
        console.log(`Withdrew bundle ${arg}; its apps stay in the App Store.`);
        return;
    }
    if (sub === 'list' || sub === undefined) {
        const { bundles } = await api.bundles();
        if (opts.json)
            return printJson(bundles);
        for (const b of bundles)
            console.log(`${c.bold(b.slug.padEnd(20))} ${b.name} · ${b.apps} apps${b.official ? ' · official' : ''}${b.withdrawn ? c.dim(' · withdrawn') : ''}`);
        if (!bundles.length)
            console.log('No bundles. `openbase bundle publish bundle.json` shares one.');
        return;
    }
    throw new CliError('Usage: openbase bundle [list | publish [bundle.json] | withdraw <slug>]');
}
export function seedRecords(root) {
    const path = join(root, 'seed.json');
    if (!existsSync(path))
        return [];
    try {
        return JSON.parse(readFileSync(path, 'utf8')).records ?? [];
    }
    catch {
        throw new CliError('seed.json is not valid JSON');
    }
}
export const PROJECT_DEMO_NOTE = 'Open the app in a browser without installing it or signing in. Try changes with fictional data only. They stay in the demo, separate from your workspace. ' +
    'Keep these links private: anyone with a link can use that test account. You can keep the tested app without its demo records.';
export async function tryApp(opts) {
    const { project, api } = projectContext();
    const result = await api.sandbox(project.app, { deploymentId: opts.deployment, path: opts.path, records: seedRecords(project.root) });
    if (opts.json)
        return printJson(project.sandbox ? { ...result, note: PROJECT_DEMO_NOTE } : result);
    const until = new Date(result.sandbox.expiresAt).toLocaleTimeString();
    if (project.sandbox)
        console.log(PROJECT_DEMO_NOTE);
    console.log(`${c.bold('Sandbox')} of ${shortSha(result.sandbox.commit)} with ${result.seeded} example records, open until ${until}:`);
    for (const [persona, url] of Object.entries(result.links)) {
        console.log(`  ${persona.padEnd(10)} ${url}${persona === 'visitor' ? `  ${c.dim(`(${PUBLIC_ADDRESS_NOTE})`)}` : ''}`);
    }
}
export async function inspectApp(opts) {
    const { project, api } = projectContext();
    const devices = opts.device === 'desktop' || opts.device === 'phone'
        ? [opts.device]
        : opts.device
            ? (() => {
                throw new CliError(`--device must be desktop or phone, got "${opts.device}"`);
            })()
            : undefined;
    const result = await api.inspect(project.app, {
        ...(opts.deployment ? { deploymentId: opts.deployment } : {}),
        ...(opts.as ? { as: opts.as } : {}),
        ...(opts.path ? { paths: [opts.path] } : {}),
        ...(devices ? { devices } : {}),
        records: seedRecords(project.root),
        screenshots: true,
    });
    const out = resolve(project.root, opts.out ?? '.openbase/inspect');
    let dirMade = false;
    const savedPages = result.pages.map((p, i) => {
        const { screenshot, ...rest } = p;
        let file = null;
        if (screenshot?.data) {
            if (!dirMade) {
                mkdirSync(out, { recursive: true });
                dirMade = true;
            }
            file = join(out, `${p.device}-${i}.jpg`);
            writeFileSync(file, Buffer.from(screenshot.data, 'base64'));
        }
        return { ...rest, ...(file ? { screenshot: file } : {}) };
    });
    if (opts.json)
        return printJson({ ...result, pages: savedPages });
    console.log(`${c.bold('Inspect')} ${shortSha(result.commit)} as ${result.persona}: ${result.status}${result.reason ? c.dim(` (${result.reason})`) : ''}`);
    for (const p of savedPages) {
        console.log(`  [${p.device}] ${p.path} — ${p.controls} controls${p.canvases.length ? `, ${p.canvases.length} canvas` : ''}${p.screenshot ? `  ${c.dim(p.screenshot)}` : ''}`);
        for (const cv of p.canvases) {
            const dim = `${Math.round(cv.width)}x${Math.round(cv.height)}`;
            console.log(`    canvas ${cv.entry ?? cv.title}: ${dim}${cv.error ? ` ${c.red(cv.error)}` : ''}`);
        }
        for (const e of p.errors)
            console.log(`    ${c.red('✗')} [${e.kind}] ${e.message}`);
    }
}
/**
 * The addresses of the app: the member ones (OpenBase.one login), a preview
 * link that opens the preview build as a visitor, and the public live address
 * of an app that opens pages or data to visitors. The CLI twin of the MCP
 * tool openbase_preview_url.
 */
export async function previewUrl(opts) {
    const hours = previewLinkHours(opts.hours);
    const { project, api } = projectContext();
    const detail = await api.app(project.app);
    const { app, deployments } = detail;
    const ready = deployments.find((d) => d.status === 'ready');
    const link = ready ? await api.previewLink(project.app, hours) : null;
    const publicLive = publicUrl(app);
    if (opts.json)
        return printJson({ preview: ready ? app.urls.shellPreview : null, live: app.liveDeploymentId ? app.urls.shellLive : null, visitorPreview: link, public: publicLive });
    console.log(`${c.bold(app.name)} (${app.slug})`);
    if (ready)
        console.log(`  preview         ${app.urls.shellPreview}  ${c.dim('(OpenBase.one login)')}`);
    else
        console.log(`  preview         ${c.dim('no ready build yet — openbase deploy')}`);
    if (app.liveDeploymentId)
        console.log(`  live            ${app.urls.shellLive}  ${c.dim('(OpenBase.one login)')}`);
    if (link) {
        console.log(`  visitor preview ${link.url}`);
        console.log(c.dim(`                  opens the preview as a visitor until ${new Date(link.expiresAt).toLocaleString()}; a credential, hand it to reviewers only`));
    }
    if (publicLive)
        console.log(`  public          ${publicLive}  ${c.dim(`(${PUBLIC_ADDRESS_NOTE})`)}`);
    else if (ready?.visitors && !app.liveDeploymentId)
        console.log(`  public          ${app.urls.runtimeLive}  ${c.dim(`(${PUBLIC_ADDRESS_NOTE}; after openbase publish)`)}`);
}
const conversationPath = (root) => join(root, '.openbase', 'assistant.json');
function lastConversation(root) {
    const path = conversationPath(root);
    if (!existsSync(path))
        return null;
    try {
        const saved = JSON.parse(readFileSync(path, 'utf8'));
        return new Date(saved.expiresAt).getTime() > Date.now() ? saved : null;
    }
    catch {
        return null;
    }
}
/**
 * One message to the person's assistant on a sandbox of the build. A new
 * conversation opens a sandbox with seed.json; `continue` sends the next
 * message in the last one (same sandbox, same person, the history so far).
 */
export async function askAssistant(api, root, app, opts, onStep) {
    const previous = opts.continue ? lastConversation(root) : null;
    if (opts.continue && !previous)
        throw new CliError('No conversation to continue (none yet, or its sandbox expired); ask without continue to start one');
    if (previous && opts.as && opts.as !== previous.as)
        throw new CliError(`The conversation is with ${previous.as}; start a new one to ask as ${opts.as}`);
    const result = await api.assistant(app, {
        message: opts.message,
        as: previous?.as ?? opts.as,
        ...(previous ? { sandboxId: previous.sandboxId, history: previous.history } : { deploymentId: opts.deployment, records: seedRecords(root) }),
        surface: opts.allTools ? 'auto' : 'deferred',
        ...(opts.path ? { path: opts.path } : {}),
        ...(opts.model ? { model: opts.model } : {}),
    }, onStep);
    const history = [...(previous?.history ?? []), { role: 'user', content: opts.message }, ...(result.answer ? [{ role: 'assistant', content: result.answer }] : [])];
    mkdirSync(join(root, '.openbase'), { recursive: true });
    const saved = { sandboxId: result.sandbox.id, as: result.as, expiresAt: result.sandbox.expiresAt, history: history.slice(-39) };
    writeFileSync(conversationPath(root), JSON.stringify(saved, null, 2) + '\n');
    return result;
}
function printStep(step) {
    const mark = step.status === 'done' ? c.green('✓') : step.status === 'waiting' ? c.yellow('…') : c.red('✗');
    const args = step.arguments.length > 160 ? `${step.arguments.slice(0, 160)}…` : step.arguments;
    console.log(`${mark} ${c.bold(step.tool)} ${c.dim(args)}`);
    if (step.status !== 'done')
        console.log(`  ${c.dim(step.result.slice(0, 400))}`);
}
export async function ask(opts) {
    const { project, api } = projectContext();
    if (!opts.message.trim())
        throw new CliError('Say what the person asks, e.g. openbase ask "…"');
    const result = await askAssistant(api, project.root, project.app, opts, opts.json ? undefined : printStep);
    if (opts.json)
        return printJson(result);
    console.log(`\n${result.answer || c.dim('(no answer)')}\n`);
    const t = result.tools;
    console.log(c.dim(`${result.steps.length} steps, ${result.rounds} rounds, ${result.model}; tools ${t.mode}: ${t.loaded.length} of ${t.available} loaded${t.emptySearches ? `, ${t.emptySearches} searches found nothing` : ''}${result.hitRoundLimit ? '; stopped at the round limit' : ''}`));
    console.log(c.dim(`As ${result.as} in sandbox ${result.sandbox.id} until ${new Date(result.sandbox.expiresAt).toLocaleTimeString()}: ${result.link}`));
    console.log(c.dim(`Next message: openbase ask --continue "…"`));
}
const MEDIA_TYPES = {
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml',
    '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg', '.pdf': 'application/pdf',
};
function checkSeedFiles(dir, file) {
    const uploads = new Map();
    for (const u of file.files ?? []) {
        if (typeof u.key !== 'string' || !/^[A-Za-z0-9_-]{1,60}$/.test(u.key) || u.key === '__proto__')
            throw new CliError(`Seed file key "${u.key}" may hold only letters, digits, - and _ (at most 60)`);
        if (typeof u.path !== 'string' || typeof u.collection !== 'string' || typeof u.field !== 'string')
            throw new CliError(`Seed file "${u.key}" needs a path, a collection and a field`);
        if (uploads.has(u.key))
            throw new CliError(`Seed file "${u.key}" is listed twice; give each file its own key`);
        uploads.set(u.key, u);
    }
    const root = realpathSync(dir);
    for (const u of uploads.values()) {
        if (!existsSync(resolve(dir, u.path)))
            throw new CliError(`Seed file "${u.key}": ${u.path} not found`);
        const inside = relative(root, realpathSync(resolve(dir, u.path)));
        if (!inside || inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside))
            throw new CliError(`Seed file "${u.key}": ${u.path} is outside the seed file's folder`);
    }
    const owners = new Map();
    for (const [i, r] of (file.records ?? []).entries()) {
        const label = `Seed record ${r.key ? `"${r.key}"` : `#${i + 1}`} (${r.collection})`;
        for (const [field, v] of Object.entries(r.data ?? {})) {
            if (typeof v !== 'string')
                continue;
            for (const [, key] of v.matchAll(/\$file:([A-Za-z0-9_-]{1,60})/g)) {
                const u = uploads.get(key);
                if (!u)
                    throw new CliError(`${label} refers to unknown file "${key}"`);
                if (u.collection !== r.collection)
                    throw new CliError(`${label} uses file "${key}", which goes to ${u.collection}; give it collection "${r.collection}"`);
                if (v === `$file:${key}` && u.field !== field)
                    throw new CliError(`${label} puts file "${key}" into ${field}, but it is uploaded for ${u.field}`);
                const owner = owners.get(key);
                if (owner && owner !== label)
                    throw new CliError(`${label} uses file "${key}", which ${owner} already uses; a file belongs to one record`);
                owners.set(key, label);
            }
        }
    }
}
async function uploadSeedFiles(api, app, dir, uploads, target) {
    const ids = {};
    for (const u of uploads) {
        const path = resolve(dir, u.path);
        const size = statSync(path).size;
        const contentType = u.contentType ?? MEDIA_TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream';
        const started = await api.startSeedUpload(app, { ...target, collection: u.collection, field: u.field, name: basename(path), contentType, size });
        const fd = openSync(path, 'r');
        try {
            for (let n = 0; n < started.parts; n++) {
                const part = Buffer.alloc(Math.min(started.partSize, size - n * started.partSize));
                if (readSync(fd, part, 0, part.length, n * started.partSize) !== part.length)
                    throw new CliError(`${u.path} changed while it was being uploaded; run the seed again`);
                await api.putSeedPart(app, started.file.id, n, { ...target, data: part.toString('base64') });
            }
        }
        finally {
            closeSync(fd);
        }
        ids[u.key] = (await api.completeSeedUpload(app, started.file.id, target)).id;
        console.log(`Uploaded ${u.path} (${(size / 1024 / 1024).toFixed(1)} MB) as "${u.key}".`);
    }
    return ids;
}
/**
 * Loads a seed file into the preview data, or with `live` into the live app
 * (a key with apps:publish): the scripted path for an import of existing
 * content. Live records follow the live build's manifest, so the local one
 * is not sent, and live data is never reset.
 */
export async function seed(opts) {
    const { project, api } = projectContext();
    if (opts.live && opts.reset)
        throw new CliError('--reset empties the preview data only; live data is never reset');
    const path = resolve(project.root, opts.file ?? 'seed.json');
    if (!existsSync(path))
        throw new CliError(`${relative(process.cwd(), path)} not found`);
    const file = JSON.parse(readFileSync(path, 'utf8'));
    const records = file.records ?? [];
    if (file.files)
        checkSeedFiles(dirname(path), file);
    if (opts.live) {
        const files = file.files ? await uploadSeedFiles(api, project.app, dirname(path), file.files, { env: 'live' }) : undefined;
        const r = await api.seed(project.app, { env: 'live', reset: false, files, records });
        console.log(`Live data: inserted ${r.inserted} records as you.`);
        return;
    }
    const manifest = await localManifest(project.root);
    const files = file.files ? await uploadSeedFiles(api, project.app, dirname(path), file.files, { manifest }) : undefined;
    const r = await api.seed(project.app, { reset: opts.reset, manifest, files, records });
    console.log(`Preview data: ${r.removed ? `removed ${r.removed}, ` : ''}inserted ${r.inserted} records.`);
}
/**
 * ADR 0094: `openbase request` sends a request to the publisher of the
 * platform or of an app, shows one (`openbase request REQ-142`) or replies to
 * the publisher's question (`--reply`). The file holds `body` and the fields
 * of the kind.
 */
export async function request(id, opts) {
    const project = findProject();
    const api = client(loadCredentials(project));
    if (id) {
        const number = parseRequestNumber(id);
        const view = opts.reply ? await api.replyToRequest(number, opts.reply) : await api.getRequest(number);
        if (opts.json)
            return printJson(view);
        return printRequest(view);
    }
    if (!opts.kind || !REQUEST_KINDS.includes(opts.kind))
        throw new CliError(`Name the kind: --kind ${REQUEST_KINDS.join('|')}`);
    const kind = opts.kind;
    if (!opts.title)
        throw new CliError('Give it a title: --title "..."');
    if (!opts.file)
        throw new CliError('Put body and the fields of the kind in a JSON file: --file request.json (openbase guide publisher)');
    const raw = JSON.parse(readFileSync(resolve(opts.file), 'utf8'));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        throw new CliError(`${opts.file} must hold a JSON object with body and the fields of the kind`);
    const { body, ...details } = raw;
    if (typeof body !== 'string')
        throw new CliError(`${opts.file} needs "body": the request in a few sentences`);
    const target = requestTarget(kind, { app: opts.app, platform: opts.platform, projectApp: project?.kind === 'site' ? undefined : project?.app });
    const sdk = sdkVersionIn(project?.root ?? null);
    const sent = await api.sendRequest({ kind, target, title: opts.title, body, details, versions: { cli: ownVersion(), ...(sdk ? { sdk } : {}) } });
    if (opts.json)
        return printJson(sent);
    console.log(`${c.bold(requestLabel(sent.number))}  ${sent.kind}  ${statusColor(sent.status)}${sent.origin === 'internal' ? c.dim('  (stays in this workspace)') : ''}`);
    console.log(c.dim(`openbase request ${requestLabel(sent.number)} shows what the publisher answers.`));
}
/** The workspace's requests to publishers, newest first. */
export async function requests(opts) {
    if (opts.status && !REQUEST_STATUSES.includes(opts.status))
        throw new CliError(`--status is one of ${REQUEST_STATUSES.join(', ')}`);
    const { requests: list } = await client(loadCredentials(findProject())).listRequests(opts.status ? { status: opts.status } : {});
    if (opts.json)
        return printJson(list);
    if (!list.length)
        return console.log('No requests yet. openbase guide publisher says how to send one.');
    for (const r of list) {
        const target = r.target.kind === 'platform' ? 'platform' : (r.target.slug ?? 'app');
        console.log(`${c.bold(requestLabel(r.number))}  ${statusColor(r.status)}  ${r.kind}  ${c.cyan(target)}  ${r.title}`);
    }
}
function printRequest(r) {
    const target = r.target.kind === 'platform' ? 'the platform' : (r.target.name ?? r.target.slug ?? 'an app');
    console.log(`${c.bold(requestLabel(r.number))}  ${statusColor(r.status)}  ${r.kind} about ${target}, to ${r.publisher}`);
    console.log(c.bold(r.title));
    console.log(r.body);
    if (r.duplicate)
        console.log(c.dim(`Same as ${requestLabel(r.duplicate.number)} (${r.duplicate.status})${r.duplicate.summary ? `: ${r.duplicate.summary}` : ''}`));
    if (r.link)
        console.log(c.cyan(r.link));
    for (const h of r.history) {
        const who = h.side === 'publisher' ? 'Publisher' : 'You';
        console.log(`${c.dim(h.at.slice(0, 16).replace('T', ' '))}  ${who}${h.status ? ` → ${h.status}` : ''}${h.text ? `: ${h.text}` : ''}${h.link ? ` ${h.link}` : ''}`);
    }
    if (r.status === 'needs_info')
        console.log(c.yellow(`The publisher asks. Answer with: openbase request ${requestLabel(r.number)} --reply "..."`));
}
