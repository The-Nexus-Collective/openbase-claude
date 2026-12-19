# OpenBase.one for Claude Code

Build an app with Claude Code, try it in an isolated browser demo and keep the tested source.
See the [plugin guide](plugins/openbase/README.md) for prerequisites, data handling and how to use it.

```text
/plugin install openbase --marketplace The-Nexus-Collective/openbase-claude
/openbase:build
```

## Verify a checkout

Use Node.js 20+ and npm. The local test starts the packaged MCP server in an
empty folder, checks its tools and verifies that creation and takeover require
consent. It does not create an app or require a Claude or OpenBase account.

```sh
npm ci --ignore-scripts --prefix plugins/openbase
node check.mjs
```

See [upstream.json](upstream.json) for the public releases and checksums.
The directory edition uses a local Node entry point and its own locked dependencies.
