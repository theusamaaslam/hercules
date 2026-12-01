// Parsing helpers for the raw HTTP text the traffic API hands back.
//
// `assembleRaw` on the server writes `head + "\n" + body`, where the head is the
// start line plus one header per line and the separator blank line is often
// absent, so the parser cannot rely on finding an empty line. It walks header
// lines by shape instead and treats the first non-header line as the body.
//
// A body that spilled to the content-addressed blob store ends with
// `…[truncated] @blob sha256:<hash> (len=<bytes>)`; the marker is stripped and
// surfaced so the view can offer "load full body" and "download".

export type HttpHeader = { name: string; value: string };

export type ParsedHttpMessage = {
  startLine: string;
  headers: HttpHeader[];
  body: string;
  /** The recorded body is only the inline preview of a stored blob. */
  truncated: boolean;
  blobHash: string | null;
  /** Full recorded body length, when the truncation marker reported it. */
  totalBytes: number | null;
};

const TRUNCATION_MARKER = /^…\[truncated\] @blob sha256:([0-9a-f]+) \(len=(\d+)\)$/;
const HEADER_LINE = /^([!#$%&'*+\-.^_`|~0-9A-Za-z]+):[ \t]?(.*)$/;

export function parseHttpMessage(raw: string): ParsedHttpMessage {
  const text = (raw ?? "").replaceAll("\r\n", "\n");
  const lines = text.length > 0 ? text.split("\n") : [];
  const startLine = lines[0] ?? "";
  const headers: HttpHeader[] = [];

  let index = 1;
  for (; index < lines.length; index++) {
    const line = lines[index];
    if (line === "") {
      index++;
      break;
    }
    const match = HEADER_LINE.exec(line);
    if (!match) break;
    headers.push({ name: match[1], value: match[2] });
  }

  const bodyLines = lines.slice(index);
  let truncated = false;
  let blobHash: string | null = null;
  let totalBytes: number | null = null;

  // The marker sits on the last non-empty line.
  while (bodyLines.length > 0 && bodyLines[bodyLines.length - 1] === "") bodyLines.pop();
  const marker = TRUNCATION_MARKER.exec(bodyLines[bodyLines.length - 1] ?? "");
  if (marker) {
    truncated = true;
    blobHash = marker[1];
    totalBytes = Number(marker[2]);
    bodyLines.pop();
  }

  return { startLine, headers, body: bodyLines.join("\n"), truncated, blobHash, totalBytes };
}

// "HTTP/1.1 204 No Content" and the stream recorder's shorter "HTTP 204" both
// carry the status in the same place.
export function messageStatus(startLine: string): number | null {
  const match = /^HTTP(?:\/\S+)?\s+(\d{3})\b/.exec(startLine);
  return match ? Number(match[1]) : null;
}

export function messageMethod(startLine: string): string | null {
  const match = /^([A-Z]+)\s+\S+/.exec(startLine);
  return match ? match[1] : null;
}

export function messagePath(startLine: string): string | null {
  const match = /^[A-Z]+\s+(\S+)/.exec(startLine);
  return match ? match[1] : null;
}

export function headerValue(headers: HttpHeader[], name: string): string {
  const wanted = name.toLowerCase();
  return headers.find((header) => header.name.toLowerCase() === wanted)?.value ?? "";
}

// A path with its query string, for the dense row's URL column.
export function pathOfUrl(url: string): string {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return url.replace(/^https?:\/\/[^/]+/i, "") || url;
  }
}

// Older captures may predate Host persistence because net/http keeps Host
// outside Request.Header. Fill it for display while newly recorded traffic is
// fixed at the recorder layer as well.
export function requestWithHost(raw: string, host: string, url: string): string {
  if (!raw.trim() || /^host\s*:/im.test(raw)) return raw;
  let resolved = host;
  try {
    resolved = new URL(url).host || host;
  } catch {
    // Relative or legacy URLs fall back to the indexed host.
  }
  if (!resolved) return raw;
  const newline = raw.includes("\r\n") ? "\r\n" : "\n";
  const firstLineEnd = raw.indexOf(newline);
  if (firstLineEnd < 0) return `${raw}${newline}Host: ${resolved}`;
  return `${raw.slice(0, firstLineEnd + newline.length)}Host: ${resolved}${newline}${raw.slice(firstLineEnd + newline.length)}`;
}

export function fmtBytes(n: number): string {
  if (n <= 0) return "0 B";
  // GB matters for the reclaimed-space figure a full purge reports; a
  // capture-heavy instance can hand back several.
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), units.length - 1);
  const v = n / 1024 ** i;
  return `${i === 0 ? v : v.toFixed(1)} ${units[i]}`;
}

export function utf8Length(text: string): number {
  return new TextEncoder().encode(text).length;
}

// A body is treated as binary when it carries NUL bytes, or when the recorder
// replaced most of its bytes with U+FFFD (invalid UTF-8 decoded as a Go string).
export function looksBinary(text: string): boolean {
  if (!text) return false;
  if (text.includes("\u0000")) return true;
  let replacements = 0;
  for (const char of text) if (char === "\uFFFD") replacements++;
  return replacements > 0 && replacements * 10 > text.length;
}

export function hexPreview(bytes: Uint8Array, limit = 4096): string {
  const slice = bytes.subarray(0, limit);
  const lines: string[] = [];
  for (let i = 0; i < slice.length; i += 16) {
    const row = Array.from(slice.subarray(i, i + 16), (byte) => byte.toString(16).padStart(2, "0")).join(" ");
    lines.push(`${i.toString(16).padStart(8, "0")}  ${row}`);
  }
  return lines.join("\n");
}

// Pretty-print a JSON body, or null when it does not parse.
export function prettyJson(body: string): string | null {
  const trimmed = body.trim();
  if (!trimmed) return null;
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return null;
  }
}

export function downloadBytes(bytes: Uint8Array, filename: string) {
  // Copy into a fresh ArrayBuffer so Blob accepts the view's exact bytes.
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const url = URL.createObjectURL(new Blob([copy]));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
