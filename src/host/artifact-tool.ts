/**
 * Host-side `render_artifact` tool definition and system-prompt guidance.
 *
 * Allows the model to emit standalone interactive HTML pages, dense SVG
 * diagrams, and long self-contained code/Markdown documents directly as
 * streaming DSH Document Cards (rendered by `tool.call.toolview`) instead of
 * flooding chat prose with hundreds of lines of raw code. Because tool calls
 * are persisted in the DSH Session log, artifacts remain inspectable across
 * reloads, forks, and replays.
 *
 * @module dsh-renderer/host/artifact-tool
 */

import { computeArtifactId, formatByteSize, type ArtifactContentKind } from '../shared/content-complexity.ts';
import { utf8ByteLength } from '../shared/sanitize.ts';

/** Wire tool name shared by the Host tool registration and Client `tool.call.toolview`. */
export const ARTIFACT_TOOL_NAME = 'render_artifact';

/** System-prompt section name registered on `ctx.systemPrompt`. */
export const ARTIFACT_PROMPT_SECTION_NAME = 'dsh-renderer:artifact';

/** Placement order beside built-in tool guidance (`TOOL_REPORT: 2900` .. `MCP_SERVERS: 3100`). */
const ARTIFACT_PROMPT_ORDER = 2950;

const VALID_KINDS = new Set<ArtifactContentKind>(['html', 'svg', 'code']);

/** Canonical JSON value returned by `render_artifact`. */
export interface RenderArtifactOutput {
  readonly artifactId: string;
  readonly title: string;
  readonly kind: ArtifactContentKind;
  readonly lang: string;
  readonly lines: number;
  readonly bytes: number;
}

/** Structural subset of DSH's `ctx.tools` Host service. */
export interface HostToolsService {
  register(definition: Record<string, unknown>): () => void;
}

/** Structural subset of DSH's `ctx.systemPrompt` Host service. */
export interface HostSystemPromptService {
  section(section: { readonly name: string; readonly order: number; readonly text: string }): () => void;
}

/** Validate and normalize raw `render_artifact` tool arguments. */
function parseArtifactArgs(
  raw: unknown,
  maxContentBytes: number,
): {
  readonly title: string;
  readonly kind: ArtifactContentKind;
  readonly lang: string;
  readonly content: string;
  readonly bytes: number;
  readonly lines: number;
} {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('render_artifact requires an object argument payload');
  }
  const obj = raw as Record<string, unknown>;

  const rawTitle = typeof obj['title'] === 'string' ? obj['title'].trim() : '';
  if (rawTitle.length === 0) {
    throw new Error('render_artifact requires a non-empty string "title"');
  }
  const title = rawTitle.replace(/\s+/g, ' ').slice(0, 120);

  const rawKind = typeof obj['kind'] === 'string' ? obj['kind'].trim().toLowerCase() : '';
  if (!VALID_KINDS.has(rawKind as ArtifactContentKind)) {
    throw new Error('render_artifact "kind" must be one of "html", "svg", or "code"');
  }
  const kind = rawKind as ArtifactContentKind;

  const rawContent = obj['content'];
  if (typeof rawContent !== 'string' || rawContent.trim().length === 0) {
    throw new Error('render_artifact requires a non-empty string "content"');
  }

  const bytes = utf8ByteLength(rawContent);
  if (bytes > maxContentBytes) {
    throw new Error(
      `render_artifact content (${formatByteSize(bytes)}) exceeds maxContentBytes (${formatByteSize(maxContentBytes)})`,
    );
  }

  const rawLang = typeof obj['lang'] === 'string' ? obj['lang'].trim().toLowerCase() : '';
  const lang = kind === 'html' ? 'html' : kind === 'svg' ? 'svg' : rawLang.length > 0 ? rawLang.slice(0, 32) : 'text';
  const lines = rawContent.trim().split(/\r?\n/).length;

  return { title, kind, lang, content: rawContent, bytes, lines };
}

/**
 * Create a dependency-free DSH `ToolDefinition` object for `render_artifact`.
 *
 * Uses only the DSH-supported JSON Schema subset (`type`, `properties`, `required`,
 * `additionalProperties`, `enum`, `description`).
 */
export function createRenderArtifactToolDefinition(options: {
  readonly maxContentBytes: number;
}): Record<string, unknown> {
  return {
    name: ARTIFACT_TOOL_NAME,
    description:
      'Publish a standalone interactive HTML document, complex SVG diagram, or long self-contained code/Markdown document as a clickable card that opens in the right Sidebar. Provide title, kind (and lang for code) before content so the card shows its header immediately while streaming.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        title: {
          type: 'string',
          description: 'Concise human-readable title shown on the document card and right-Sidebar tab.',
        },
        kind: {
          type: 'string',
          enum: ['html', 'svg', 'code'],
          description:
            'Presentation kind: html (interactive sandbox), svg (zoomable vector viewer), or code (syntax-highlighted code, Markdown, or structured data).',
        },
        lang: {
          type: 'string',
          description:
            'Language identifier for syntax highlighting and download extension when kind is "code" (e.g. ts, py, json, md, sql, diff).',
        },
        content: {
          type: 'string',
          description: 'Complete source text of the artifact.',
        },
      },
      required: ['title', 'kind', 'content'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          artifactId: { type: 'string' },
          title: { type: 'string' },
          kind: { type: 'string', enum: ['html', 'svg', 'code'] },
          lang: { type: 'string' },
          lines: { type: 'integer' },
          bytes: { type: 'integer' },
        },
        required: ['artifactId', 'title', 'kind', 'lang', 'lines', 'bytes'],
      },
      render(_args: unknown, value: RenderArtifactOutput): readonly { readonly type: 'text'; readonly text: string }[] {
        return [
          {
            type: 'text',
            text: `Rendered artifact "${value.title}" (${value.kind}/${value.lang}, ${value.lines} lines, ${formatByteSize(value.bytes)}).`,
          },
        ];
      },
    },
    isConcurrencySafe: (): boolean => true,
    async execute(args: unknown, exec?: { readonly signal?: AbortSignal }): Promise<RenderArtifactOutput> {
      if (exec?.signal?.aborted) {
        throw exec.signal.reason ?? new Error('render_artifact aborted');
      }
      const parsed = parseArtifactArgs(args, options.maxContentBytes);
      const artifactId = computeArtifactId(parsed.kind, parsed.content, parsed.lang);
      return await Promise.resolve({
        artifactId,
        title: parsed.title,
        kind: parsed.kind,
        lang: parsed.lang,
        lines: parsed.lines,
        bytes: parsed.bytes,
      });
    },
    presentCall(args: unknown): Record<string, unknown> | undefined {
      if (args === null || typeof args !== 'object' || Array.isArray(args)) return undefined;
      const title = (args as Record<string, unknown>)['title'];
      return {
        card: 'generic',
        title: typeof title === 'string' && title.trim().length > 0 ? title.trim() : ARTIFACT_TOOL_NAME,
        kind: 'other',
      };
    },
  };
}

/** Concise system-prompt section steering the model to use `render_artifact` for heavy standalone output. */
export const ARTIFACT_PROMPT_SECTION = {
  name: ARTIFACT_PROMPT_SECTION_NAME,
  order: ARTIFACT_PROMPT_ORDER,
  text: 'When the user asks for a standalone interactive HTML page/app, a detailed SVG diagram, or a long self-contained code/Markdown document to inspect rather than save to the workspace, call `render_artifact` instead of printing a large code fence in chat prose. Keep short snippets and inline explanations in regular Markdown.',
} as const;
