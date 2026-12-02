/**
 * Bundled DSH runtime skill (`visual-artifact`) registered on `ctx.skills`.
 *
 * Keeps the always-on system prompt minimal while surfacing a clear, discoverable
 * entry in DSH's `<available_skills>` catalog and enabling direct user invocation
 * via `/visual-artifact`. When loaded on demand, it gives the model concrete craft
 * rules for self-contained SVG diagrams, interactive HTML apps/charts, and long
 * structured documents rendered through `render_artifact`.
 *
 * @module dsh-renderer/host/artifact-skill
 */

/** Kebab-case skill name registered with DSH's `ctx.skills` service. */
export const ARTIFACT_SKILL_NAME = 'visual-artifact';

/** Structural subset of DSH's `ctx.skills` Host service (`@deepseek-ai/dsh-skill`). */
export interface HostSkillsService {
  register(skill: {
    readonly name: string;
    readonly description: string;
    readonly whenToUse?: string;
    readonly source: string;
    readonly content: string;
    readonly invocation?: {
      readonly modelInvocable: boolean;
      readonly userInvocable: boolean;
    };
  }): () => void;
}

const ARTIFACT_SKILL_BODY = [
  '# Visual artifact authoring guide',
  '',
  'Use `render_artifact` to deliver rich visual, interactive, or long self-contained content directly in the conversation card and right Sidebar without creating temporary files in the workspace.',
  '',
  '## Choosing `kind`',
  '',
  '- `svg`: architecture diagrams, flowcharts, sequence/state diagrams, ER schemas, system topologies, timelines, concept maps, and crisp vector illustrations. Prefer clean `svg` over ASCII art or raw Mermaid blocks.',
  '- `html`: interactive demos, data charts/dashboards, calculators, algorithm step-through visualizers, UI prototypes, or any view needing hover tooltips, filters, tabs, or animation.',
  '- `code`: long self-contained specifications, reports, comparison matrices, SQL/JSON/YAML schemas, or standalone scripts meant for reading and copying rather than saving into the project.',
  '',
  '## Craft rules for `svg`',
  '',
  '- Always include `xmlns="http://www.w3.org/2000/svg"` and an explicit `viewBox="0 0 W H"` with comfortable outer padding (at least 24px).',
  '- Avoid external fonts, remote images, or `<script>` tags (SVG renders statically in an isolated `<img>` context).',
  '- Use a clean system font stack (`system-ui, -apple-system, "PingFang SC", "Segoe UI", sans-serif`), generous node padding, non-overlapping labels, clear visual hierarchy, and high-contrast strokes/fills that remain legible on both light and dark surfaces (or include an explicit rounded background `<rect>`).',
  '',
  '## Craft rules for `html`',
  '',
  '- Emit one complete, self-contained HTML document (`<!doctype html>`) with inline `<style>` and `<script>`. Do not depend on external CDN scripts, stylesheets, or web fonts because external network requests are blocked by default.',
  '- Adapt gracefully to both light and dark themes (`@media (prefers-color-scheme: dark)` or clean neutral surfaces with strong contrast) and use responsive layout that works well inside a 420px–960px Sidebar pane as well as fullscreen.',
  '- Avoid trapping content in fixed `100vh` overflow-hidden containers unless intentionally building a full-canvas interactive widget; ensure scrolling and controls work smoothly.',
  '- Draw charts/graphs with inline SVG or `<canvas>` directly rather than importing third-party charting CDNs.',
  '',
  '## Delivery etiquette',
  '',
  '- Pass `title`, `kind` (and `lang` when `kind` is `"code"`) before `content` so the streaming card displays its header immediately.',
  '- After calling `render_artifact`, provide a brief explanation or key takeaways in chat prose instead of repeating the full source code in a Markdown fence.',
  '- If the user explicitly asked to create or edit project files on disk, use `write`/`edit` (and `present` when appropriate) instead of `render_artifact`.',
].join('\n');

/** Bundled runtime skill registration accepted by DSH `ctx.skills.register`. */
export const ARTIFACT_SKILL_REGISTRATION = {
  name: ARTIFACT_SKILL_NAME,
  description:
    'Create visual diagrams (architecture, flow, sequence, ER), interactive HTML demos/charts/prototypes, or long standalone documents rendered directly in the conversation and right Sidebar via render_artifact.',
  whenToUse:
    'Use when a diagram, chart, interactive visualization, UI prototype, or long standalone document communicates the answer better than plain text or ASCII art.',
  source: 'bundled',
  invocation: {
    modelInvocable: true,
    userInvocable: true,
  },
  content: ARTIFACT_SKILL_BODY,
} as const;
