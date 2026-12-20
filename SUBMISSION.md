# OpenBase Remote — Claude directory submission

**Draft, not submitted.** The hosted endpoint advertises OAuth and rejects
unauthenticated requests. That does not verify a Claude session. Complete the
[client checks](#client-checks) before attesting to tool use or submitting.
Use the same Claude organization for both listings, connector first.

## MCP connector listing

- Server name: `OpenBase Remote`
- Proposed slug: `openbase-remote` (check availability; permanent after publication)
- Categories: Engineering, Product, Code
- Server URL: `https://build.openbase.one/builder/mcp`
- Documentation: https://github.com/The-Nexus-Collective/openbase-claude/blob/main/plugins/openbase-remote/README.md
- Privacy policy: https://openbase.one/en/privacy
- Terms: https://openbase.one/en/terms
- Support contact: `support@openbase.one` · [Support page](https://openbase.one/en/pricing#support)
- Company: The Nexus Collective GmbH · Product: OpenBase.one · Website: https://openbase.one
- Icon: [OpenBase PNG](plugins/openbase-remote/.claude-plugin/icon.png)

**One-liner**

```text
Describe a web app for your team. Build and test it in a 24-hour OpenBase.one project, then try it in your browser without an OpenBase account.
```

**Detail card description**

```text
Tell Claude what your team needs and who should be able to see or change each record. For example, ask for a tool checkout app where team members can return their own loans and only managers can add tools.

Review the design with Claude, run tests and check the app on desktop and phone. Try the tested version in your browser as a fictional team member. Ask for changes and try again.

Approving the connection starts an isolated 24-hour project. Chats using that connection share one project. A new authorization starts a different project. There is no local copy. Use fictional examples only, never personal data, company records or secrets. Keep your chat and demo link private: anyone with the link can act as the selected test person for up to 30 minutes or until the project ends.

To keep a tested version before expiry, ask Claude for a one-use code. A signed-in OpenBase workspace administrator must confirm the version and destination. OpenBase rebuilds the source without demo records as an unpublished app. The connector cannot access your workspace or publish apps.
```

**Primary use cases**

```text
Turn a team process into a working web app. Test what each role can do using fictional records. Review the result in a browser, revise it and hand a tested version to a workspace administrator.
```

**Prerequisites**

```text
Access to connectors in Claude and a browser to approve the connection. No OpenBase account, API key or local development tools are needed to try an app. Keeping it requires an administrator of an OpenBase workspace that allows custom apps.
```

## Connection and disclosures

- **Connection:** One HTTPS URL for all users. Streamable HTTP, tools only,
  not an MCP App. Preview links are returned as text, not opened through
  `ui/open-link`. No carousel or link allowlist needed.
- **Authentication:** Required for every tool. OAuth 2.0 authorization code
  with S256 PKCE, scope `project:build`, Claude client ID metadata documents.
  Browser approval authorizes a temporary project, not a workspace login.
  No client secret to enter. [Resource metadata](https://build.openbase.one/.well-known/oauth-protected-resource/builder/mcp)
  · [Authorization server metadata](https://build.openbase.one/.well-known/oauth-authorization-server)
- **Access:** Read and write, first-party OpenBase API. Reads project status,
  source, documentation and logs. Writes designs, replaces or deletes source,
  starts builds and tests, runs browser checks and issues private demo links
  and one-use codes. A new code replaces the previous one.
- **Audience and content:** Designed for teams building business apps with
  fictional examples, not for people under 18. No personal health data is
  needed. The connector does not serve sponsored content.
- **Personal data:** Tool arguments and files can contain user-supplied
  information. OpenBase processes technical data including IP addresses for
  security and operations. Admin sign-in is separate. Don't assert that no
  personal data can be processed.
- **Sharing and retention:** The plugin sends tool requests only to the declared
  OpenBase connector, not the full chat. Designs, app source, tests and sample
  records are processed remotely. Results including logs, links and requested
  codes return to Claude. Project access ends after 24 hours or on transfer.
  This is not a promise of immediate deletion. Kept apps follow workspace
  retention, and Claude chat history is separate. See the privacy policy for
  service logs, backups and processors.

## Client checks

Run the [checkout checks](README.md#verify-a-checkout). Confirm the deployed
server lists **ten tools**, each with a title and accurate read/write and
destructive annotations. A successful metadata request and an unauthenticated
POST returning `401` do not test any tool.

Use the [setup and example prompts](plugins/openbase-remote/README.md) in
Claude chat as a custom connector and separately in Claude Code with the
remote plugin. Use fictional data and a designated test workspace. Verify
the calls in each client, not just Claude's summary.

- [ ] Cancel browser approval and confirm no access. Approve a new request.
  Check the project deadline (`openbase_project`), list and read files
  (`openbase_read_source`) and consult `openbase_guide`.
- [ ] Review the draft and roles (`openbase_design`). Save the agreed source
  and tests (`openbase_apply_changes`). Confirm a real build finishes.
- [ ] Start `openbase_run_tests`, verify the full result with `openbase_project`,
  read `openbase_log` and check desktop and phone with `openbase_inspect`.
- [ ] On an app with four screens, pass a `paths` list for a screen missing
  from the default check. Verify `pages` includes results for both devices,
  not just an entry in `availablePages`.
- [ ] Compare `openbase_project`'s `visitInputs` with `openbase_guide`
  topic `remote-visits`. Inspect a detail page by `$key:` and confirm the
  expected example opens. Check `phone.floatingActions` for the expected
  label, enabled state and hit target, then try the action in the preview.
- [ ] Check a role-protected screen with and without the declared role in
  `roleGrants`. Confirm `openbase_try` starts with the same fictional examples
  from `seed.json` and only the roles explicitly requested for that visit.
- [ ] Open the `openbase_try` link as the selected test person. In another
  chat on the same connection, verify the existing project. Request a change,
  rebuild, retest and try the new version.
- [ ] Confirm no code is issued without explicit agreement. Choose the tested
  version, then verify `openbase_claim_sandbox` returns the code separately
  from the URL. As test administrator, confirm the version and workspace.
  Verify the project ends and the rebuilt app is unpublished without demo records.
- [ ] Authorize again and confirm a different project. Keep credentials,
  private links, claim codes and chat transcripts out of submission materials.

## Developer portal

1. After the release is on `main`, confirm the public guide and icon are
   current. Open [Manage submissions](https://claude.ai/directory/manage)
   with an eligible paid account and the organization's connected GitHub
   account with push access to this repository.
2. **Submit new → MCP connector.** Connect the URL above, sync Tools and
   resolve any warnings. Enter the listing, use cases, company and a monitored
   review contact. Confirm authentication and data handling. Complete Test &
   launch only after the client checks pass. Review all seven compliance
   acknowledgments, then review and submit.
3. **Submit new → Plugin bundle.** Use `The-Nexus-Collective/openbase-claude`,
   path `plugins/openbase-remote`, branch `main`. Do not submit the repository
   root or local edition. Validate the exact release commit again after any
   push. Check the listing from the manifest and README, verify data handling,
   contact and the four acknowledgments, choose an update method and submit
   for review.
4. Pair the listings in the same organization. Track both reviews and resolve
   findings separately. Publication is a separate step after approval.

Anthropic references: [Connector submission](https://claude.com/docs/connectors/building/submission)
· [Plugin checklist](https://claude.com/docs/plugins/pre-submission-checklist)
· [Plugin submission](https://claude.com/docs/plugins/submit)
