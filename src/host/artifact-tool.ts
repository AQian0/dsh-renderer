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

/**
 * Placement order immediately after DSH's `DELIVERABLE_FILE_REFERENCES` (9000)
 * and before `STRUCTURED_OUTPUT` (9900) / `HARNESS_SOURCE` (10000), so artifact
 * guidance is not overshadowed by workspace file-delivery rules while remaining
 * inside the reusable KV-cache prompt prefix.
 */
export const ARTIFACT_PROMPT_ORDER = 9050;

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
  get?(name: string, scope?: unknown, toolSet?: unknown): unknown;
}

/** Structural subset of `AssembleContext` passed by DSH's `ctx.systemPrompt`. */
export interface HostPromptAssembleContext {
  readonly scope?: unknown;
  readonly toolSet?: unknown;
}

/** Structural subset of DSH's `ctx.systemPrompt` Host service. */
export interface HostSystemPromptService {
  section(section: {
    readonly name: string;
    readonly order: number;
    readonly text: string | ((context: HostPromptAssembleContext) => string);
    readonly interpolate?: boolean;
  }): () => void;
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
      'Render a visual diagram (SVG), interactive web view/chart/prototype (HTML), or long self-contained document/code artifact directly as a prominent card in chat and in the right Sidebar, without writing workspace files. Pass title, kind (and lang for code) before content so the card streams with its header immediately.',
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

/** Prompt guidance steering natural, intent-driven use of `render_artifact`. */
export const ARTIFACT_PROMPT_TEXT = [
  'Use `render_artifact` proactively whenever a visual, interactive, or long self-contained artifact communicates the answer better than plain chat prose — even when the user does not mention HTML, SVG, or `render_artifact` explicitly:',
  '- Diagrams (architecture, flowcharts, sequence/state machines, ER schemas, topologies, timelines, wireframes): prefer a crisp self-contained `svg` (or interactive `html`) artifact over ASCII art or raw Mermaid fences.',
  '- Data visualizations, dashboards, calculators, simulations, algorithm visualizers, and UI prototypes: render a single-file self-contained `html` artifact.',
  '- Long standalone specs, comparison reports, or multi-section code/Markdown documents meant for inspection in chat rather than saving to the project: render a `code` artifact.',
  'Use `write`/`edit` (and `present` when delivering files) only for actual workspace files; use `render_artifact` for in-conversation visualization and exploration without cluttering the repository. Keep short snippets inline in Markdown, and do not repeat an artifact’s full source in a chat code fence after calling `render_artifact`.',
].join('\n');

/** Static system-prompt section retained for callers and tests inspecting the constant directly. */
export const ARTIFACT_PROMPT_SECTION = {
  name: ARTIFACT_PROMPT_SECTION_NAME,
  order: ARTIFACT_PROMPT_ORDER,
  text: ARTIFACT_PROMPT_TEXT,
  interpolate: false,
} as const;

/**
 * Create a tool-aware system-prompt section for `render_artifact`.
 *
 * Omits guidance automatically when `render_artifact` is restricted or shadowed
 * for the assembling agent scope (`ctx.tools.get(name, scope, toolSet)`).
 */
export function createArtifactPromptSection(getTools?: () => HostToolsService | undefined): {
  readonly name: string;
  readonly order: number;
  readonly text: (context: HostPromptAssembleContext) => string;
  readonly interpolate: boolean;
} {
  return {
    name: ARTIFACT_PROMPT_SECTION_NAME,
    order: ARTIFACT_PROMPT_ORDER,
    interpolate: false,
    text(context: HostPromptAssembleContext): string {
      const tools = getTools?.();
      if (tools !== undefined && typeof tools.get === 'function') {
        const visible = tools.get(ARTIFACT_TOOL_NAME, context.scope, context.toolSet);
        if (visible === undefined) return '';
      }
      return ARTIFACT_PROMPT_TEXT;
    },
  };
}
