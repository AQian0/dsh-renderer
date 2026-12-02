/**
 * Zero-dependency streaming JSON parser and durable event extractor for
 * `render_artifact` tool calls.
 *
 * Shared by the Conversation node assembler (`artifact-node.ts`) and the
 * `ctx.resources` session-history recovery provider (`artifact-resource.ts`).
 *
 * @module dsh-renderer/shared/artifact-stream
 */

import { computeArtifactId, type ArtifactContentKind } from './content-complexity.ts';
import { utf8ByteLength } from './sanitize.ts';

/** Canonical tool name matching Host registration (`src/host/artifact-tool.ts`). */
export const RENDER_ARTIFACT_TOOL_NAME = 'render_artifact';

const VALID_ARTIFACT_KINDS = new Set<ArtifactContentKind>(['html', 'svg', 'code']);

/** Partially decoded top-level fields from a streaming JSON object prefix. */
export interface StreamingArtifactFields {
  readonly title?: string | undefined;
  readonly kind?: ArtifactContentKind | undefined;
  readonly lang?: string | undefined;
  readonly contentBytes?: number | undefined;
  readonly contentLines?: number | undefined;
}

/** Normalized complete `render_artifact` payload extracted from tool arguments. */
export interface ParsedArtifactArguments {
  readonly artifactId: string;
  readonly title: string;
  readonly kind: ArtifactContentKind;
  readonly lang: string;
  readonly content: string;
  readonly lines: number;
  readonly bytes: number;
}

/** Logged `render_artifact` invocation extracted from a durable Session event. */
export interface LoggedRenderArtifact extends ParsedArtifactArguments {
  readonly callId: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeArtifactKind(raw: unknown): ArtifactContentKind | undefined {
  if (typeof raw !== 'string') return undefined;
  const lower = raw.trim().toLowerCase();
  return VALID_ARTIFACT_KINDS.has(lower as ArtifactContentKind) ? (lower as ArtifactContentKind) : undefined;
}

function normalizeArtifactLang(kind: ArtifactContentKind, rawLang: unknown): string {
  if (kind === 'html') return 'html';
  if (kind === 'svg') return 'svg';
  if (typeof rawLang === 'string') {
    const trimmed = rawLang.trim().toLowerCase();
    if (trimmed.length > 0) return trimmed.slice(0, 32);
  }
  return 'text';
}

function countContentLines(content: string): number {
  const trimmed = content.trim();
  return trimmed.length === 0 ? 0 : trimmed.split(/\r?\n/).length;
}

function skipWhitespace(source: string, index: number): number {
  let i = index;
  while (i < source.length) {
    const ch = source.charCodeAt(i);
    if (ch === 32 || ch === 9 || ch === 10 || ch === 13) {
      i += 1;
    } else {
      break;
    }
  }
  return i;
}

interface ParsedJsonString {
  readonly value: string;
  readonly nextIndex: number;
  readonly closed: boolean;
}

/**
 * Decode a JSON string literal starting at `openQuoteIndex` (`"`), tolerating
 * truncation mid-stream or mid-escape without throwing.
 */
function readJsonStringPrefix(source: string, openQuoteIndex: number): ParsedJsonString {
  let i = openQuoteIndex + 1;
  let out = '';
  while (i < source.length) {
    const ch = source[i]!;
    if (ch === '"') {
      return { value: out, nextIndex: i + 1, closed: true };
    }
    if (ch !== '\\') {
      out += ch;
      i += 1;
      continue;
    }
    if (i + 1 >= source.length) {
      return { value: out, nextIndex: source.length, closed: false };
    }
    const esc = source[i + 1]!;
    switch (esc) {
      case '"':
      case '\\':
      case '/':
        out += esc;
        i += 2;
        break;
      case 'b':
        out += '\b';
        i += 2;
        break;
      case 'f':
        out += '\f';
        i += 2;
        break;
      case 'n':
        out += '\n';
        i += 2;
        break;
      case 'r':
        out += '\r';
        i += 2;
        break;
      case 't':
        out += '\t';
        i += 2;
        break;
      case 'u': {
        if (i + 6 > source.length) {
          return { value: out, nextIndex: source.length, closed: false };
        }
        const hex = source.slice(i + 2, i + 6);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          out += String.fromCharCode(Number.parseInt(hex, 16));
        }
        i += 6;
        break;
      }
      default:
        out += esc;
        i += 2;
        break;
    }
  }
  return { value: out, nextIndex: source.length, closed: false };
}

/** Skip any non-string JSON value (object, array, number, boolean, null) safely. */
function skipJsonValue(source: string, start: number): number {
  const i = skipWhitespace(source, start);
  if (i >= source.length) return source.length;
  const first = source[i]!;
  if (first === '"') {
    return readJsonStringPrefix(source, i).nextIndex;
  }
  if (first === '{' || first === '[') {
    let depth = 0;
    let cursor = i;
    while (cursor < source.length) {
      const ch = source[cursor]!;
      if (ch === '"') {
        const str = readJsonStringPrefix(source, cursor);
        cursor = str.nextIndex;
        if (!str.closed) return source.length;
        continue;
      }
      if (ch === '{' || ch === '[') {
        depth += 1;
      } else if (ch === '}' || ch === ']') {
        depth -= 1;
        if (depth === 0) return cursor + 1;
      }
      cursor += 1;
    }
    return source.length;
  }
  let cursor = i;
  while (cursor < source.length) {
    const ch = source[cursor]!;
    if (ch === ',' || ch === '}' || ch === ']' || ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      break;
    }
    cursor += 1;
  }
  return cursor;
}

