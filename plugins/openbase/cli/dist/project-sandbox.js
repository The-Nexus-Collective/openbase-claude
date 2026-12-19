import { randomUUID } from 'node:crypto';
import { resolve, sep } from 'node:path';
import { z } from 'zod';
import { ApiClient } from './api.js';
import { assertAppSlug, cloneAppFolder, emptyAppFolder } from './commands.js';
import { credentialsPath, findProject, loadCredentials, saveCredentials } from './config.js';
import { CliError, printJson } from './output.js';
export const SANDBOX_GUIDANCE = 'Explain in the person’s language: they can try the app online without installing it or signing up. The project lasts 24 hours; each demo link lasts up to 30 minutes. ' +
    'Changes stay in the demo, separate from workspace data. Use made-up data only, never secrets. No App Store, publishing or external calls. ' +
    'Design first, deploy, run tests, inspect and try the interactive preview. Only request a claim after tests pass and the person explicitly chooses to keep that build.';
const app = z.object({ slug: z.string(), name: z.string() });
const expiresAt = z.string().min(1);
const created = z.object({ tenantSlug: z.string().min(1), key: z.string().min(1), app, expiresAt });
const status = z.object({
    app, expiresAt, canClaim: z.boolean(),
    deployment: z.object({ id: z.string(), commitSha: z.string(), status: z.string() }).nullable(),
});
const claim = z.object({ claimUrl: z.string().url().regex(/^https?:\/\//), claimCode: z.string().min(1), expiresAt });
export async function createSandbox(slug, opts) {
    if (opts.consent !== true)
        throw new CliError(`Ask the person before creating a sandbox (--consent). ${SANDBOX_GUIDANCE}`);
    assertAppSlug(slug);
    const root = emptyAppFolder(opts.dir ?? slug);
    if (resolve(credentialsPath()).startsWith(root + sep))
        throw new CliError('OPENBASE_HOME must be outside the app folder.');
    const url = (process.env.OPENBASE_URL || 'https://build.openbase.one').replace(/\/$/, '');
    const res = await fetch(`${url}/v1/project-sandboxes`, {
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ slug, name: opts.name, consent: true }),
    }).catch(() => { throw new CliError('Cannot reach the sandbox service.'); });
    if (res.status === 503)
        throw new CliError('Temporary projects are unavailable on this platform. Sign in to build in a workspace.');
    if (res.status === 429)
        throw new CliError('The temporary project limit was reached. Reuse an existing project or try again later.');
    if (!res.ok)
        throw new CliError(`Could not create a project sandbox (${res.status}).`);
    const parsed = created.safeParse(await res.json().catch(() => null));
    if (!parsed.success || parsed.data.app.slug !== slug)
        throw new CliError('Unexpected response creating the project sandbox.');
    const { key, tenantSlug, app, expiresAt } = parsed.data;
    const creds = { url, key, tenantSlug, sandbox: randomUUID() };
    saveCredentials(creds);
    await cloneAppFolder(creds, slug, { root, install: opts.install !== false }, { quiet: true, log: () => undefined });
    return { app, dir: root, expiresAt, guidance: SANDBOX_GUIDANCE };
}
function sandboxApi(dir) {
    const project = findProject(dir);
    if (!project?.sandbox)
        throw new CliError('Run this in a temporary project sandbox.');
    return new ApiClient(loadCredentials(project));
}
async function readStatus(api) {
    return status.parse(await api.request('GET', '/project-sandbox'));
}
export async function sandboxStatus(dir) {
    return { ...await readStatus(sandboxApi(dir)), guidance: SANDBOX_GUIDANCE };
}
export async function claimSandbox({ dir, deploymentId, consent }) {
    if (consent !== true || !deploymentId)
        throw new CliError('Claim only the tested build the person explicitly chose (--deployment <id> --consent).');
    const api = sandboxApi(dir);
    const { canClaim, deployment } = await readStatus(api);
    if (!canClaim || deployment?.id !== deploymentId)
        throw new CliError('This build is not eligible to claim. Check sandbox status and run the tests.');
    const result = claim.parse(await api.request('POST', '/project-sandbox/claim', { deploymentId }));
    if (decodeURIComponent(result.claimUrl).includes(result.claimCode))
        throw new CliError('The claim link must not contain the code.');
    return { ...result, next: 'Sign in as a workspace admin and enter the separate one-use code. Check the version and workspace before confirming. Only the tested source transfers, without demo records. The app stays unpublished. Never put the code in a URL.' };
}
export async function sandboxCommand(action, slug, opts) {
    if (action === 'claim') {
        const result = await claimSandbox(opts);
        if (opts.json)
            return printJson(result);
        console.log(`${result.next}\n${result.claimUrl}\nOne-use code: ${result.claimCode} (expires ${result.expiresAt})`);
        return;
    }
    if (action !== 'create' && action !== 'status')
        throw new CliError('Usage: openbase sandbox create|status|claim');
    const result = action === 'create' ? await createSandbox(slug, opts) : await sandboxStatus(opts.dir);
    if (opts.json)
        return printJson(result);
    console.log(`${result.app.name} · expires ${result.expiresAt}`);
    if ('dir' in result)
        console.log(result.dir);
    else
        console.log(`Build: ${result.deployment ? `${result.deployment.id} (${result.deployment.status}, ${result.deployment.commitSha})` : 'none'} · can claim: ${result.canClaim}`);
    console.log(result.guidance);
}
