import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const DEPLOY_SMOKE_TIMEOUT_MS = 15_000;
/**
 * Formats an `openbase_inspect` response for MCP: saves screenshots to disk for
 * external tools and returns both the structured report (without inline base64)
 * and MCP `image` blocks so multimodal agents see every screen directly.
 */
export function formatInspectToolResult(result, outDir) {
    const images = [];
    let dirMade = false;
    const pages = result.pages.map((page, idx) => {
        const { screenshot, ...rest } = page;
        let screenshotFile = null;
        if (screenshot?.data) {
            if (!dirMade) {
                mkdirSync(outDir, { recursive: true });
                dirMade = true;
            }
            screenshotFile = join(outDir, `${page.device}-${idx}.jpg`);
            writeFileSync(screenshotFile, Buffer.from(screenshot.data, 'base64'));
            images.push({ type: 'image', data: screenshot.data, mimeType: screenshot.mediaType });
        }
        return { ...rest, ...(screenshotFile ? { screenshot: screenshotFile } : {}) };
    });
    const summary = {
        deploymentId: result.deploymentId,
        commit: result.commit,
        persona: result.persona,
        seeded: result.seeded,
        status: result.status,
        ...(result.reason ? { reason: result.reason } : {}),
        availablePages: result.availablePages,
        pages,
    };
    return {
        content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }, ...images],
    };
}
/**
 * Cheap post-deploy smoke visit (desktop `/` only, no screenshots) appended to
 * `openbase_deploy` so runtime, request, and canvas failures surface immediately.
 * Never fails the deploy if the browser worker is busy or unavailable.
 */
export async function deploySmokeCheck(api, slug, deploymentId, records, timeoutMs = DEPLOY_SMOKE_TIMEOUT_MS) {
    try {
        const result = await api.inspect(slug, { deploymentId, devices: ['desktop'], paths: ['/'], screenshots: false, records }, AbortSignal.timeout(timeoutMs));
        if (result.status === 'unavailable')
            return undefined;
        const page = result.pages[0];
        if (!page)
            return undefined;
        const dangerBanners = page.banners.filter((b) => b.tone === 'danger');
        const canvases = page.canvases.map(({ title, entry, width, height, error }) => ({ title, entry, width, height, error }));
        if (result.status === 'errors' || page.errors.length > 0 || dangerBanners.length > 0) {
            return {
                status: 'errors',
                errors: page.errors,
                ...(dangerBanners.length ? { banners: dangerBanners } : {}),
                ...(canvases.length ? { canvases } : {}),
                hint: 'Runtime or UI errors were found on "/". Fix them and check the running app with openbase_inspect before finishing.',
            };
        }
        return {
            status: 'ok',
            controls: page.controls,
            ...(canvases.length ? { canvases } : {}),
        };
    }
    catch {
        return undefined;
    }
}