/**
 * Incrementally extract top-level `title`, `kind`, `lang`, and streamed `content`
 * size/line estimates from a partial JSON object produced by `tool-call-delta`.
 */
export function extractStreamingArtifactFields(rawJsonPrefix: string): StreamingArtifactFields {
  let i = skipWhitespace(rawJsonPrefix, 0);
  if (i >= rawJsonPrefix.length || rawJsonPrefix[i] !== '{') {
    return {};
  }
  i += 1;

  let title: string | undefined;
  let kind: ArtifactContentKind | undefined;
  let lang: string | undefined;
  let contentBytes: number | undefined;
  let contentLines: number | undefined;

  while (i < rawJsonPrefix.length) {
    i = skipWhitespace(rawJsonPrefix, i);
    if (i >= rawJsonPrefix.length || rawJsonPrefix[i] === '}') break;
    if (rawJsonPrefix[i] === ',') {
      i += 1;
      continue;
    }
    if (rawJsonPrefix[i] !== '"') break;

    const keyToken = readJsonStringPrefix(rawJsonPrefix, i);
    if (!keyToken.closed) break;
    const key = keyToken.value;

    i = skipWhitespace(rawJsonPrefix, keyToken.nextIndex);
    if (i >= rawJsonPrefix.length || rawJsonPrefix[i] !== ':') break;
    i = skipWhitespace(rawJsonPrefix, i + 1);
    if (i >= rawJsonPrefix.length) break;

    if (rawJsonPrefix[i] === '"') {
      const valToken = readJsonStringPrefix(rawJsonPrefix, i);
      i = valToken.nextIndex;
      if (key === 'title') {
        const cleaned = valToken.value.replace(/\s+/g, ' ').trim().slice(0, 120);
        if (cleaned.length > 0) title = cleaned;
      } else if (key === 'kind') {
        const normalized = normalizeArtifactKind(valToken.value);
        if (normalized !== undefined) kind = normalized;
      } else if (key === 'lang') {
        const cleaned = valToken.value.trim().toLowerCase().slice(0, 32);
        if (cleaned.length > 0) lang = cleaned;
      } else if (key === 'content') {
        if (valToken.value.length > 0) {
          contentBytes = utf8ByteLength(valToken.value);
          contentLines = countContentLines(valToken.value);
        }
      }
      if (!valToken.closed) break;
    } else {
      i = skipJsonValue(rawJsonPrefix, i);
    }
  }

  return { title, kind, lang, contentBytes, contentLines };
}

/**
 * Parse and validate complete `render_artifact` arguments (either a JSON string
 * from `tool/call` or a plain object from PTC `tool/ptc-dispatch*`).
 */
export function parseArtifactToolArguments(raw: unknown): ParsedArtifactArguments | null {
  let obj: unknown = raw;
  if (typeof obj === 'string') {
    if (obj.trim().length === 0) return null;
    try {
      obj = JSON.parse(obj) as unknown;
    } catch {
      return null;
    }
  }
  if (!isRecord(obj)) return null;

  const rawTitle = typeof obj['title'] === 'string' ? obj['title'].replace(/\s+/g, ' ').trim().slice(0, 120) : '';
  const kind = normalizeArtifactKind(obj['kind']);
  const rawContent = obj['content'];
  if (kind === undefined || typeof rawContent !== 'string' || rawContent.trim().length === 0) {
    return null;
  }

  const lang = normalizeArtifactLang(kind, obj['lang']);
  const title = rawTitle.length > 0 ? rawTitle : kind.toUpperCase();
  const bytes = utf8ByteLength(rawContent);
  const lines = countContentLines(rawContent);
  const artifactId = computeArtifactId(kind, rawContent, lang);

  return {
    artifactId,
    title,
    kind,
    lang,
    content: rawContent,
    lines,
    bytes,
  };
}

/**
 * Extract a complete logged `render_artifact` invocation from a durable DSH
 * Session event (`tool/call`, `tool/ptc-dispatch-start`, or `tool/ptc-dispatch`).
 */
export function extractLoggedRenderArtifact(event: {
  readonly type: string;
  readonly data: unknown;
}): LoggedRenderArtifact | undefined {
  if (event.type !== 'tool/call' && event.type !== 'tool/ptc-dispatch-start' && event.type !== 'tool/ptc-dispatch') {
    return undefined;
  }
  if (!isRecord(event.data) || event.data['name'] !== RENDER_ARTIFACT_TOOL_NAME) {
    return undefined;
  }
  const rawCallId = event.type === 'tool/call' ? event.data['callId'] : event.data['subCallId'];
  if (typeof rawCallId !== 'string' || rawCallId.length === 0) {
    return undefined;
  }
  const parsed = parseArtifactToolArguments(event.data['arguments']);
  if (parsed === null) {
    return undefined;
  }
  return {
    callId: rawCallId,
    ...parsed,
  };
}
