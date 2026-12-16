# imap-demo

Static browser demo of `@dyanet/imap`'s MIME header parsing, deployed to
Cloudflare Workers: **https://imap-demo.dyanet.workers.dev**

Paste raw headers, choose a sample, or drop an `.eml` file into the editor.
Switch between the parsed fields, RFC 2047 decoding, and Content-Type
parameters. **Copy JSON** copies the selected view. Repeated headers stay
separate in the results and become arrays in the JSON.

Parsing runs in the browser. The demo reads only the start of a file and stops
at the first blank line. Headers are limited to 64 KiB and 512 unfolded lines.
The page does not upload or save messages. Headers can contain private data,
so check the results before sharing them.

## What it demonstrates, and what it deliberately doesn't

Only `src/mime` and `src/encoding` are bundled — not the package root.

The root pulls in the IMAP client itself, which opens TCP connections via
`net`/`tls`. That has no meaning in a browser, and pretending otherwise
would make the page a lie. The MIME and encoding modules are pure
string/byte manipulation, and they're the part of this library a static
page can honestly show working.

The separate [Gmail viewer](../gmail-viewer/README.md) runs locally as an
Express server with OAuth and filesystem-backed sessions.

## Build

```bash
npm ci
npm run build     # creates dist/ with the UI and mime.js
npm test          # rebuilds and tests the browser bundle with Node.js
```

`build.mjs` bundles `../../src/mime/index.ts` with esbuild, straight from
TypeScript. A bundler is needed here (unlike a pure-ESM package) because
`@dyanet/imap` compiles to CommonJS, which browsers can't load from a
`<script type="module">`.

### The Buffer shim

The MIME and encoding modules use Node's `Buffer` global — five operations
in total (`Buffer.from` with `base64`/`utf-8`/bytes, and `toString` with
`base64`/an encoding label). `buffer-shim.js` satisfies exactly those over
`atob`/`btoa` and `TextDecoder`, and esbuild injects it at build time.

It's about twenty lines. A full Buffer polyfill would have been an order of
magnitude larger than the library being demonstrated, which rather defeats
the point. The shim is demo scaffolding — it is not part of
`@dyanet/imap` and is not a general-purpose `Buffer`.

## Deploy

Automatic on push to `main` via
[`.github/workflows/deploy-imap-demo.yml`](../../.github/workflows/deploy-imap-demo.yml),
which runs the package's test suite first — the demo bundles library
source, so a change that breaks the parsers should stop the deploy.

Requires `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` repo secrets;
without them the workflow builds and then skips the deploy with a notice
rather than failing.

By hand:

```bash
npm run deploy
```

## Why Workers and not Pages

Cloudflare publishes a one-way [migrate from Pages to Workers][migrate]
guide and has deprecated Workers Sites in favour of Workers Assets, so a
new Pages project would be starting on the wrong side of a migration.
`wrangler.jsonc` has no `main` field — assets-only, so requests are served
straight from the asset store with no Worker script and no per-request
compute.

[migrate]: https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/
