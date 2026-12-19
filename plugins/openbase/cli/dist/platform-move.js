import { findProject, moveCredentials } from './config.js';
/** The platform names its own address on every answer. */
export const PLATFORM_HEADER = 'x-openbase-platform';
/**
 * The origin the platform says it lives at, when it differs from the one the
 * request went to. Only an https address counts, or plain http on loopback
 * for a local platform.
 */
export function announcedOrigin(res, current) {
    const raw = res.headers.get(PLATFORM_HEADER);
    if (!raw || !URL.canParse(raw))
        return null;
    const next = new URL(raw);
    const local = next.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(next.hostname);
    if (next.protocol !== 'https:' && !local)
        return null;
    return next.origin === new URL(current).origin ? null : next.origin;
}
/**
 * Follows the platform from `from` to `to`: the logins move at once, and
 * every app on this machine moves the next time the CLI finds it. Says so
 * on stderr, which the MCP server leaves free of protocol traffic.
 */
export function movePlatform(from, to, cwd = process.cwd()) {
    if (moveCredentials(from, to))
        process.stderr.write(`openbase: the platform moved to ${to}; updated the login\n`);
    findProject(cwd);
}
