import { isAbsolute } from 'node:path'
import { runMcp } from './cli/dist/mcp.js'

// Never fall back to a workspace profile if the plugin host omitted its data directory.
if (!process.env.OPENBASE_HOME || !isAbsolute(process.env.OPENBASE_HOME) ||
    process.env.OPENBASE_URL !== 'https://build.openbase.one' || process.env.OPENBASE_KEY || process.env.OPENBASE_TENANT) {
  throw new Error('Start OpenBase.one from the installed Claude Code plugin with an isolated data directory.')
}

// The normal command-line entry point can relaunch a newer CLI. Plugin updates are explicit.
await runMcp()
