# OpenBase.one Remote

Describe a web app your team needs, try it in your browser and ask Claude for
changes. OpenBase builds and tests the app in an isolated project. You don't
need an OpenBase account, a local development environment or an API key to
try it.

## Start a project

If you use Claude Code, install the remote edition from the OpenBase marketplace:

```text
/plugin install openbase-remote --marketplace The-Nexus-Collective/openbase-claude
```

In Claude, open the plugin's **Connectors** tab and connect OpenBase Remote.
In Claude Code, use the MCP connection settings. Review the permissions in
your browser. Approve only a request you started yourself. Then tell Claude
what you want to build, who will use it and what each person should be able
to do.

Approval creates a new **24-hour project**. Chats using this connection share
the same project. Authorizing again starts a different one. There is no local
copy. This connection cannot access your workspace or publish an app.

## Test and keep your app

After the checks pass, Claude can give you a private browser link. Anyone
with that link can act as the selected test person for up to 30 minutes.
Ask for a fresh link while your project is active.

To keep a tested version, ask Claude before the project expires. Give the
one-use code only to the intended workspace administrator. The administrator
signs in to OpenBase and confirms the destination and version. This ends the
temporary project and rebuilds the app without demo records. It stays unpublished.

## Data and privacy

Use fictional examples only. Do not include personal data, real company records
or secrets. Claude and OpenBase process the design, source, tests and sample
records through the remote builder at `build.openbase.one`. Results including
logs, private links and any requested code return to your conversation.
Keep the conversation private. Project expiry does not delete your Claude chat.

[Privacy](https://openbase.one/en/privacy)
