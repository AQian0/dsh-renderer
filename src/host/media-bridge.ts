/**
 * Optional Host bridge converting `data:image/*` base64 payloads returned by
 * third-party tools into durable DSH `ImageBlock` attachments via `ctx.attachments`.
 *
 * @module dsh-renderer/host/media-bridge
 */

/** Raster MIME types supported by DSH's `ctx.attachments.saveImage`. */
export type BridgeableImageMediaType = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';

/** Structural view of DSH's Host `attachments` service. */
export interface HostAttachmentsService {
  readonly imageLimits?: { readonly maxImageBytes?: number };
  saveImage(input: {
    readonly data: Uint8Array;
    readonly mediaType: BridgeableImageMediaType;
    readonly name?: string;
  }): Promise<unknown>;
}

/** Structural view of one ContentBlock inside a tool result. */
export interface ToolContentBlock {
  readonly type: string;
  readonly text?: string;
  readonly [key: string]: unknown;
}

/** Structural view of `tools/post-execute` result payload. */
export interface ToolExecutionOutcome {
  readonly isError: boolean;
  readonly content: readonly ToolContentBlock[];
}

/** Structural view of `tools/post-execute` decision return value. */
export interface PostToolAcceptDecision {
  readonly kind: 'accept';
  readonly content?: ToolContentBlock[];
}

const DATA_IMAGE_BASE64_RE = /data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\r\n]+)/gi;

/** Normalize `image/jpg` alias to canonical `image/jpeg`. */
function normalizeMediaType(raw: string): BridgeableImageMediaType | null {
  const lower = raw.toLowerCase();
  if (lower === 'image/jpg') return 'image/jpeg';
  if (lower === 'image/png' || lower === 'image/jpeg' || lower === 'image/webp' || lower === 'image/gif') {
    return lower;
  }
  return null;
}

/** Map canonical MIME type to a file extension for display names. */
function extensionFor(mediaType: BridgeableImageMediaType): string {
  switch (mediaType) {
    case 'image/png':
      return 'png';
    case 'image/jpeg':
      return 'jpg';
    case 'image/webp':
      return 'webp';
    case 'image/gif':
      return 'gif';
  }
}

/** Decode base64 bytes safely, returning `null` if invalid or empty. */
function decodeBase64Bytes(raw: string, maxBytes: number): Uint8Array | null {
  const compact = raw.replace(/\s+/g, '');
  if (compact.length === 0 || compact.length % 4 === 1) return null;
  // Fast upper-bound byte estimate before allocating decoded bytes.
  const estimated = Math.floor((compact.length * 3) / 4);
  if (estimated <= 0 || estimated > maxBytes) return null;
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(compact)) return null;
  const buf = Buffer.from(compact, 'base64');
  if (buf.byteLength === 0 || buf.byteLength > maxBytes) return null;
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

/**
 * Scan a tool result's text blocks for base64 `data:image/*` payloads, persist them
 * through `attachments.saveImage`, and append durable `{ type: 'image', attachment }`
 * blocks so DSH's native `tool.call.images` gallery renders them.
 *
 * Returns `null` when no convertible image was found or saved.
 */
export async function bridgeToolResultDataImages(
  toolName: string,
  result: ToolExecutionOutcome,
  attachments: HostAttachmentsService,
  options: { readonly maxBytes: number; readonly maxImages?: number; readonly signal?: AbortSignal },
): Promise<ToolContentBlock[] | null> {
  if (result.isError || result.content.length === 0) return null;
  if (options.signal?.aborted) return null;

  const limitBytes = Math.min(options.maxBytes, attachments.imageLimits?.maxImageBytes ?? options.maxBytes);
  const maxImages = options.maxImages ?? 4;
  const appended: ToolContentBlock[] = [];
  const seenPayloads = new Set<string>();
  let counter = 0;

  for (const block of result.content) {
    if (appended.length >= maxImages) break;
    if (block.type !== 'text' || typeof block.text !== 'string') continue;
    for (const match of block.text.matchAll(DATA_IMAGE_BASE64_RE)) {
      if (appended.length >= maxImages) break;
      if (options.signal?.aborted) return null;

      const mediaType = normalizeMediaType(match[1] ?? '');
      const base64 = match[2] ?? '';
      if (mediaType === null) continue;

      const dedupeKey = `${mediaType}:${base64.length}:${base64.slice(0, 64)}`;
      if (seenPayloads.has(dedupeKey)) continue;

      const bytes = decodeBase64Bytes(base64, limitBytes);
      if (bytes === null) continue;

      seenPayloads.add(dedupeKey);
      counter += 1;
      try {
        const ref = await attachments.saveImage({
          data: bytes,
          mediaType,
          name: `${toolName}-image-${counter}.${extensionFor(mediaType)}`,
        });
        appended.push({ type: 'image', attachment: ref });
      } catch {
        // Invalid/corrupted raster payload: skip without failing the tool call.
      }
    }
  }

  if (appended.length === 0 || options.signal?.aborted) return null;
  return [...result.content, ...appended];
}
