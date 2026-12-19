# OpenBase.one for Claude Code

Describe the app your team needs. Claude Code builds it in a new folder on your
computer. OpenBase checks it and lets you try it in your browser, without an
OpenBase account or an app installation. Ask for changes, or keep the version
you tested.

## Get started

Use current Claude Code with Git and Node.js 20 or newer (including npm).
This plugin runs a local server, so use Claude Code, not the claude.ai chat.
Start in an empty working folder. If you already installed OpenBase from
another marketplace, use one installation at a time.

```text
/plugin install openbase --marketplace The-Nexus-Collective/openbase-claude
```

Confirm the source and scope. If needed, run `/reload-plugins` and check
`/mcp` for `openbase`. Then type `/openbase:build` and describe what people
should be able to do. No API key is needed. **Use fictional examples only.**
Do not include personal data, company records or secrets in the prompt, app
or tests.

## Try it or keep it

- Claude asks before creating a project. The hosted project lasts **24 hours**.
  It runs separately from workspace data and cannot call external services.
  Your local folder stays on your computer after the project ends.
- After checks and tests, Claude gives you a private browser link valid for
  **up to 30 minutes**. Anyone holding it can act as that test user. Don't
  share the chat or link. Ask for another link before the project ends.
- To keep the app, tell Claude which tested version you want. It returns a
  one-use code separately from the claim page. Only give the code to the
  intended workspace administrator. The admin signs in or creates a workspace
  and confirms both version and destination. OpenBase rebuilds the source as
  an unpublished app without the demo records. This ends the temporary project.

## What runs and what leaves your computer

When it caches the plugin, Claude Code installs its locked dependencies from
the public npm registry with lifecycle scripts disabled. Node starts the
included OpenBase MCP server over standard input/output. The server does not
use a workspace login or download a different server version on startup.
Installing the plugin does not create a project.

After you agree, the builder contacts `build.openbase.one`, stores a temporary
project key in Claude's plugin data directory, sets up Git for the new project
and uses npm to install the project's dependencies, including the SDK and CLI
from OpenBase. Project dependencies are separate from the plugin's lockfile.
The builder sends the project's design, Git commits, tests and examples to
OpenBase for builds, tests and browser previews. Tool results, including logs,
preview links and requested claim codes, return to your Claude session.
Keep the plugin installed while working on the project.

The plugin is proprietary. The included `@openbase/cli` package is distributed
under its own MIT license. See [OpenBase.one](https://openbase.one).
