import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('./plugins/openbase/', import.meta.url))
const read = (name) => readFile(join(root, name), 'utf8')
const manifest = JSON.parse(await read('.claude-plugin/plugin.json'))
const pkg = JSON.parse(await read('package.json'))
const lock = JSON.parse(await read('package-lock.json'))
const cli = JSON.parse(await read('cli/package.json'))
const { openbase } = JSON.parse(await read('.mcp.json'))
assert.equal(manifest.version, pkg.version)
assert.deepEqual(lock.packages[''].dependencies, pkg.dependencies)
for (const [path, entry] of Object.entries(lock.packages)) {
  if (!path) continue
  assert.equal(new URL(entry.resolved).origin, 'https://registry.npmjs.org')
  assert.match(entry.integrity, /^sha512-[A-Za-z0-9+/]+=*$/)
  assert(!entry.hasInstallScript && !entry.hasShrinkwrap && !entry.link && !entry.inBundle)
}
assert.equal(openbase.command, 'node')
assert.deepEqual(openbase.args, ['${CLAUDE_PLUGIN_ROOT}/server.mjs'])
assert.deepEqual(openbase.env, {
  OPENBASE_HOME: '${CLAUDE_PLUGIN_DATA}/openbase', OPENBASE_URL: 'https://build.openbase.one',
  OPENBASE_KEY: '', OPENBASE_TENANT: '',
})

const require = createRequire(join(root, 'package.json'))
const { Client } = require('@modelcontextprotocol/sdk/client/index.js')
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js')
const client = new Client({ name: 'openbase-plugin-check', version: '1' })
const cwd = await mkdtemp(join(tmpdir(), 'openbase-plugin-'))
try {
  await client.connect(new StdioClientTransport({
    command: openbase.command,
    args: openbase.args.map((arg) => arg.replace('${CLAUDE_PLUGIN_ROOT}', root)),
    cwd,
    env: { ...openbase.env, OPENBASE_HOME: openbase.env.OPENBASE_HOME.replace('${CLAUDE_PLUGIN_DATA}', cwd) },
  }))
  assert.equal(client.getServerVersion().version, cli.version)
  const { tools } = await client.listTools()
  const names = new Set(tools.map(({ name }) => name))
  const skill = await read('skills/build/SKILL.md')
  for (const tool of skill.match(/openbase_[a-z_]+/g) ?? []) assert(names.has(tool), tool)
  for (const name of ['openbase_create_sandbox', 'openbase_claim_sandbox']) {
    assert(tools.find((tool) => tool.name === name)?.inputSchema.required.includes('consent'))
  }
  const home = await client.callTool({ name: 'openbase_workspace', arguments: { dir: cwd } })
  assert.equal(JSON.parse(home.content[0].text).workspace, null)
  const create = await client.callTool({ name: 'openbase_create_sandbox', arguments: { dir: cwd, slug: 'sample' } })
  const claim = await client.callTool({ name: 'openbase_claim_sandbox', arguments: { dir: cwd, deploymentId: 'sample' } })
  assert.equal(create.isError, true)
  assert.equal(claim.isError, true)
  console.log(`OpenBase ${pkg.version}: CLI ${cli.version}, skill tools and consent checks OK`)
} finally {
  await client.close()
  await rm(cwd, { recursive: true, force: true })
}
