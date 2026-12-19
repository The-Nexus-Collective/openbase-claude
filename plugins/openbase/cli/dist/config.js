import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { CliError } from './output.js';
export const PROJECT_FILE = 'openbase.json';
export function credentialsPath() {
    return join(process.env.OPENBASE_HOME ?? join(homedir(), '.openbase'), 'credentials.json');
}
function readCredentialsFile() {
    const path = credentialsPath();
    if (!existsSync(path))
        return { profiles: {} };
    try {
        const parsed = JSON.parse(readFileSync(path, 'utf8'));
        return { profiles: parsed.profiles ?? {}, ...(parsed.moved ? { moved: parsed.moved } : {}) };
    }
    catch {
        throw new CliError(`Cannot read ${path}. Delete it and run \`openbase login\` again.`);
    }
}
function profileKey(url, tenantSlug) {
    return `${tenantSlug}@${new URL(url).host}`;
}
export function saveCredentials(creds) {
    const path = credentialsPath();
    const file = readCredentialsFile();
    if (creds.sandbox) {
        file.profiles[`sandbox:${creds.sandbox}`] = creds;
    }
    else {
        file.profiles[profileKey(creds.url, creds.tenantSlug)] = creds;
        file.profiles.default = creds;
    }
    writeCredentialsFile(file);
    return path;
}
export function hasLogin() {
    return Boolean(process.env.OPENBASE_KEY || readCredentialsFile().profiles.default);
}
/** A non-secret profile id also lets git authenticate the initial clone, before openbase.json exists. */
export function sandboxCredentials(id) {
    const creds = readCredentialsFile().profiles[`sandbox:${id}`];
    if (!creds?.key || creds.sandbox !== id)
        throw new CliError('The key for this temporary project sandbox is missing. A workspace login cannot replace it.');
    return creds;
}
function writeCredentialsFile(file) {
    const path = credentialsPath();
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(path, `${JSON.stringify(file, null, 2)}\n`, { mode: 0o600 });
}
/**
 * Records that the platform at the origin `from` now lives at `to` and points
 * every stored login there. Returns whether a login changed.
 */
export function moveCredentials(from, to) {
    const file = readCredentialsFile();
    let moved = false;
    const profiles = {};
    for (const [key, creds] of Object.entries(file.profiles)) {
        if (new URL(creds.url).origin !== from) {
            profiles[key] = creds;
            continue;
        }
        profiles[key === 'default' || creds.sandbox ? key : profileKey(to, creds.tenantSlug)] = { ...creds, url: to };
        moved = true;
    }
    const known = Object.fromEntries(Object.entries(file.moved ?? {}).map(([a, b]) => [a, b === from ? to : b]));
    writeCredentialsFile({ profiles, moved: { ...known, [from]: to } });
    return moved;
}
/** Where the platform at `origin` moved, when it said so. */
export function movedOrigin(origin) {
    return readCredentialsFile().moved?.[origin] ?? null;
}
/** A configured address (OPENBASE_URL in an MCP config, say), on the platform's current origin. */
export function platformAddress(url) {
    const trimmed = url.replace(/\/$/, '');
    if (!URL.canParse(trimmed))
        return trimmed;
    const { origin } = new URL(trimmed);
    const to = movedOrigin(origin);
    return to ? `${to}${trimmed.slice(origin.length)}` : trimmed;
}
function git(root, args) {
    const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    return { ok: !r.error && r.status === 0, out: (r.stdout ?? '').trim() };
}
/** Points the app's git remote and its credential helper at `to`. */
function moveGit(root, from, to) {
    const remote = git(root, ['remote', 'get-url', 'openbase']);
    if (!remote.ok || !remote.out.startsWith(`${from}/`))
        return false;
    git(root, ['remote', 'set-url', 'openbase', `${to}${remote.out.slice(from.length)}`]);
    const helpers = git(root, ['config', '--get-all', `credential.${from}.helper`]);
    if (helpers.ok) {
        git(root, ['config', `credential.${to}.helper`, '']);
        for (const helper of helpers.out.split('\n').filter(Boolean)) {
            git(root, ['config', '--add', `credential.${to}.helper`, helper.replaceAll(`OPENBASE_GIT_ORIGIN='${from}'`, `OPENBASE_GIT_ORIGIN='${to}'`)]);
        }
        git(root, ['config', '--remove-section', `credential.${from}`]);
    }
    return true;
}
/** Moves an app whose platform moved: its openbase.json, git remote and credential helper. */
function followMove(project) {
    const from = new URL(project.platform).origin;
    const to = movedOrigin(from);
    if (!to)
        return project;
    const { root, ...config } = project;
    writeProject(root, { ...config, platform: to });
    moveGit(project.root, from, to);
    process.stderr.write(`openbase: the platform moved to ${to}; updated openbase.json and the git remote of ${project.app}\n`);
    return { ...project, platform: to };
}
export function removeCredentials() {
    const path = credentialsPath();
    if (existsSync(path))
        writeFileSync(path, `${JSON.stringify({ profiles: {} }, null, 2)}\n`, { mode: 0o600 });
}
/**
 * Outside a project sandbox: OPENBASE_KEY/OPENBASE_URL (CI, agents) → the profile
 * matching the current project → the default profile.
 */
