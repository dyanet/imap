# @dyanet/imap

[![CI](https://github.com/dyanet/imap/actions/workflows/ci.yml/badge.svg)](https://github.com/dyanet/imap/actions/workflows/ci.yml)
[![Coverage](./.github/badges/coverage.svg)](https://github.com/dyanet/imap/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/@dyanet/imap.svg)](https://www.npmjs.com/package/@dyanet/imap)
[![npm downloads](https://img.shields.io/npm/dm/@dyanet/imap.svg)](https://www.npmjs.com/package/@dyanet/imap)
[![GitHub Packages](https://img.shields.io/badge/GitHub%20Packages-%40dyanet%2Fimap-2a1f18)](https://github.com/dyanet/imap/pkgs/npm/imap)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

`@dyanet/imap` is a Promise-based IMAP client for **Node.js 22+** with strict TypeScript types and no runtime dependencies. It supports password and OAuth2 authentication, MIME parsing, live updates and incremental sync.

## Try the Cloudflare demo

[**Open the email header parser**](https://imap-demo.dyanet.workers.dev/) in your browser. No installation or mailbox sign-in is required. The page parses headers locally. It cannot read your inbox or send mail.

1. Select **Multipart**. Look for the media type `multipart/mixed` and the boundary `simple-boundary-42`.
2. Replace everything in **Raw headers** with these two lines.

   ```text
   Subject: =?UTF-8?Q?Caf=C3=A9?=
   Content-Type: multipart/mixed; boundary="demo-42"
   ```

3. Check that `parseHeaders()` shows the subject **Café**. `decodeEncodedWords()` shows how the encoded text changed. `parseContentType()` separates `multipart/mixed` from the boundary `demo-42`.
4. Change `demo-42` to `demo-99`. The result updates as you type.

**To test your own message**, open its original source. In Gmail, use [More → Show original](https://support.google.com/mail/answer/29436?hl=en). Copy just the headers above the first blank line, remove private details and paste them into **Raw headers**. Keep passwords and tokens out of the editor.

The [demo in this repository](./examples/imap-demo/README.md) also supports opening `.eml` files and copying the results as JSON.

## Installation

```bash
npm install @dyanet/imap
```

## Quick Start

Set `IMAP_HOST`, `IMAP_USER` and either `IMAP_ACCESS_TOKEN` or `IMAP_PASSWORD` in your environment. See [provider setup](#try-it-against-your-own-mailbox). Save this as `inbox.mjs` and run `node inbox.mjs` to read up to five unread subjects without marking messages as read.

```js
import { ImapClient, parseHeaders } from '@dyanet/imap';

const {
  IMAP_HOST: host,
  IMAP_USER: user,
  IMAP_ACCESS_TOKEN: accessToken,
  IMAP_PASSWORD: password
} = process.env;
if (!host || !user || (!accessToken && !password)) {
  throw new Error('Set IMAP_HOST, IMAP_USER and IMAP_ACCESS_TOKEN or IMAP_PASSWORD');
}

const auth = accessToken ? { xoauth2: { user, accessToken } } : { password };
const client = await ImapClient.connect({ imap: { host, user, ...auth } });
client.on('error', err => console.error(err.message));

try {
  const box = await client.openBox('INBOX', true); // read-only
  const uids = await client.search(['UNSEEN']);
  console.log(box.messages.total, 'messages,', uids.length, 'unread');

  const messages = uids.length
    ? await client.fetch(uids.slice(-5), { bodies: ['HEADER'] })
    : [];
  for (const message of messages) {
    const header = message.parts.find(part => part.which === 'HEADER');
    if (!header) continue;
    const fields = parseHeaders(header.body.toString());
    console.log(message.uid, fields.get('subject') ?? '(no subject)');
  }
} finally {
  await client.end();
}
```

`parseHeaders(raw)` unfolds continuation lines, decodes RFC 2047 words and returns a `Map` with lowercase keys. Repeated fields become arrays. You can also import `parseHeaders`, `decodeEncodedWords` and `parseContentType` from `@dyanet/imap/mime`.

## Try it against your own mailbox

Use your full email address as `IMAP_USER`. Keep credentials out of source control.

| Provider | `IMAP_HOST` | Authentication for the quick start |
| --- | --- | --- |
| Gmail | `imap.gmail.com` | Use a [Google OAuth2 token](https://developers.google.com/workspace/gmail/imap/xoauth2-protocol) with the `https://mail.google.com/` scope. Eligible accounts with [2-Step Verification](https://support.google.com/accounts/answer/185833) can use an [app password](https://myaccount.google.com/apppasswords) in `IMAP_PASSWORD`. |
| [Outlook.com](https://support.microsoft.com/en-US/Outlook/pop-imap-and-smtp-settings-for-outlook-com) or Microsoft 365 | `outlook.office365.com` | Enable IMAP for the mailbox. Register a Microsoft Entra app, grant delegated `IMAP.AccessAsUser.All` and obtain an access token with the [OAuth2 authorization code flow](https://learn.microsoft.com/en-us/exchange/client-developer/legacy-protocols/how-to-authenticate-an-imap-pop-smtp-application-by-using-oauth). |

### Local Gmail viewer

To test sign-in and inbox access, run the [Gmail viewer](./examples/gmail-viewer/README.md) locally from a [copy of this repository](https://github.com/dyanet/imap). This Express app supports Gmail only.

1. In [Google Cloud Console](https://console.cloud.google.com/apis/credentials), enable the Gmail API. Create a **Web application** OAuth client with `http://localhost:3000/callback` as an authorized redirect URI.
2. From the repository root, run `cd examples/gmail-viewer` and `npm ci`. Copy `.env.example` to `.env` and set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
3. Run `npm run dev`, open [localhost:3000](http://localhost:3000/) and sign in. Use `npm run verify` to type-check, or `npm run build` followed by `npm start` to run a compiled build.

## API Reference

### Configuration

`ImapClient.connect({ imap: { host, user, ...auth } })` returns a connected client. Supply `password` or `xoauth2: { user, accessToken }`. All options below belong inside `imap`.

| Option | Default | Purpose |
| --- | --- | --- |
| `port`, `tls` | `993`, `true` | Connect over TLS. Specify the port if different. |
| `tlsOptions` | Node TLS defaults | Configure `ca`, `cert`, `key` or `servername`. Keep `rejectUnauthorized` enabled. |
| `connTimeout`, `authTimeout` | `30000` ms each | Connection and authentication timeouts. |

### ImapClient

Open a mailbox before working with its messages. These methods return promises. Message operations use UIDs, which are distinct from sequence numbers.

| Call | Result |
| --- | --- |
| `getBoxes()` | A hierarchical `MailboxTree`. |
| `openBox(name, readOnly = false)` | A `Mailbox` with message counts, flags, `uidvalidity` and `uidnext`. |
| `addBox(name)`, `renameBox(from, to)`, `delBox(name)` | Create, rename or delete a mailbox. |
| `search(criteria)` | Matching UIDs (`number[]`). |
| `search(criteria, options)` | Matching messages (`Message[]`) with the requested fetch options. |
| `fetch(source, options)` | Messages for a UID array or a UID set such as `'1:5,9'`. |
| `addFlags(uids, flags)`, `delFlags(uids, flags)` | Add or remove flags such as `['\\Seen']`. |
| `copy(uids, destination)`, `move(uids, destination)` | Both copy messages. `move` also marks the originals `\Deleted`. |
| `expunge()` | **Permanently removes all messages marked `\Deleted` in the selected mailbox.** |
| `end()` | Send LOGOUT and close the connection. |

Check `client.isConnected` and `client.selectedMailbox` (`Mailbox` or `null`). Listen for `error` and `close`. Standard flags include `\Seen`, `\Answered`, `\Flagged`, `\Deleted` and `\Draft`.

### Search Criteria

Combine criteria with AND. For example, `await client.search(['UNSEEN', ['FROM', 'example.org'], ['SUBJECT', 'Invoice']])` returns UIDs for unread invoices from matching senders.

| Argument | Criteria |
| --- | --- |
| No value | `ALL`, `NEW`, `OLD`, `RECENT`, `SEEN`, `UNSEEN`, `FLAGGED`, `UNFLAGGED`, `ANSWERED`, `UNANSWERED`, `DELETED`, `UNDELETED`, `DRAFT`, `UNDRAFT` |
| Text | `FROM`, `TO`, `CC`, `BCC`, `SUBJECT`, `BODY`, `TEXT` |
| `Date` | `SINCE`, `BEFORE`, `ON` for internal dates or `SENTSINCE`, `SENTBEFORE`, `SENTON` for sent dates |
| Size in bytes | `LARGER`, `SMALLER` |
| UID set or header match | `['UID', '5:20']`, `['HEADER', 'List-Id', 'news']` |

### Fetch Options

`fetch` requests UIDs and flags by default. Use `struct`, `envelope` and `size` to request extra metadata. Fetches use `BODY.PEEK` to preserve read status unless you set `markSeen: true`. Pass one string or an array to `bodies`.

| `bodies` | Content |
| --- | --- |
| `'HEADER'`, `'TEXT'`, `['']` | Headers, body or entire message, respectively |
| `'HEADER.FIELDS (FROM SUBJECT DATE)'` | Only the named fields |
| `'HEADER.FIELDS.NOT (BCC)'` | All fields except those named |
| `'1'`, `'1.2'`, `'1.HEADER'`, `'1.TEXT'` | A MIME part, nested part or sections of an embedded message |

## Extended Capabilities

Check `hasCapability('IDLE')`, `hasCondstore()` or `hasQresync()`. `getCapabilities()` returns the cached `Set<string>`. Use `await client.refreshCapabilities()` to query the server again.

### IDLE (RFC 2177)

With a mailbox open, `watch()` uses `idle()` when available and falls back to polling every 30 seconds. Both methods return an `IdleController`. For a single NOOP check, `await client.poll()` returns an array of `IdleNotification` objects.

```js
const watcher = await client.watch({ pollInterval: 30_000 });
watcher.on('exists', count => console.log('Total messages', count));
watcher.on('expunge', seqno => console.log('Removed sequence', seqno));
watcher.on('fetch', update => console.log(update.seqno, update.flags));
watcher.on('error', err => console.error(err.message));
```

When you finish watching, call `await watcher.stop()` before issuing other commands.

### CONDSTORE and QRESYNC (RFC 7162)

Save the mailbox’s `uidvalidity` and `highestModseq` (`bigint`) after a successful sync. On reconnect, check that UID validity still matches before reusing cached UIDs.

- **CONDSTORE** requests changes since the saved modification sequence with `await client.fetch('1:*', { modseq: true, changedSince: lastKnownModseq })`.
- **QRESYNC** reopens the mailbox with `await client.openBoxWithQresync('INBOX', { uidValidity, lastKnownModseq }, true)`. The result includes `mailbox`, removed UIDs in `vanished` and the `vanishedEarlier` flag. If there is no saved state or UID validity changed, start a full sync.

## Error Handling

Catch rejected promises and handle the client’s `error` event. All library errors below extend `ImapError` and include `code` and `source`.

| Error | Details |
| --- | --- |
| `ImapProtocolError` | Server NO/BAD response in `serverResponse` and optional `command` |
| `ImapNetworkError` | `host`, `port` and optional underlying `cause` |
| `ImapParseError` | Malformed response in `rawData` |
| `ImapTimeoutError` | `operation` and `timeoutMs` |

## Migration from imap-simple

Moving from [imap-simple](https://www.npmjs.com/package/imap-simple) or [node-imap](https://www.npmjs.com/package/imap)? Keep the `{ imap: { … } }` configuration from imap-simple and replace `imapSimple.connect(config)` with `await ImapClient.connect(config)`. Use the Promise methods above for callback-based code. Check the two `search` return types and the `Map` returned by `parseHeaders` when migrating.

## TypeScript Support

Import types such as `ImapConfig`, `TlsOptions`, `Mailbox`, `MailboxTree`, `Message`, `MessagePart`, `SearchCriteria`, `FetchOptions`, `Envelope`, `BodyStructure` and `Address` from `@dyanet/imap`. See the [full type list](./src/types/index.ts).

## Architecture

`ImapClient` delegates to command builders and response parsers. The protocol layer handles tags and literals over Node’s TCP/TLS transport. The library uses built-ins such as `net`, `tls`, `crypto` and `events` and targets a bundle under 50 KB.

## License

[MIT](./LICENSE)
