import assert from "node:assert/strict";
import test from "node:test";
import { headerBlock, inspect, readMessage } from "./dist/headers.js";

test("decodes Q and Base64 words in folded headers with the browser bundle", () => {
  const raw = "From: =?iso-8859-1?Q?Andr=E9?=\r\nSubject: Hello\r\n\t=?utf-8?B?5p2x5Lqs?=";
  const parsed = inspect(raw);
  assert.deepEqual(parsed.headers, { from: "André", subject: "Hello 東京" });
  assert.deepEqual(parsed.words.map(word => word.decoded), ["André", "Hello 東京"]);
});

test("keeps repeated fields separate and inspects the first Content-Type", () => {
  const raw = [
    "Received: first, with comma", "received: second",
    "Content-Type: multipart/mixed;", '  boundary="part-1"', "Content-Type: text/plain",
  ].join("\n");
  const parsed = inspect(raw);
  assert.deepEqual(parsed.headers.received, ["first, with comma", "second"]);
  assert.deepEqual(parsed.type, { type: "multipart", subtype: "mixed", params: { boundary: "part-1" } });
});

test("stops at a blank line even if the body looks like headers", () => {
  for (const newline of ["\r\n", "\n", "\r"]) {
    const parsed = inspect(["Subject: Inbox", "", "To: other@example.org", "Body: =?utf-8?Q?text?="].join(newline));
    assert.deepEqual(parsed.headers, { subject: "Inbox" });
    assert.deepEqual(parsed.words, []);
    assert.equal(parsed.type, null);
  }
});

test("treats a leading blank line as an empty header block", async () => {
  for (const newline of ["\r\n", "\n", "\r"]) {
    const message = newline + "Subject: body text";
    assert.equal(headerBlock(message), "");
    assert.deepEqual(inspect(message).headers, {});
    assert.equal(await readMessage(new Blob([message])), "");
  }
});

test("bounds file reads without loading attachments or silently truncating oversized headers", async () => {
  const max = 64 * 1024;
  const exact = "X: " + "a".repeat(max - 3);
  const file = new Blob(["\uFEFF", exact, "\r\n\r\n", "body".repeat(max)]);
  assert.equal(await readMessage(file), exact);
  await assert.rejects(readMessage(new Blob([exact + "b"])), /64 KiB/);
  assert.throws(() => headerBlock("é".repeat(max / 2 + 1)), /64 KiB/);
  assert.throws(() => inspect(Array(513).fill("X: a").join("\n")), /512/);
});

test("empty input produces no data and field names remain ordinary JSON keys", () => {
  assert.deepEqual(inspect("").headers, {});
  const { headers } = inspect("__proto__: text\nconstructor: value\nSubject: <b>preview</b>");
  assert.equal(Object.getPrototypeOf(headers), Object.prototype);
  assert.equal(headers["__proto__"], "text");
  assert.equal(headers.subject, "<b>preview</b>");
});
