# OpenBase.one app: __APP_NAME__

An OpenBase.one app for one workspace: data model (`openbase.app.ts`), backend
actions (`server/index.ts`), native UI (`src/`, components from
`@openbase/app-sdk/ui`) and tests (`tests/`). OpenBase.one builds, isolates,
hosts and publishes it.

## Order of work

1. **Design first.** Understand the wish. Look up how established software
   models the details (`openbase_reference` / `openbase reference`; the
   catalog covers Odoo 18 HR and ERPNext finance today, for other domains
   leave `reference` out of the design).

   Before designing a new app, search the App Store for a ready-made app that
   already does the core of the wish (`openbase_store` /
   `openbase store <words>`; related results matched by meaning, so check they
   fit). When one fits, tell the person and let them
   choose between installing it (`openbase_install` / `openbase install <id>`
   once they chose it; an admin installs, anyone else's choice asks the admins)
   alongside a small app of their own that asks for its shared data, and
   building everything new — recommend the first, then continue with their
   choice. Never copy or rebuild a store app's data model.

   Before a collection keeps data other apps may already hold (people,
   customers, meetings, tasks), search the shared contracts
   (`openbase_contracts` / `openbase contracts <words>`):
   ask for one that fits instead of copying the data, and keep data to the
   app when no other app is expected to use it. The design says so in
   `contracts` (`holds` with the consumer, `asks`, `keeps` with a reason).
   Then submit a design with
   `openbase_design` (or `openbase design` with `design.json`): draft
   collections, roles, actions, the reference models you implement, domain
   rules and Given/When/Then scenarios. The platform answers with blocking
   findings, questions only the domain expert can answer, and what to do
   next.
2. **Ask, don't guess.** Put the open questions to the person you work for, in
   their language and terms. Submit their answers by question id. When the
   design is complete, show them `domain.md`; submit `confirmed: true` only
   after they agree.
3. **Build to the design** using the platform primitives. Read the chapter a
   finding or gate names: `openbase_guide("<topic>")` / `openbase guide <topic>`
   (`accounts`, `approvals`, `personal-data`, `periods`, `files`, `exports`, `sharing`, `triggers`,
   `models`, `web`, `mailboxes`, `mail`, `remote-files`, `calendars`, `contacts`, `meetings`, `formats`, `services`, `relations`, `acceptance`, `performance`, `assistant`, `reference`, `sdk`, `ui`, `shell`).
   Text, images and video come from models the app chooses itself:
   `ctx.ai` in server code, each model declared in `models`; find ids,
   features and prices with `openbase_ai_models` / `openbase ai-models`
   (`openbase_guide("models")`). The public web is read with `ctx.web`
   (search, a page as Markdown; `openbase_guide("web")`).
   `openbase_guide({ search: "…" })` / `openbase guide --search "…"` finds every
   section that mentions something.
4. **Prove it.** Name each test after its scenario (`it('[S3] …')`), deploy,
   run tests, read `openbase status`. Test runs execute on the platform and
   keep running even if a local wait stops: always check `openbase status` or
   `openbase_test_results` before assuming a run failed or starting another
   one.
5. **Look at it.** After deploying, call `openbase_inspect` / `openbase inspect`
   to see what the running app actually draws on desktop and phone (including
   `Canvas` iframes), with console, network, canvas and runtime errors and
   optional interactive steps (`click`, `type`, `press`, `wait`), inside a
   temporary seeded test environment. Every test run also walks through each
   page as each test person, once right after publish (no data, no role
   assignments) and once after the tests. Open the screenshots
   (`openbase review` / `openbase_review`) and ask:
   can the first person who opens the app - usually a workspace admin - get
   started, and does everyone see what they need or what to do next? Fix it
   before you show the app. To click through a build yourself - interactions,
   states, motion - open it with `openbase_try` / `openbase try`: a 30-minute
   sandbox with `seed.json` and the test people, one link per person that
   needs no sign-in, plus a `visitor` link when the app opens pages or data
   to visitors. The preview URL needs an OpenBase.one login;
   `openbase preview-url` gives a visitor link to the preview build and the
   public live address of a visitor-open app.
6. **Hand it to the assistant.** Each person's assistant uses the app with
   their rights and without screens, so it needs actions for everything the
   screens can do (`openbase_guide("assistant")`). For every scenario, tell
   the assistant what the person would say, in their words, with
   `openbase_assistant` / `openbase ask "…"`. It runs in a sandbox of the
   build as a test person, and you get back every step it took. Where it
   searches in vain, takes detours, fails or gives up, fix the actions, their
   descriptions or what they return, and ask again. Results the person should
   see, such as a dashboard or a metric, can come with the app's own live
   widget in the chat (`_widget: widget(name, props)`, `openbase_guide("ui")`).
7. **Publish** only when the person you work for asks for it.

## Screens

People use the app on a computer and in the OpenBase.one mobile app; both draw
the same components natively. Make every page as good on each device as the
best software people know there - on a computer menus, right-click, dialogs,
drag and drop and keyboard shortcuts; on a phone what good phone apps do. The
walkthrough shows you both. `Canvas` is only for drawing surfaces the
components cannot show. See
`openbase_guide("ui")`.

Much of what good software does the shell does by itself: the component
documentation says what under "The shell handles", and
`openbase_guide("shell")` says what the shell owns, what an app brings and
what the platform cannot do yet. Before you report that something is
missing, search the guide, read the component's documentation and try it in
a sandbox; the walkthrough lists what it cannot show. What is still missing
then, tell the person you work for, with what you need and why the
components cannot do it.

## Speed

Every `ctx` call is a round trip in a transaction of its own, so an action
costs about as many calls as it makes, plus the calls of every trigger its
writes fire. Write code that makes few calls from the first line; read
`openbase_guide("performance")` before you write a loop over records, a
trigger, an import, a sync or a screen with lists.

- No `ctx` call inside a loop: related records come from one `list` with
  `{ id: { in: ids } }`.
- Each record and setting is read once per action or trigger run and passed
  on, never read again by a helper.
- Writes that change nothing are skipped; records that belong together go in
  one `ctx.db.atomic`.
- Batch, page and step sizes come from `pageSize(ctx, n)`, so a test crosses
  a page with `TEST_PAGE_SIZE + 1` records.
- No test is slow by design. A slow test means an action makes too many calls
  or the test makes too many records: fix that, never the time limit.
- One scenario per test, at most one `[S…]` tag: several small, targeted tests
  instead of one long story. About 30 lines, 15 awaited steps and 2 settles at
  most; never wait on real time.
- No `ctx` call inside a loop: read related records with one `list` and `in`,
  write with one `atomic`.

## Language

Build the app in the language of the person you build it for: the language
they write to you in. That is the app's language.

- Set `language` in `defineApp` to its tag (`de`, `pl`, `pt-BR`; the
  template starts with `en`).
- Keep every word people see in `strings/<language>.json`, never in code:
  titles, labels, buttons, placeholders, empty states, errors and
  notifications. Read them with `useStrings(strings)` on screens and
  `strings.for(person.language ?? person.locale)` on the server. For someone
  who writes in German, rename `strings/en.json` to `strings/de.json`,
  translate it, and pass `'de'` to `defineStrings` in `shared/strings.ts`.
- Write the store page (`store/<language>/`), collection and field labels and
  action titles in the same language.
- More languages are welcome as more complete files, words only, with the
  same keys and placeholders. People can also add their own as language
  packs, but only when the words are in `strings/`. See
  `openbase_guide("ui")` (Languages) and `openbase_guide("store")`.

## Binding rules

Gates are part of the build and the publish step; they cannot be skipped.

The screens are one client among several: each person's assistant and the
tests use the same data API. What must always hold lives in the manifest or
in an action; the screens show records and call actions and transitions.

- `write-surface`: records change only through actions and transitions unless
  their collection declares `writes: 'direct'`; the platform enforces this for
  every call, whatever the app's own code does. Declare `direct` only where
  people edit records freely on their screens.
- `gate-frontend-logic`: screen code does not change data several times in one
  handler, once per item in a loop, or save values it calculated itself. That
  is one action.
- `ui-no-dom`: app UI uses no browser APIs (`document`, `window`, browser
  storage, `navigator`, `fetch`, `react-dom`) outside `src/canvas/`; on the
  phone it runs without a browser. The finding names the SDK way.
- Design rules name what enforces them (`enforcedBy`: an action, a transition,
  a field, a declared unique key - `collection.unique` or
  `collection.unique(field,field)` -, or a collection's access, lifecycle or
  journal). A rule only the screens enforce does not hold.
- Every test run reports who can change which records directly; the review
  shows it to the person you work for.
- `gate-data-model`: balances are journals, no copies next to references, no
  lists in json fields.
- `gate-access`: personal data has record access rules; transitions on owned
  records say who runs them (`by`); every role grants something.
- `action-contracts`: every action has a description, an effect and its input.
  Each person's assistant does in the app what that person can do on its
  screens, and it only knows actions that describe themselves. Give write
  actions a `title` too: a short name in the app's language ("Quelle
  erkunden", at most 80 characters) that the person's approval card shows;
  the description is for the assistant.
  `assistant-ready` warns where it still cannot see, change or tell apart
  what the screens offer.
- Publish: latest test run green, every action and transition exercised by it
  (measured by the platform), latest design confirmed, every scenario proven
  by a passing test, and the UI walkthrough found no errors (one the runner
  could not finish counts as not run: run `openbase test` again).

If a gate seems wrong for your case, tell the person you work for - do not
work around it (no renamed fields, no logic moved to hide it from a check).

## Commands

```bash
npx openbase store "…"    # search ready-made App Store apps before building new
npx openbase design       # submit design.json, write domain.md
npx openbase dev          # local UI + backend against preview data
git commit -am "…"        # deploys only include committed changes
npx openbase deploy       # build + checks + gates -> preview
npx openbase test         # tests in a fresh test environment, with coverage
npx openbase review       # UI walkthrough of that run: findings + screenshots
npx openbase inspect      # desktop & phone screenshots + runtime/canvas errors in a seeded sandbox
npx openbase try          # sandbox links to click through a build, no sign-in
npx openbase preview-url  # the app's addresses: member, visitor preview, public live
npx openbase ask "…"      # the person's assistant on a sandbox: its steps and answer
npx openbase status       # deployments, checks, tests, publish gate
npx openbase publish      # live for the workspace (only when asked)
```

MCP tools (`.cursor/mcp.json`): `openbase_design`, `openbase_guide`,
`openbase_reference`, `openbase_store`, `openbase_install`, `openbase_contracts`, `openbase_deploy`, `openbase_status`,
`openbase_build_log`, `openbase_inspect`, `openbase_run_tests`,
`openbase_test_results`, `openbase_review`, `openbase_try`, `openbase_assistant`,
`openbase_preview_url`, `openbase_docs`, `openbase_ai_models`.

When `openbase_status` lists `updates`, install the newer SDK as it says,
then deploy and run the tests before you continue.

## Test environment

Five people - `admin`, `manager`, `employee`, `colleague`, `member` - and a
fixed org chart: `manager` leads the other three employees. Every run starts
empty; assign app roles inside the test as `admin`.

Sandboxes (`openbase try`, `openbase ask`) and `openbase seed` load the
records of `seed.json`, in order, without access checks or triggers. A record
that later records refer to gets a `key`; `"$key:<name>"` in a later record's
data becomes its id. A record with a lifecycle starts in the initial state
unless it lists `transitions` to run after the insert, so sample content can
start published (`openbase_guide("acceptance")`). Existing content goes into
the live app the same way: `openbase seed --live --file import.json` with a
key that may publish, after the first publish. Images and videos come along
in the file's `files`, named in records as `"$file:<key>"`.
