#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { actions, aiModels, ask, bundle, clone, contracts, create, deploy, design, gitCredential, guide, inspectApp, install, login, logout, logs, previewUrl, projectContext, publish, pullContracts, reference, request, requests, review, rollback, run, seed, status, store, test, tryApp, whoami, } from './commands.js';
import { notices } from './notices.js';
import { c, CliError } from './output.js';
import { sandboxCommand, SANDBOX_GUIDANCE } from './project-sandbox.js';
const HELP = `${c.bold('openbase')} — build apps for your OpenBase.one workspace

${c.bold('Setup')}
  login --key <key> [--url <platform>]   Store a builder key (Admin → Builder keys)
  logout                                 Forget stored keys
  whoami [--json]                        Show workspace and key scopes

${c.bold('Build without signing in')}
  sandbox create <slug> --consent [--name <name>] [--dir <dir>] [--no-install] [--json]
  sandbox status [--dir <dir>] [--json]  Show expiry, deployment and claim eligibility
  sandbox claim --deployment <id> --consent [--dir <dir>] [--json]
                                         Get a sign-in link and a separate one-use code
  ${SANDBOX_GUIDANCE}

${c.bold('Apps')}
  create <slug> [--name] [--description] [--dir] [--no-install]
                                         New app from the template, with git remote
  clone <slug> [--dir] [--no-install]    Check out an existing app

${c.bold('Inside an app')}
  design [--show] [--json]               Submit design.json: findings, questions, scenarios, domain.md
  dev [--port 5173] [--api-port 8787]    Run frontend + backend locally on preview data
  deploy                                 git push to OpenBase.one and wait for build + checks
  status [--json]                        Deployments, checks, test runs, publish gate
  logs [--test] [--id <id>]              Build log (or test log) of the latest run
  review [--id <id>] [--out <dir>] [--json]
                                         UI walkthrough of the latest test run: findings + screenshots
  inspect [--path /page] [--as <person>] [--device desktop|phone] [--deployment <id>] [--out <dir>] [--json]
                                         Open a ready build in headless Chrome (temporary seeded sandbox):
                                         desktop & phone screenshots, canvas health, console/runtime errors
  test [--deployment <id>] [--no-wait] [--json]
                                         Run tests/ against the preview build
  try [--deployment <id>] [--path /page] [--json]
                                         30-minute sandbox of the preview build with seed.json
                                         and the test people: one link each, no sign-in;
                                         a visitor link when the app opens pages or data to visitors
  preview-url [--hours <n>] [--json]     The app's addresses: preview and live (OpenBase.one login),
                                         a visitor link to the preview build, the public live address
  ask "<message>" [--as <person>] [--continue] [--path /page] [--all-tools] [--json]
                                         The person's assistant on a sandbox of the build:
                                         every step it takes and its answer. --continue sends
                                         the next message of the last conversation
  publish [--deployment <id>] [--store [--hidden|--visible] [--category <c>]] [--workspace-only]
                                         Make a tested build live for the workspace; an app
                                         in the App Store gets it as its new version there.
                                         --store lists it in the App Store first if needed,
                                         --hidden lists it without showing it: live only in
                                         this workspace, to try it first; --visible shows it.
                                         --workspace-only leaves the store version as it is.
                                         Texts, release notes and images for the App Store
                                         come from store/<language>/, at least the app's own
  rollback                               Switch live back to the previous version
  notices [--check]                      THIRD-PARTY-NOTICES.md and src/licenses.ts from the installed
                                         dependencies; --check fails when they are stale
  seed [--reset] [--file seed.json]      Load example records into preview data
  seed --live [--file import.json]       Load records into the live app as you (apps:publish):
                                         the scripted path for existing content; no --reset
  mcp                                    MCP server (stdio) for Cursor, Codex, Claude

${c.bold('App Store bundles')} (apps:publish)
  bundle [list] [--json]                 The workspace's bundles
  bundle publish [bundle.json] [--json]  One store page for several of the workspace's store apps;
                                         bundle.json names them and has the texts in every language
  bundle withdraw <slug>                 Take the bundle out of the App Store; its apps stay

${c.bold('Use apps')} (a key with apps:use)
  actions [--json]                       The actions of the apps the key uses, with their inputs
  run <action> [input-json] [--file f]   Run one action of the live app as the key's person; prints its answer

${c.bold('Requests to publishers')} (every key; ADR 0094, ask the person first when it leaves the workspace)
  request --kind bug|docs|os|app --title "…" --file request.json [--app <slug> | --platform] [--json]
                                         Send a request to the publisher of an app or of the platform;
                                         the file holds body and the fields of the kind (guide publisher)
  request <REQ-n> [--reply "…"] [--json] Show one with the publisher's answers, or reply to a question
  requests [--status <status>] [--json]  The workspace's requests and what the publishers answered

${c.bold('Knowledge')}
  guide [topic] [--search <words>]       Chapters on accounts, approvals, the shell, ui, …; --search finds sections
  reference [words…] [--model <name>] [--source odoo-18.0]
                                         Search reference models or show one with its facts
  store <words…> [--json]                Ready-made App Store apps this workspace can install,
                                         with shared data, installed status and store page link
  install <id> [--bundle] [--no-pin] [--json]
                                         Install one for the person (an admin, with the key's
                                         publish right); anyone else asks the admins
  contracts [words…] [--key <key>] [--json]
                                         Shared contracts this workspace can use: who holds each
                                         here, which store app offers it; --key shows one
  contracts pull                         Write openbase.contracts.d.ts for the contracts the app
                                         defines, holds or asks for
  ai-models [words…] [--capability text|image|video|embed] [--id <model>] [--json]
                                         The AI models ctx.ai calls: ids, features, prices

Environment: OPENBASE_URL selects the platform. OPENBASE_KEY overrides stored workspace keys, never sandbox keys.`;
async function main(argv) {
    const [command, ...rest] = argv;
    const { values, positionals } = parseArgs({
        args: rest,
        allowPositionals: true,
        strict: true,
        options: {
            key: { type: 'string' },
            url: { type: 'string' },
            name: { type: 'string' },
            description: { type: 'string' },
            dir: { type: 'string' },
            consent: { type: 'boolean' },
            'no-install': { type: 'boolean' },
            'no-pin': { type: 'boolean' },
            bundle: { type: 'boolean' },
            json: { type: 'boolean' },
            port: { type: 'string' },
            'api-port': { type: 'string' },
            test: { type: 'boolean' },
            id: { type: 'string' },
            deployment: { type: 'string' },
            store: { type: 'boolean' },
            'workspace-only': { type: 'boolean' },
            hidden: { type: 'boolean' },
            visible: { type: 'boolean' },
            category: { type: 'string' },
            'no-wait': { type: 'boolean' },
            reset: { type: 'boolean' },
            live: { type: 'boolean' },
            file: { type: 'string' },
            path: { type: 'string' },
            out: { type: 'string' },
            model: { type: 'string' },
            source: { type: 'string' },
            show: { type: 'boolean' },
            check: { type: 'boolean' },
            as: { type: 'string' },
            device: { type: 'string' },
            continue: { type: 'boolean' },
            'all-tools': { type: 'boolean' },
            search: { type: 'string' },
            capability: { type: 'string' },
            hours: { type: 'string' },
            kind: { type: 'string' },
            title: { type: 'string' },
            app: { type: 'string' },
            platform: { type: 'boolean' },
            reply: { type: 'string' },
            status: { type: 'string' },
            help: { type: 'boolean', short: 'h' },
        },
    });
    if (!command || command === 'help' || command === '--help' || command === '-h' || values.help) {
        console.log(HELP);
        return;
    }
    switch (command) {
        case 'login':
            return login({ key: values.key, url: values.url });
        case 'logout':
            return logout();
        case 'whoami':
            return whoami({ json: values.json });
        case 'sandbox':
            return sandboxCommand(positionals[0], positionals[1], {
                consent: values.consent, name: values.name, dir: values.dir, install: !values['no-install'], deploymentId: values.deployment, json: values.json,
            });
        case 'create':
            return create(positionals[0], { name: values.name, description: values.description, dir: values.dir, install: !values['no-install'] });
        case 'clone':
            return clone(positionals[0], { dir: values.dir, install: !values['no-install'] });
        case 'dev': {
            const { runDev } = await import('./dev.js');
            const { project, creds, api } = projectContext();
            return runDev(project, creds, api, { port: Number(values.port ?? 5173), apiPort: Number(values['api-port'] ?? 8787) });
        }
        case 'deploy':
            return deploy();
        case 'status':
            return status({ json: values.json });
        case 'logs':
            return logs({ test: values.test, id: values.id });
        case 'review':
            return review({ id: values.id, out: values.out, json: values.json });
        case 'inspect':
            return inspectApp({ deployment: values.deployment, path: values.path, as: values.as, device: values.device, out: values.out, json: values.json });
        case 'test':
            return test({ deployment: values.deployment, wait: !values['no-wait'], json: values.json });
        case 'try':
            return tryApp({ deployment: values.deployment, path: values.path, json: values.json });
        case 'preview-url':
            return previewUrl({ hours: values.hours, json: values.json });
        case 'ask':
            return ask({
                message: positionals.join(' '), as: values.as, continue: values.continue, deployment: values.deployment, path: values.path,
                allTools: values['all-tools'], model: values.model, json: values.json,
            });
        case 'publish':
            return publish({ deployment: values.deployment, store: values.store, workspaceOnly: values['workspace-only'], hidden: values.hidden, visible: values.visible, category: values.category });
        case 'rollback':
            return rollback();
        case 'bundle':
            return bundle(positionals[0], positionals[1], { json: values.json });
        case 'seed':
            return seed({ reset: Boolean(values.reset), file: values.file, live: Boolean(values.live) });
        case 'actions':
            return actions({ json: values.json });
        case 'run':
            return run(positionals[0], positionals[1], { file: values.file });
        case 'notices':
            return notices({ check: values.check });
        case 'design':
            return design({ show: values.show, json: values.json });
        case 'request':
            return request(positionals[0], { kind: values.kind, title: values.title, app: values.app, platform: values.platform, file: values.file, reply: values.reply, json: values.json });
        case 'requests':
            return requests({ status: values.status, json: values.json });
        case 'guide':
            return guide(positionals[0], values.search);
        case 'reference':
            return reference(positionals, { model: values.model, source: values.source });
        case 'store':
            return store(positionals, { json: values.json });
        case 'install':
            return install(positionals[0], { bundle: values.bundle, pin: !values['no-pin'], json: values.json });
        case 'contracts':
            return positionals[0] === 'pull' ? pullContracts() : contracts(positionals, { key: values.key, json: values.json });
        case 'ai-models':
            return aiModels(positionals, { capability: values.capability, id: values.id, json: values.json });
        case 'git-credential':
            return gitCredential(positionals[0]);
        case 'mcp': {
            const { relaunchIfOutdated } = await import('./self-update.js');
            if (await relaunchIfOutdated(['mcp']))
                return;
            const { runMcp } = await import('./mcp.js');
            return runMcp();
        }
        default:
            throw new CliError(`Unknown command "${command}". Run \`openbase help\`.`);
    }
}
main(process.argv.slice(2)).catch((err) => {
    if (err instanceof CliError) {
        if (err.message)
            console.error(c.red(err.message));
        process.exit(err.exitCode);
    }
    if (err instanceof TypeError && 'code' in err && String(err.code).startsWith('ERR_PARSE_ARGS')) {
        console.error(c.red(err.message));
        process.exit(2);
    }
    console.error(err);
    process.exit(1);
});
