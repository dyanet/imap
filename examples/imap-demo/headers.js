import { decodeEncodedWords, parseContentType, parseHeaders, unfoldHeaders } from "./mime.js";

const LIMIT = 64 * 1024;
const encoder = new TextEncoder();

// Never pass the message body to the parser, even if it contains header-like text.
export function headerBlock(text) {
  const end = text.search(/^(?:\r\n|\n|\r)|\r?\n\r?\n|\r\r/);
  const raw = end === -1 ? text : text.slice(0, end);
  if (raw.length > LIMIT || encoder.encode(raw).length > LIMIT) {
    throw new Error("Headers exceed 64 KiB. Paste just the fields you want to inspect.");
  }
  return raw.replace(/\r\n?/g, "\n");
}

export async function readMessage(file) {
  // Allow room for a UTF-8 BOM and the entire CRLF separator at the limit.
  return headerBlock(await file.slice(0, LIMIT + 7).text());
}

export function inspect(text) {
  const block = headerBlock(text);
  const lines = unfoldHeaders(block).split("\n");
  if (lines.length > 512) {
    throw new Error("More than 512 header lines. Try a smaller selection.");
  }

  const headers = parseHeaders(block);
  const words = [];
  for (const line of lines) {
    const colon = line.indexOf(":");
    if (colon < 1) continue;
    const encoded = line.slice(colon + 1).trim();
    const decoded = decodeEncodedWords(encoded);
    if (encoded !== decoded) {
      words.push({ field: line.slice(0, colon).trim().toLowerCase(), encoded, decoded });
    }
  }

  const contentType = headers.get("content-type");
  const first = Array.isArray(contentType) ? contentType[0] : contentType;
  return {
    bytes: encoder.encode(block).length,
    headers: Object.fromEntries(headers),
    words,
    type: first ? parseContentType(first) : null,
  };
}
