# OpenBase.one for Claude

## Local edition for Claude Code

Build an app with Claude Code, try it in an isolated browser demo and keep the tested source.
See the [plugin guide](plugins/openbase/README.md) for prerequisites, data handling and how to use it.

```text
/plugin install openbase --marketplace The-Nexus-Collective/openbase-claude
/openbase:build
```

## Remote edition for Claude chat and Claude Code

[OpenBase Remote](plugins/openbase-remote/README.md) builds and tests your app
in an isolated 24-hour project with no local copy. In Claude chat, add
`https://build.openbase.one/builder/mcp` as a custom connector. In Claude Code,
install `openbase-remote` from this marketplace. Follow the
[connection guide](plugins/openbase-remote/README.md#connect-once) to approve
the request in your browser. The two editions do not share projects. Use only
one at a time.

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

These checks don't exercise the hosted builder or establish directory approval.
See the [Claude directory submission guide](SUBMISSION.md) for the connector
listing, real-client tests and separate plugin bundle submission.
