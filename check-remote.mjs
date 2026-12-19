import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('./plugins/openbase-remote/', import.meta.url))
const read = (path) => readFile(join(root, path), 'utf8')
const entries = await readdir(root, { recursive: true, withFileTypes: true })
const files = entries.filter((entry) => !entry.isDirectory())
assert(files.every((entry) => entry.isFile()))
assert.deepEqual(files.map((entry) => join(entry.parentPath, entry.name)).sort(), [
  '.claude-plugin/icon.png', '.claude-plugin/plugin.json', '.mcp.json', 'README.md', 'skills/build/SKILL.md',
].map((path) => join(root, path)))

const manifest = JSON.parse(await read('.claude-plugin/plugin.json'))
assert.equal(manifest.name, 'openbase-remote')
assert.deepEqual(Object.keys(manifest).sort(), [
  'author', 'description', 'displayName', 'documentationUrl', 'homepage', 'icon', 'keywords', 'license', 'name',
  'privacyPolicyUrl', 'repository', 'supportUrl', 'termsOfServiceUrl', 'version',
])
assert.equal(manifest.repository, 'https://github.com/The-Nexus-Collective/openbase-claude')
assert.equal(manifest.documentationUrl, `${manifest.repository}/blob/main/plugins/${manifest.name}/README.md`)
assert.equal(manifest.supportUrl, 'https://openbase.one/en/pricing#support')
assert.equal(manifest.author.email, 'support@openbase.one')
assert.equal(manifest.privacyPolicyUrl, 'https://openbase.one/en/privacy')
assert.equal(manifest.termsOfServiceUrl, 'https://openbase.one/en/terms')
assert.deepEqual(JSON.parse(await read('.mcp.json')), {
  mcpServers: { 'openbase-remote': { type: 'http', url: 'https://build.openbase.one/builder/mcp' } },
})
const skill = await read('skills/build/SKILL.md')
assert.deepEqual(new Set(skill.match(/openbase_[a-z_]+/g)), new Set([
  'openbase_apply_changes', 'openbase_claim_sandbox', 'openbase_design', 'openbase_guide', 'openbase_inspect',
  'openbase_log', 'openbase_project', 'openbase_read_source', 'openbase_run_tests', 'openbase_try',
]))
assert.match(skill, /canClaim.*openbase_claim_sandbox.*consent: true/)
assert.doesNotMatch(skill, /^!|!\x60|^(?:allowed-tools|hooks):/m)
const guide = await read('README.md')
assert(guide.includes(`[Privacy](${manifest.privacyPolicyUrl})`))
assert(guide.includes(`[Terms](${manifest.termsOfServiceUrl})`))
assert(guide.includes(`[Support](mailto:${manifest.author.email})`))
if (!process.argv[2]) {
  const marketplace = JSON.parse(await readFile(new URL('./.claude-plugin/marketplace.json', import.meta.url), 'utf8'))
  const listing = marketplace.plugins.find((plugin) => plugin.name === manifest.name)
  assert.equal(listing.source, `./plugins/${manifest.name}`)
  assert.equal(listing.displayName, manifest.displayName)
  assert.equal(listing.description, manifest.description)
}
console.log(`OpenBase Remote ${manifest.version}: remote-only files, MCP endpoint, tools and consent checks OK`)
