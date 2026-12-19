import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { CliError } from './output.js';
/** ADR 0094: requests to the publisher of the platform or of an app. */
export const REQUEST_KINDS = ['bug', 'docs', 'os', 'app'];
export const REQUEST_STATUSES = ['received', 'needs_info', 'answered', 'declined', 'planned', 'built', 'duplicate'];
/** `142`, `REQ-142` and `req-142` name the same request. */
export function parseRequestNumber(raw) {
    const n = Number(raw.trim().replace(/^REQ-/i, ''));
    if (!Number.isSafeInteger(n) || n <= 0)
        throw new CliError(`"${raw}" is no request number; they look like REQ-142`);
    return n;
}
export function requestLabel(n) {
    return `REQ-${n}`;
}
/** The kind and target together: `docs` and `os` go to the platform, `app` to an app, `bug` to either. */
export function requestTarget(kind, opts) {
    if (kind === 'docs' || kind === 'os') {
        if (opts.app)
            throw new CliError(`${kind === 'os' ? 'An' : 'A'} ${kind} request goes to the platform; leave out the app`);
        return 'platform';
    }
    if (opts.platform) {
        if (kind === 'app')
            throw new CliError('An app request names the app by its slug, not the platform');
        return 'platform';
    }
    const app = opts.app ?? opts.projectApp;
    if (!app)
        throw new CliError(kind === 'bug' ? 'Name the app by its slug, or the platform' : 'Name the app by its slug');
    return { app };
}
/** The version of @openbase/app-sdk an app folder builds with, when there is one. */
export function sdkVersionIn(root) {
    if (!root)
        return undefined;
    try {
        const pkg = JSON.parse(readFileSync(join(root, 'node_modules', '@openbase', 'app-sdk', 'package.json'), 'utf8'));
        return typeof pkg.version === 'string' ? pkg.version.slice(0, 40) : undefined;
    }
    catch {
        return undefined;
    }
}
function newsPath() {
    return join(process.env.OPENBASE_HOME ?? join(homedir(), '.openbase'), 'request-news.json');
}
function readMarks() {
    try {
        const raw = JSON.parse(readFileSync(newsPath(), 'utf8'));
        return raw && typeof raw === 'object' ? raw : {};
    }
    catch {
        return {};
    }
}
/**
 * Requests of the workspace the publisher answered since this computer last
 * reported news for it (at most 30 days back), then remembers now. Never
 * fails the caller: news are a courtesy.
 */
export async function requestNews(api, workspace) {
    try {
        const marks = readMarks();
        const since = marks[workspace] ?? new Date(Date.now() - 30 * 86_400_000).toISOString();
        const { requests } = await api.listRequests({ changedSince: since, limit: 20 });
        marks[workspace] = new Date().toISOString();
        const path = newsPath();
        if (!existsSync(dirname(path)))
            mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
        writeFileSync(path, JSON.stringify(marks), { mode: 0o600 });
        return requests;
    }
    catch {
        return [];
    }
}
/** The publisher's latest answer of a request, for a one-line summary. */
export function latestAnswer(r) {
    for (let i = r.history.length - 1; i >= 0; i--) {
        const h = r.history[i];
        if (h && h.side === 'publisher')
            return h.text;
    }
    return null;
}
