# OpenBase.one for Claude

## Local edition for Claude Code

Build an app with Claude Code, try it in an isolated browser demo and keep the tested source.
See the [plugin guide](plugins/openbase/README.md) for prerequisites, data handling and how to use it.

```text
/plugin install openbase --marketplace The-Nexus-Collective/openbase-claude
/openbase:build
```

## Remote edition (preview)

[OpenBase Remote](plugins/openbase-remote/README.md) uses an isolated hosted
project instead of a folder on your computer. This edition is for the Claude
Directory. It is not live yet: it needs the remote builder enabled on
`https://build.openbase.one/builder/mcp`. Use the local edition above for now.
The two editions do not share projects. Use only one at a time.

## Verify a checkout

Use Node.js 20+ and npm. The local test starts the packaged MCP server in an
empty folder, checks its tools and verifies that creation and takeover require
consent. It does not create an app or require a Claude or OpenBase account.

```sh
npm ci --ignore-scripts --prefix plugins/openbase
node check.mjs
```

See [upstream.json](upstream.json) for the local edition's public releases and checksums.
The remote bundle contains no local executable or dependencies. Check it separately
with Node.js 22+ and a current Claude Code:

```sh
node check-remote.mjs
claude plugin validate --strict .
claude plugin validate --strict --profile directory plugins/openbase-remote
```

Before release, test both Claude clients against the live server, including
approval, editing, tests, browser preview and takeover. In the
[developer portal](https://claude.ai/directory/manage), submit the server URL
as an MCP connector and `plugins/openbase-remote` as the plugin bundle from
the same organization. The portal runs additional checks.
