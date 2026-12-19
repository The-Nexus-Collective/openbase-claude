/**
 * Third-party notices of an app, from the production dependency tree it ships:
 * THIRD-PARTY-NOTICES.md with the full license texts, and src/licenses.ts, the
 * same data for the app's licenses page. `openbase notices` writes them,
 * `openbase notices --check` fails when one is stale.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { c, CliError } from './output.js';
const LICENSE_FILE = /^(licen[cs]e|copying|notice)(\.(md|markdown|txt))?$/i;
export function findPackage(name, from) {
    for (let dir = from;; dir = dirname(dir)) {
        const file = join(dir, 'node_modules', name, 'package.json');
        if (existsSync(file))
            return file;
        if (dirname(dir) === dir)
            return null;
    }
}
function repoUrl(pkg) {
    const raw = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
    if (!raw)
        return pkg.homepage ?? null;
    if (/^[\w.-]+\/[\w.-]+$/.test(raw))
        return `https://github.com/${raw}`;
    return raw.replace(/^git\+/, '').replace(/^git:\/\//, 'https://').replace(/^ssh:\/\/git@/, 'https://').replace(/\.git$/, '');
}
function licenseOf(pkg) {
    if (typeof pkg.license === 'string')
        return pkg.license;
    if (pkg.license?.type)
        return pkg.license.type;
    return pkg.licenses?.map((l) => l.type).join(' OR ') || 'UNKNOWN';
}
/** The copyright lines of a license text; the Apache appendix template is not one. */
function copyrights(text) {
    return [
        ...new Set(text
            .split('\n')
            .map((l) => l.trim())
            .filter((l) => /^(copyright\b|\(c\)\s|©)/i.test(l) && !/\[(yyyy|name)/i.test(l) && !/^(copyright (notice|holders?|owner|license|statement)|\(c\) you must)/i.test(l))),
    ];
}
const MIT = (holder) => `MIT License

Copyright (c) ${holder}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;
const tidy = (text) => text.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim();
/** Packages that carry notices of their own beside LICENSE: bundled fonts, inlined icons. */
function extras(pkg, dir) {
    const out = [];
    const fonts = join(dir, 'LICENSES');
    if (pkg.name === '@betteroffice/fonts' && existsSync(fonts)) {
        for (const file of readdirSync(fonts).filter((f) => f.endsWith('.txt')).sort()) {
            const text = tidy(readFileSync(join(fonts, file), 'utf8'));
            const family = file
                .replace(/^OFL-/, '')
                .replace(/\.txt$/, '')
                .replace(/([a-z])([A-Z0-9])|([A-Z])([A-Z][a-z])/g, '$1$3 $2$4');
            const copyright = copyrights(text);
            const url = /\((https?:\/\/[^)\s]+)\)/.exec(copyright[0] ?? '')?.[1]?.replace(/\.git$/, '') ?? null;
            out.push({ name: `${family} (font)`, version: null, license: 'OFL-1.1', copyright, url, note: `Bundled with ${pkg.name}`, text });
        }
    }
    const third = join(dir, 'THIRD-PARTY-NOTICES.md');
    if (existsSync(third)) {
        const md = readFileSync(third, 'utf8');
        if (pkg.name === '@betteroffice/docx-react' && md.includes('Lucide')) {
            const quoted = (from) => {
                const lines = md.slice(from).split('\n');
                const start = lines.findIndex((l) => l.startsWith('>'));
                const end = lines.findIndex((l, i) => i > start && !l.startsWith('>'));
                return tidy(lines.slice(start, end < 0 ? undefined : end).map((l) => l.replace(/^> ?/, '')).join('\n'));
            };
            const lucide = md.indexOf('Copyright (c) 2026 Lucide');
            const feather = md.indexOf('Copyright (c) 2013-present Cole Bemis');
            if (lucide >= 0)
                out.push({ name: 'Lucide icons', version: null, license: 'ISC', copyright: ['Copyright (c) 2026 Lucide Icons and Contributors'], url: 'https://github.com/lucide-icons/lucide', note: `Icons inlined in ${pkg.name}`, text: `Copyright (c) 2026 Lucide Icons and Contributors\n\n${quoted(lucide)}` });
            if (feather >= 0)
                out.push({ name: 'Feather icons', version: null, license: 'MIT', copyright: ['Copyright (c) 2013-present Cole Bemis'], url: 'https://github.com/feathericons/feather', note: 'Lucide icons derived from Feather', text: `Copyright (c) 2013-present Cole Bemis\n\n${quoted(feather)}` });
        }
    }
    return out;
}
/** Every third-party component the app ships (its production dependency tree, @openbase packages excluded), BetterOffice first. */
export function appNotices(root) {
    const app = basename(root);
    const own = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    const seen = new Set();
    const out = [];
    const queue = Object.keys(own.dependencies ?? {}).map((n) => [n, root, false]);
    while (queue.length) {
        const [name, from, optional] = queue.shift();
        const file = findPackage(name, from);
        // An optional dependency npm left out (one for another platform) is not part of the app.
        if (!file && optional)
            continue;
        if (!file)
            throw new Error(`${app}: dependency ${name} is not installed (run npm install)`);
        const pkg = JSON.parse(readFileSync(file, 'utf8'));
        // A native binary for one platform runs in neither the browser nor the app's isolate, so the app never ships it.
        if (optional && (pkg.os?.length || pkg.cpu?.length))
            continue;
        const key = `${pkg.name}@${pkg.version}`;
        if (seen.has(key))
            continue;
        seen.add(key);
        const dir = dirname(file);
        for (const dep of Object.keys(pkg.dependencies ?? {}))
            queue.push([dep, dir, false]);
        for (const dep of Object.keys(pkg.optionalDependencies ?? {}))
            if (!pkg.dependencies?.[dep])
                queue.push([dep, dir, true]);
        if (pkg.name.startsWith('@openbase/'))
            continue;
        const files = readdirSync(dir).filter((f) => LICENSE_FILE.test(f)).sort();
        const license = licenseOf(pkg);
        let text = files.map((f) => tidy(readFileSync(join(dir, f), 'utf8'))).join('\n\n');
        if (!text) {
            const author = typeof pkg.author === 'string' ? pkg.author.replace(/\s*<[^>]*>/, '') : pkg.author?.name;
            if (license !== 'MIT' || !author)
                throw new Error(`${app}: ${key} ships no license text`);
            text = MIT(author);
        }
        out.push({ name: pkg.name, version: pkg.version, license, copyright: copyrights(text), url: repoUrl(pkg), note: null, text });
        out.push(...extras(pkg, dir));
    }
    const rank = (n) => (n.name.startsWith('@betteroffice/') ? 0 : n.license === 'OFL-1.1' ? 1 : n.note ? 2 : 3);
    return out.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}
const GENERATED = 'Generated by `openbase notices` from the installed packages; do not edit.';
export function noticesMarkdown(name, notices, origin = null) {
    const fence = (text) => {
        const ticks = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map((m) => m[0].length + 1)));
        return `${ticks}text\n${text}\n${ticks}`;
    };
    const cell = (s) => s.replace(/\|/g, '\\|');
    return [
        '# Third-party notices',
        '',
        `<!-- ${GENERATED} -->`,
        '',
        `${name} ${origin ? `is built on ${origin.repo} (${origin.license}) and ` : ''}includes the open-source components below. Each one is listed with its license and the full license text.`,
        '',
        '| Component | Version | License | Source |',
        '| --- | --- | --- | --- |',
        ...notices.map((n) => `| ${cell(n.name)}${n.note ? ` (${cell(n.note)})` : ''} | ${n.version ?? ''} | ${n.license} | ${n.url ?? ''} |`),
        '',
        ...notices.flatMap((n) => [
            `## ${n.name}${n.version ? ` ${n.version}` : ''}`,
            '',
            [`License: ${n.license}`, n.url, n.note].filter(Boolean).join(' · '),
            '',
            fence(n.text),
            '',
        ]),
    ].join('\n');
}
/** The licenses page data: the texts as paragraphs, each distinct paragraph once (the OFL and MIT bodies repeat). */
export function noticesModule(notices) {
    const paragraphs = [];
    const index = new Map();
    const rows = notices.map((n) => {
        const text = n.text.split(/\n\s*\n/).map((p) => {
            const key = p.trim();
            let i = index.get(key);
            if (i === undefined)
                index.set(key, (i = paragraphs.push(key) - 1));
            return i;
        });
        return { name: n.name, version: n.version, license: n.license, copyright: n.copyright, url: n.url, note: n.note, text };
    });
    return [
        `// ${GENERATED}`,
        '',
        'export type ThirdPartyLicense = {',
        '  name: string',
        '  version: string | null',
        '  license: string',
        '  copyright: string[]',
        '  url: string | null',
        '  note: string | null',
        '  /** The license text, as indexes into LICENSE_PARAGRAPHS. */',
        '  text: number[]',
        '}',
        '',
        `export const LICENSE_PARAGRAPHS: string[] = ${JSON.stringify(paragraphs, null, 2)}`,
        '',
        `export const THIRD_PARTY_LICENSES: ThirdPartyLicense[] = [\n${rows.map((r) => `  ${JSON.stringify(r)},`).join('\n')}\n]`,
        '',
    ].join('\n');
}
/** The folder of the app around `from`: the nearest one with openbase.app.ts. */
export function appRoot(from = process.cwd()) {
    for (let dir = resolve(from);; dir = dirname(dir)) {
        if (existsSync(join(dir, 'openbase.app.ts')))
            return dir;
        if (dirname(dir) === dir)
            throw new CliError('No openbase.app.ts found. Run this inside an OpenBase.one app.');
    }
}
/** The files as they should be, beside what is on disk. */
export function noticeFiles(root) {
    const manifest = readFileSync(join(root, 'openbase.app.ts'), 'utf8');
    const name = /\bname:\s*'([^']+)'/.exec(manifest)?.[1] ?? basename(root);
    const upstream = /\bupstream:\s*\{[^}]*?\brepo:\s*'([^']+)'[^}]*?\blicense:\s*'([^']+)'/.exec(manifest);
    const notices = appNotices(root);
    return [
        { path: join(root, 'THIRD-PARTY-NOTICES.md'), want: noticesMarkdown(name, notices, upstream ? { repo: upstream[1], license: upstream[2] } : null) },
        { path: join(root, 'src', 'licenses.ts'), want: noticesModule(notices) },
    ].map((f) => ({ ...f, have: existsSync(f.path) ? readFileSync(f.path, 'utf8') : null }));
}
export async function notices(opts) {
    const root = appRoot();
    const stale = [];
    for (const f of noticeFiles(root)) {
        if (f.have === f.want)
            continue;
        if (opts.check)
            stale.push(f.path);
        else {
            writeFileSync(f.path, f.want);
            console.log(`${c.green('wrote')} ${f.path}`);
        }
    }
    if (stale.length)
        throw new CliError(`Stale third-party notices: ${stale.join(', ')}. Run \`openbase notices\`.`);
    if (opts.check)
        console.log(c.green('Third-party notices are up to date'));
}