export function loadCredentials(project) {
    if (project?.sandbox !== undefined) {
        const creds = sandboxCredentials(project.sandbox);
        if (creds.url !== project.platform || creds.tenantSlug !== project.tenant)
            throw new CliError('This sandbox key belongs to a different project.');
        return creds;
    }
    const envKey = process.env.OPENBASE_KEY;
    if (envKey) {
        const given = process.env.OPENBASE_URL ?? project?.platform;
        if (!given)
            throw new CliError('OPENBASE_KEY is set but OPENBASE_URL is not');
        const url = platformAddress(given);
        const workspace = process.env.OPENBASE_TENANT ?? project?.tenant;
        return { key: envKey, url: url.replace(/\/$/, ''), tenantSlug: project?.tenant ?? '', ...(workspace ? { workspace } : {}) };
    }
    const { profiles } = readCredentialsFile();
    const creds = project ? profiles[profileKey(project.platform, project.tenant)] ?? profiles.default : profiles.default;
    if (!creds)
        throw new CliError('Not logged in. Run `openbase login --key <builder key>` (create a key under Admin → Builder keys).');
    const workspace = process.env.OPENBASE_TENANT ?? project?.tenant;
    // A group key acts in other workspaces once their admins approved it; the platform refuses the rest.
    return workspace && workspace !== creds.tenantSlug ? { ...creds, workspace } : creds;
}
export function findProject(from = process.cwd()) {
    let dir = resolve(from);
    for (;;) {
        const file = join(dir, PROJECT_FILE);
        if (existsSync(file)) {
            const parsed = JSON.parse(readFileSync(file, 'utf8'));
            if (!parsed.app || !parsed.tenant || !parsed.platform)
                throw new CliError(`${file} is incomplete (needs app, tenant, platform)`);
            if (parsed.sandbox !== undefined && (typeof parsed.sandbox !== 'string' || !parsed.sandbox))
                throw new CliError(`${file} has an invalid sandbox profile`);
            return followMove({ app: parsed.app, tenant: parsed.tenant, platform: parsed.platform.replace(/\/$/, ''), sandbox: parsed.sandbox, ...(parsed.kind === 'site' ? { kind: 'site' } : {}), root: dir });
        }
        const parent = dirname(dir);
        if (parent === dir)
            return null;
        dir = parent;
    }
}
export function requireProject() {
    const project = findProject();
    if (!project)
        throw new CliError(`No ${PROJECT_FILE} found. Run this inside an OpenBase.one app (or \`openbase create <slug>\`).`);
    return project;
}
export function writeProject(root, config, flag = 'w') {
    writeFileSync(join(root, PROJECT_FILE), `${JSON.stringify(config, null, 2)}\n`, { flag });
}
