import { headerBlock, inspect, readMessage } from "./headers.js";

const samples = [
  [
    "From: =?utf-8?Q?Andr=C3=A9_M=C3=BCller?= <andre@example.com>",
    "To: team@example.com",
    "Subject: =?utf-8?B?4oCcUXVhcnRlcmx5IHJlcG9ydOKAnSDigJQgZmluYWw=?=",
    "Date: Wed, 5 Aug 2026 09:14:22 +0200",
    'Content-Type: text/plain; charset="utf-8"',
  ],
  [
    "From: sender@example.com",
    "Subject: A long subject split",
    "  across three lines",
    "  by the sending mail client",
    "Received: from relay.example.com by inbox.example.com",
    "Received: from sender.example.com by relay.example.com",
    "Content-Type: multipart/mixed;",
    '\tboundary="----=_Part_4823_1029384756"',
  ],
  [
    "From: notifications@example.com",
    "Subject: Invoice attached",
    'Content-Type: multipart/mixed; boundary="simple-boundary-42"',
    "MIME-Version: 1.0",
  ],
  [
    "Subject: =?iso-8859-1?Q?Caf=E9_r=E9union?= and =?utf-8?B?8J+Ygg==?=",
    "From: =?utf-8?Q?=E6=9D=B1=E4=BA=AC?= <tokyo@example.jp>",
    "Content-Type: text/html; charset=iso-8859-1",
  ],
].map(lines => lines.join("\n"));

const input = document.querySelector("#input");
const editor = document.querySelector(".editor");
const file = document.querySelector("#file");
const clear = document.querySelector("#clear");
const copy = document.querySelector("#copy");
const output = document.querySelector("#output");
const notice = document.querySelector("#notice");
const size = document.querySelector("#size");
const summary = document.querySelector("#summary");
const method = document.querySelector("#method");
const buttons = document.querySelectorAll(".samples button");
const views = document.querySelector(".views");
const methods = { headers: "parseHeaders()", words: "decodeEncodedWords()", type: "parseContentType()" };
let result;
let revision = 0;
let currentJSON = "";
let copyTimer;

// Keep all message content as text, including decoded strings that look like HTML.
function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function render(error) {
  const view = views.querySelector(":checked").value;
  method.textContent = methods[view];
  output.replaceChildren();
  output.scrollTop = 0;
  clearTimeout(copyTimer);
  copy.querySelector("span").textContent = "Copy JSON";
  copy.disabled = true;
  currentJSON = "";

  if (error || !result || !Object.keys(result.headers).length) {
    summary.textContent = error ? "Check input" : "0 headers";
    output.append(element("p", error || (input.value.trim()
      ? "No headers found. Each field needs a name followed by a colon and a value."
      : "Paste headers, open a file or select a sample to get started.")));
    return;
  }

  const list = document.createElement("dl");
  function row(name, value, original) {
    const item = document.createElement("div");
    const field = element("dd", value);
    if (original) field.prepend(element("code", original));
    item.append(element("dt", name), field);
    list.append(item);
  }

  if (view === "headers") {
    for (const [name, value] of Object.entries(result.headers)) {
      for (const entry of Array.isArray(value) ? value : [value]) row(name, entry);
    }
    const count = list.childElementCount;
    summary.textContent = count + (count === 1 ? " header" : " headers");
  } else if (view === "words") {
    for (const { field, encoded, decoded } of result.words) row(field, decoded, encoded);
    summary.textContent = result.words.length + " decoded";
    if (!result.words.length) {
      output.append(element("p", "No encoded words in these headers. Try the Mixed charsets sample."));
    }
  } else if (result.type) {
    const { type, subtype, params } = result.type;
    row("media type", type + "/" + subtype);
    row("type", type);
    row("subtype", subtype);
    for (const [name, value] of Object.entries(params)) row(name, value);
    summary.textContent = "First Content-Type";
  } else {
    summary.textContent = "No content type";
    output.append(element("p", "No Content-Type field found. Try the Multipart sample."));
  }

  if (list.childElementCount) {
    output.append(list);
    currentJSON = JSON.stringify(result[view], null, 2);
    copy.disabled = false;
  }
}

function update() {
  revision++;
  notice.textContent = "";
  clear.disabled = !input.value;
  buttons.forEach((button, i) => button.setAttribute("aria-pressed", input.value === samples[i]));
  try {
    result = inspect(input.value);
    size.textContent = result.bytes + " bytes";
    render();
  } catch (error) {
    result = null;
    size.textContent = "";
    render(error.message);
  }
}

function replace(text) {
  input.value = text;
  input.scrollTop = 0;
  update();
}

buttons.forEach((button, i) => button.addEventListener("click", () => replace(samples[i])));
clear.addEventListener("click", () => {
  replace("");
  input.focus();
});
input.addEventListener("input", update);
views.addEventListener("change", () => {
  notice.textContent = "";
  if (result) render();
  else update();
});

input.addEventListener("paste", event => {
  const text = event.clipboardData?.getData("text/plain");
  if (!text) return;
  const sample = samples.includes(input.value) && input.selectionStart === input.selectionEnd;
  try {
    const block = headerBlock(text);
    const hasBody = /\r?\n\r?\n|\r\r/.test(text);
    // Keep native editing and undo behavior for an ordinary paste into a field.
    if (!sample && !hasBody) return;
    event.preventDefault();
    if (sample) replace(block);
    else {
      input.setRangeText(block, input.selectionStart, input.selectionEnd, "end");
      update();
    }
    if (hasBody) notice.textContent = "Message body omitted.";
  } catch (error) {
    event.preventDefault();
    notice.textContent = error.message;
  }
});

async function loadFile(message) {
  if (!message) return;
  if (!/\.eml$/i.test(message.name) && message.type !== "message/rfc822") {
    notice.textContent = "Choose an .eml message file.";
    return;
  }
  const request = ++revision;
  try {
    const block = await readMessage(message);
    if (request !== revision) return;
    replace(block);
    notice.textContent = "Only the headers were loaded.";
  } catch (error) {
    if (request === revision) notice.textContent = error.message;
  }
}

document.querySelector("#open").addEventListener("click", () => file.click());
file.addEventListener("change", () => {
  loadFile(file.files[0]);
  file.value = "";
});
editor.addEventListener("dragover", event => {
  if (event.dataTransfer.types.includes("Files")) {
    event.preventDefault();
    editor.classList.add("dragging");
  }
});
editor.addEventListener("dragleave", () => editor.classList.remove("dragging"));
editor.addEventListener("drop", event => {
  editor.classList.remove("dragging");
  if (event.dataTransfer.files.length) {
    event.preventDefault();
    loadFile(event.dataTransfer.files[0]);
  }
});

copy.addEventListener("click", async () => {
  const selection = currentJSON;
  const label = copy.querySelector("span");
  clearTimeout(copyTimer);
  label.textContent = "Copy JSON";
  notice.textContent = "";
  try {
    await navigator.clipboard.writeText(selection);
    if (selection !== currentJSON) return;
    label.textContent = "Copied";
    copyTimer = setTimeout(() => { label.textContent = "Copy JSON"; }, 1800);
  } catch {
    if (selection !== currentJSON) return;
    notice.textContent = "Clipboard access unavailable. Select the results to copy them manually.";
  }
});

replace(samples[0]);
