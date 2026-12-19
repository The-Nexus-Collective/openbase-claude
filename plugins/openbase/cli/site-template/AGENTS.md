# Website: __APP_NAME__

This repository is a **free, independent website** hosted on OpenBase.one. It
is not an OpenBase app. There is **no SDK, no manifest, no data model, no
backend actions and no visitor shell**. OpenBase only builds the site and
hosts the files, and gives you git, preview, live and custom domains. The app
that holds this website (for example OpenWebsite) is the screen where a person
manages it and makes it live.

Build the site however you like. Plain HTML, CSS and JavaScript (as this
starter does), or any framework — Astro, Vite, Next export, Hugo, Eleventy,
SvelteKit static, and so on. Do not add `@openbase/app-sdk`, `openbase.app.ts`,
`server/index.ts` or OpenBase UI components; those make an app, not a website.

## This starter

- `src/` holds the pages: `index.html`, `404.html`, `styles.css`, `main.js`.
- `npm run build` runs `build.mjs`, which copies `src/` to `dist/`.
- `openbase.site.json` tells the platform to serve `dist/`.

When you switch to a framework, replace the `build` script with the
framework's build and point `output` at the folder it writes.

## How the platform builds it

On every push to `main` the platform checks out the commit and:

1. Requires a `package.json`. It installs the dependencies (`npm ci` with a
   `package-lock.json`, otherwise `npm install`, with install scripts off).
2. Runs the build **without network**: `npm run build`, or the `build` command
   you set in `openbase.site.json`. Everything the site needs must be in the
   repository or installed as a dependency.
3. Serves the **output folder**: the `output` you set in `openbase.site.json`,
   otherwise the first of `dist`, `build`, `out`, `.output/public`, `public`,
   `_site`, `www` that exists.

There are limits on the number of files and their size. `.git`,
`node_modules`, `.env` files and key files (`*.pem`, `*.key`, `id_rsa*`, …)
are never collected from the output and never served.

### `openbase.site.json`

All fields are optional:

```jsonc
{
  "build": "npm run build", // the build command
  "output": "dist",         // the folder to serve; auto-detected if unset
  "spa": false,             // true: unknown paths serve index.html (single-page app)
  "contracts": {
    "asks": ["job@1"],           // contracts this website reads as a visitor
    "calls": ["job@1.apply"]     // contract actions visitors may cause (must be public at the holder)
  }
}
```

## Company data from apps (contracts)

A website may show and accept data that apps of the workspace open to
visitors. List those contracts under `contracts.asks` / `contracts.calls`
above. In the browser (or a static page with a form):

```js
import { actions, contracts } from '@openbase/web'

const { items, withdrawn } = await contracts.list('job@1', { state: 'open' })
await contracts.call('job@1', 'apply', { name, email, jobId })

// Or a plain form without JavaScript:
const form = actions.form('job@1.apply', { next: '/thanks' })
```

Requests go to `/_openbase/contracts/...` on the website's own address. Only
what the holding app opens to visitors is readable; only actions marked
`public: true` may be called. Use `openbase_contracts` (MCP) to see which
contracts the workspace holds.

## How it is served

- **Clean URLs:** `/about` serves `about.html` or `about/index.html`; a folder
  or the root serves its `index.html`.
- **404:** an unknown path serves your `404.html` with status 404. With
  `"spa": true` an unknown path serves `index.html` instead.
- **Links and assets:** use root-absolute paths (`/styles.css`, `/img/a.png`)
  or relative ones. The site is at the root of its address.
- **Static files:** `GET` and `HEAD` serve the built files. Contract reads and
  calls use `/_openbase/contracts/...` on the same origin; `/api` stays closed.
- **Search engines:** previews and the free platform addresses are not
  indexed; a verified custom domain of the website is.

## Consent and third-party snippets

On a verified custom domain, an admin can approve analytics or marketing
snippets for the domain in the app that manages it. The platform injects them
into every HTML page once the visitor has allowed their category. **You draw
the consent banner.** Load the helper and use it:

```html
<script src="/__openbase/consent.js"></script>
<script>
  openbaseConsent.get().then((state) => {
    // state.categories: the categories the approved snippets need
    // state.granted: the visitor's answer, or null if not asked yet
    if (state.categories.length && state.granted === null) showYourBanner(state)
  })
  // when the visitor chooses:
  // openbaseConsent.set(['statistics', 'marketing']) or openbaseConsent.set([])
  openbaseConsent.onChange((state) => {
    /* re-render your banner */
  })
</script>
```

Without approved snippets `state.categories` is empty and you show nothing; on
the free platform address there is no consent to ask for. See `src/main.js`
for a working example.

## Contact form

OpenWebsite can mount itself at `/_ow/` on the website's custom domain, so a
contact form can post to its public endpoint without a key or CORS:

```js
fetch('/_ow/api/v1/submitContact', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ name, email, message }),
})
```

Remove the form if the website is not managed by OpenWebsite or has no
contact collection.

## Working loop

```bash
npm run build        # build locally and open dist/index.html to check
git commit -am "…"   # only committed changes are built
openbase deploy      # push + the platform builds and hosts the preview
openbase try         # open the build in a browser, no sign-in
```

The website goes live in the app that manages it. `openbase test`,
`openbase design` and `openbase review` are for apps and are not needed for a
website.
