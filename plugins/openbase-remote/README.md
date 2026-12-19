# OpenBase Remote

Describe a web app your team needs, including who can see and change what.
Claude writes the app and its tests. OpenBase.one builds and checks it in an
isolated project so you can try it in your browser and ask for changes.
You don't need an OpenBase account, an API key or a local development environment to try it.

> Use OpenBase Remote to build a tool checkout app. Team members can borrow
> available tools and return their own loans. Only managers can add tools.
> Use fictional examples, test both roles and let me try it as a team member.

## Connect once

Choose **one** way to connect:

- **Claude chat:** If you have the plugin, open its **Connectors** tab and
  connect OpenBase Remote. To use the tools without the plugin, add a custom
  connector in [Customize → Connectors](https://claude.ai/customize/connectors)
  named `OpenBase Remote` with the URL `https://build.openbase.one/builder/mcp`.
  Your organization may need to enable it first.
- **Claude Code:** Install the remote plugin from the OpenBase marketplace
  with the command below. Run `/reload-plugins` if needed, then open `/mcp`
  and authenticate the `openbase-remote` server.

```text
/plugin install openbase-remote --marketplace The-Nexus-Collective/openbase-claude
```

Review the request at `build.openbase.one` in your browser. Approve only a
connection you started. Completing authorization creates a **24-hour project**.
All chats using that connection share it. Authorizing again starts a different
project and won't recover earlier work. The plugin keeps no local copy.

## Build, try and revise

Send the example above or describe your own app. With the plugin installed,
you can also select `/openbase-remote:build` to start the guided workflow.
**Use fictional examples only.** Don't include personal data, company records
or secrets. Review the design and permissions with Claude before it builds.

Ask Claude to run the full tests and check the app on desktop and phone.
After the checks pass, open the private demo link in your browser. Anyone
with the link can act as the selected test person for **up to 30 minutes**
or until the project ends, whichever comes first. Keep the link and chat private.

While the project is active, ask for a fresh link or describe a change:

> Add a filter for available tools. Run the tests again and show me the new version.

## Keep a tested version

Before the project expires, tell Claude which tested version you want to keep.
Claude returns a claim page and a separate one-use code. Give the code only to
the intended workspace administrator. Never put it in a URL. Requesting a new
code invalidates the old one.

An administrator must sign in to OpenBase, enter the code and confirm the
version and destination in a workspace that allows custom apps. This ends the
temporary project. OpenBase rebuilds the source as an **unpublished app**
without the demo records. The connector itself can't access a workspace or
publish an app.

## What runs and what data is shared

The plugin supplies instructions and a remote connector. It runs no local
server or scripts. Claude sends tool requests including the design, source
edits, tests and sample records to `build.openbase.one`. OpenBase stores the
project, builds the app and runs tests and browser checks there. Claude can
retrieve the builder guide, project status, source, design feedback, logs,
diagnostics, demo links and requested claim codes. Project expiry does not
delete your Claude conversation or an app you kept.

[Support](mailto:support@openbase.one) ·
[Terms](https://openbase.one/en/terms) ·
[Privacy](https://openbase.one/en/privacy)
