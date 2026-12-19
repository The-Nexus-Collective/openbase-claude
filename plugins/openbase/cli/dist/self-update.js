import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findProject, loadCredentials, platformAddress } from './config.js';
const RELAUNCHED = 'OPENBASE_CLI_RELAUNCHED';
export function ownVersion() {
    const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json');
    return JSON.parse(readFileSync(file, 'utf8')).version;
}
export function installedVersion(root, pkg) {
    const file = join(root, 'node_modules', ...pkg.split('/'), 'package.json');
    if (!existsSync(file))
        return null;
    try {
        return JSON.parse(readFileSync(file, 'utf8')).version ?? null;
    }
    catch {
        return null;
    }
}
/** The platform redirects `/sdk/<name>.tgz` to the versioned tarball of the current release. */
export async function latestRelease(platform, name, timeoutMs = 3000) {
    const res = await fetch(`${platform}/sdk/${name}.tgz`, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) }).catch(() => null);
    const location = res?.headers.get('location');
    const version = location?.match(/-(\d+\.\d+\.\d+)\.tgz$/)?.[1];
    return location && version ? { version, url: new URL(location, platform).toString() } : null;
}
export function isNewer(candidate, current) {
    const a = candidate.split('.').map(Number);
    const b = current.split('.').map(Number);
    for (let i = 0; i < 3; i++) {
        if ((a[i] ?? 0) !== (b[i] ?? 0))
            return (a[i] ?? 0) > (b[i] ?? 0);
    }
    return false;
}
function platformUrl() {
    if (process.env.OPENBASE_URL)
        return platformAddress(process.env.OPENBASE_URL);
    try {
        return loadCredentials(findProject()).url;
    }
    catch {
        return null;
    }
}
/**
 * MCP configs start the CLI through npx with a fixed URL, and npx keeps
 * running the first download it cached for that URL. So the server looks up
 * the current release itself and, when it is newer, hands stdio over to it.
 * Resolves to false when this process should serve instead (offline, already
 * current, or the newer version could not be started).
 */
export async function relaunchIfOutdated(args) {
    if (process.env[RELAUNCHED])
        return false;
    const platform = platformUrl();
    if (!platform)
        return false;
    const latest = await latestRelease(platform, 'cli');
    const current = ownVersion();
    if (!latest || !isNewer(latest.version, current))
        return false;
    process.stderr.write(`openbase: starting CLI ${latest.version} (this one is ${current})\n`);
    const startedAt = Date.now();
    const child = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['-y', `--package=${latest.url}`, 'openbase', ...args], {
        stdio: 'inherit',
        env: { ...process.env, [RELAUNCHED]: latest.version },
        shell: process.platform === 'win32',
    });
    const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
    const forward = (signal) => child.kill(signal);
    for (const signal of signals)
        process.on(signal, forward);
    const fallBack = (reason, resolve) => {
        for (const signal of signals)
            process.off(signal, forward);
        process.stderr.write(`openbase: CLI ${latest.version} ${reason}, using ${current}\n`);
        resolve(false);
    };
    return new Promise((resolve) => {
        child.once('error', (err) => fallBack(`could not start (${err.message})`, resolve));
        child.once('exit', (code, signal) => {
            // A failed download exits right away, before the client has sent anything.
            if (code !== 0 && !signal && Date.now() - startedAt < 60_000) {
                fallBack(`exited with ${code}`, resolve);
                return;
            }
            process.exit(code ?? 1);
        });
    });
}
