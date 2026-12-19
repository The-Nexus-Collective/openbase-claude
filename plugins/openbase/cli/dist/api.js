import { CliError } from './output.js';
import { announcedOrigin, movePlatform } from './platform-move.js';
export class ApiClient {
    creds;
    constructor(creds) {
        this.creds = creds;
    }
    get baseUrl() {
        return this.creds.url;
    }
    async request(method, path, body, signal) {
        const res = await this.raw(method, path, body, signal);
        const text = await res.text();
        const data = (text ? safeJson(text) : {});
        if (!res.ok) {
            const extra = [...(data.reasons ?? []), ...(data.issues ?? [])].map((r) => `\n  - ${r}`).join('');
            throw new CliError(`${data.message ?? res.statusText} (${res.status}${data.error ? ` ${data.error}` : ''})${extra}`);
        }
        return data;
    }
    async text(path) {
        const res = await this.raw('GET', path);
        if (!res.ok)
            throw new CliError(`${res.status} ${res.statusText}`);
        return res.text();
    }
    async raw(method, path, body, signal) {
        const res = await this.send(method, path, body, signal);
        const moved = res.ok ? announcedOrigin(res, this.creds.url) : null;
        if (moved) {
            movePlatform(new URL(this.creds.url).origin, moved);
            this.creds = { ...this.creds, url: moved };
        }
        return res;
    }
    async send(method, path, body, signal) {
        try {
            return await fetch(`${this.creds.url}/v1${path}`, {
                method,
                headers: {
                    authorization: `Bearer ${this.creds.key}`,
                    ...(this.creds.workspace ? { 'x-openbase-tenant': this.creds.workspace } : {}),
                    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
                },
                body: body === undefined ? undefined : JSON.stringify(body),
                signal,
            });
        }
        catch (err) {
            throw new CliError(`Cannot reach OpenBase.one at ${this.creds.url}: ${err instanceof Error ? err.message : String(err)}`);
        }
    }
    whoami = () => this.request('GET', '/whoami');
    listApps = () => this.request('GET', '/apps');
    actions = () => this.request('GET', '/actions');
    runAction = (name, args) => this.request('POST', '/actions/call', { name, arguments: args });
    createApp = (input) => this.request('POST', '/apps', input);
    app = (slug) => this.request('GET', `/apps/${encodeURIComponent(slug)}`);
    deployment = (id) => this.request('GET', `/deployments/${id}`);
    deploymentLog = (id) => this.text(`/deployments/${id}/log`);
    startTestRun = (slug, deploymentId, rerunFailedOf) => this.request('POST', `/apps/${encodeURIComponent(slug)}/test-runs`, {
        ...(deploymentId ? { deploymentId } : {}),
        ...(rerunFailedOf ? { rerunFailedOf } : {}),
    });
    testRun = (id) => this.request('GET', `/test-runs/${id}`);
    testRunLog = (id) => this.text(`/test-runs/${id}/log`);
    reviewShot = async (id, shot) => {
        const res = await this.raw('GET', `/test-runs/${id}/review/${encodeURIComponent(shot)}`);
        if (!res.ok)
            throw new CliError(`${res.status} ${res.statusText}`);
        return Buffer.from(await res.arrayBuffer());
    };
    publish = (slug, opts = {}) => this.request('POST', `/apps/${encodeURIComponent(slug)}/publish`, {
        ...(opts.deploymentId ? { deploymentId: opts.deploymentId } : {}),
        ...(opts.store !== undefined ? { store: opts.store } : {}),
        ...(opts.hidden !== undefined ? { hidden: opts.hidden } : {}),
        ...(opts.category ? { category: opts.category } : {}),
    });
    bundles = () => this.request('GET', '/bundles');
    shareBundle = (slug, bundle) => this.request('PUT', `/bundles/${encodeURIComponent(slug)}`, bundle);
    withdrawBundle = (slug) => this.request('DELETE', `/bundles/${encodeURIComponent(slug)}`);
    rollback = (slug) => this.request('POST', `/apps/${encodeURIComponent(slug)}/rollback`, {});
    seed = (slug, input) => this.request('POST', `/apps/${encodeURIComponent(slug)}/seed`, input);
    startSeedUpload = (slug, input) => this.request('POST', `/apps/${encodeURIComponent(slug)}/seed/uploads`, input);
    putSeedPart = (slug, id, n, input) => this.request('POST', `/apps/${encodeURIComponent(slug)}/seed/uploads/${id}/parts/${n}`, input);
    completeSeedUpload = (slug, id, input) => this.request('POST', `/apps/${encodeURIComponent(slug)}/seed/uploads/${id}/complete`, input);
    previewLink = (slug, hours) => this.request('POST', `/apps/${encodeURIComponent(slug)}/preview-link`, hours ? { hours } : {});
    sandbox = (slug, input) => this.request('POST', `/apps/${encodeURIComponent(slug)}/sandboxes`, input);
    inspect = (slug, input, signal) => this.request('POST', `/apps/${encodeURIComponent(slug)}/inspect`, input, signal);
    /** Streams the trial: `onStep` sees each finished step, the result comes at the end. */
    assistant = async (slug, input, onStep = () => { }) => {
        const res = await this.raw('POST', `/apps/${encodeURIComponent(slug)}/assistant`, input);
        if (!res.ok || !res.body) {
            const data = safeJson(await res.text());
            const extra = (data.issues ?? []).map((r) => `\n  - ${r}`).join('');
            throw new CliError(`${data.message ?? res.statusText} (${res.status}${data.error ? ` ${data.error}` : ''})${extra}`);
        }
        let head = null;
        let buffered = '';
        const decoder = new TextDecoder();
        const reader = res.body.getReader();
        for (;;) {
            const { done, value } = await reader.read();
            buffered += decoder.decode(value, { stream: !done });
            const lines = buffered.split('\n');
            buffered = done ? '' : lines.pop() ?? '';
            for (const line of lines) {
                if (!line.trim())
                    continue;
                const event = safeJson(line);
                if (event.type === 'sandbox')
                    head = event;
                else if (event.type === 'step' && event.step)
                    onStep(event.step);
                else if (event.type === 'error')
                    throw new CliError(`The assistant stopped: ${event.message ?? 'unknown error'}`);
                else if (event.type === 'result' && head)
                    return { ...head, ...event };
            }
            if (done)
                break;
        }
        throw new CliError('The assistant ended without a result; try again');
    };
    devCap = (slug, input) => this.request('POST', `/apps/${encodeURIComponent(slug)}/dev/cap`, input);
    references = () => this.request('GET', '/reference');
    searchReference = (source, q, limit) => this.request('GET', `/reference/${encodeURIComponent(source)}/search?q=${encodeURIComponent(q)}${limit ? `&limit=${limit}` : ''}`);
    referenceModel = (source, model) => this.request('GET', `/reference/${encodeURIComponent(source)}/models/${encodeURIComponent(model)}`);
    store = (q, limit) => this.request('GET', `/store?${new URLSearchParams({ q, ...(limit ? { limit: String(limit) } : {}) }).toString()}`);
    storeInstall = (input) => this.request('POST', '/store/install', input);
    contracts = (q, limit) => this.request('GET', `/contracts?${new URLSearchParams({ ...(q ? { q } : {}), ...(limit ? { limit: String(limit) } : {}) }).toString()}`);
    contract = (key) => this.request('GET', `/contracts/${encodeURIComponent(key)}`);
    contractTypes = (keys, defines) => this.request('POST', '/contracts/types', { keys, ...(defines ? { defines } : {}) });
    aiModels = (q = {}) => {
        const qs = new URLSearchParams(Object.entries(q).filter((e) => Boolean(e[1]))).toString();
        return this.request('GET', `/ai-models${qs ? `?${qs}` : ''}`);
    };
    guideTopics = () => this.request('GET', '/guide');
    guide = (topic) => this.text(`/guide/${encodeURIComponent(topic)}`);
    searchGuide = (q) => this.request('GET', `/guide?q=${encodeURIComponent(q)}`);
    submitDesign = (slug, design) => this.request('POST', `/apps/${encodeURIComponent(slug)}/design`, design);
    latestDesign = (slug) => this.request('GET', `/apps/${encodeURIComponent(slug)}/design`);
    sendRequest = (input) => this.request('POST', '/requests', input);
    listRequests = (query = {}) => {
        const q = new URLSearchParams(Object.entries(query).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]])));
        return this.request('GET', `/requests${q.size ? `?${q}` : ''}`);
    };
    getRequest = (number) => this.request('GET', `/requests/${number}`);
    replyToRequest = (number, text) => this.request('POST', `/requests/${number}/replies`, { text });
}
function safeJson(text) {
    try {
        return JSON.parse(text);
    }
    catch {
        return { message: text.slice(0, 500) };
    }
}
