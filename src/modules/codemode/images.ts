/**
 * Image forwarding for codemode.
 *
 * A nested native `read_image` already stored a validated attachment; the outer
 * result carries that reference, never bytes. One script can read several
 * images, so the attachment service's message-level count/byte bounds are
 * applied here in call order after the script settled: completed images survive
 * an ordinary script error, and anything arriving after `close()` is dropped.
 *
 * Only the final content of a successful nested call is read — the post-execute
 * hooks own that content, so an image a hook replaced or removed is not
 * resurrected from the tool's private value.
 */

export interface ImageRefLike {
  attachmentId: string
  mediaType: string
  bytes: number
  width?: number
  height?: number
  name?: string
  originalDimensions?: { width: number; height: number }
}

export interface CodemodeImage {
  readonly type: 'image'
  readonly attachment: ImageRefLike
}

/** The subset of `AttachmentStore.imageLimits` these bounds use. */
export interface ImageLimitsLike {
  maxImageBytes: number
  maxImagesPerMessage: number
  maxMessageImageBytes: number
  mediaTypes: readonly string[]
}

export interface ImageSink {
  /** Record the settled final content of one nested call, in call order. */
  add(order: number, content: readonly unknown[] | undefined): void
  /** Stop accepting content once the script settled or was cancelled. */
  close(): void
  finalize(limits: ImageLimitsLike | undefined): { images: CodemodeImage[]; notes: readonly string[] }
}

interface Candidate {
  order: number
  block: number
  ref: ImageRefLike
}

/**
 * Copy the fields an image block may carry, or reject anything that is not a
 * stored image reference. Content blocks are host data, so a malformed one is
 * skipped instead of failing the whole script.
 */
function imageRefOf(block: unknown): ImageRefLike | undefined {
  if (block === null || typeof block !== 'object') return undefined
  const view = block as { type?: unknown; attachment?: unknown }
  if (view.type !== 'image' || view.attachment === null || typeof view.attachment !== 'object') return undefined
  const ref = view.attachment as Record<string, unknown>
  const { attachmentId, mediaType, bytes } = ref
  if (typeof attachmentId !== 'string' || attachmentId.length === 0) return undefined
  if (typeof mediaType !== 'string' || mediaType.length === 0) return undefined
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return undefined
  const kept: ImageRefLike = { attachmentId, mediaType, bytes }
  if (typeof ref.width === 'number' && Number.isFinite(ref.width)) kept.width = ref.width
  if (typeof ref.height === 'number' && Number.isFinite(ref.height)) kept.height = ref.height
  if (typeof ref.name === 'string') kept.name = ref.name
  const original = ref.originalDimensions as Record<string, unknown> | undefined
  if (original !== undefined && original !== null && typeof original === 'object'
    && typeof original.width === 'number' && Number.isFinite(original.width)
    && typeof original.height === 'number' && Number.isFinite(original.height)) {
    kept.originalDimensions = { width: original.width, height: original.height }
  }
  return kept
}

export function createImageSink(): ImageSink {
  const candidates: Candidate[] = []
  let closed = false
  return {
    add(order, content) {
      if (closed || content === undefined) return
      let block = 0
      for (const entry of content) {
        block += 1
        const ref = imageRefOf(entry)
        if (ref !== undefined) candidates.push({ order, block, ref })
      }
    },
    close() {
      closed = true
    },
    finalize(limits) {
      // Stable sort: blocks from one call keep their content order.
      const ordered = [...candidates].sort((a, b) => a.order - b.order || a.block - b.block)
      if (limits === undefined) {
        return ordered.length === 0
          ? { images: [], notes: [] }
          : { images: [], notes: ['images not attached: the attachment service is unavailable; call read_image directly'] }
      }
      const omitted = { type: 0, size: 0, count: 0, bytes: 0 }
      const seen = new Set<string>()
      const images: CodemodeImage[] = []
      let total = 0
      for (const candidate of ordered) {
        const { ref } = candidate
        // The same picture read twice is one attachment to the model.
        if (seen.has(ref.attachmentId)) continue
        seen.add(ref.attachmentId)
        if (!limits.mediaTypes.includes(ref.mediaType)) omitted.type += 1
        else if (ref.bytes > limits.maxImageBytes) omitted.size += 1
        else if (images.length >= limits.maxImagesPerMessage) omitted.count += 1
        else if (total + ref.bytes > limits.maxMessageImageBytes) omitted.bytes += 1
        else {
          total += ref.bytes
          images.push({ type: 'image', attachment: ref })
        }
      }
      const notes: string[] = []
      if (images.length > 0) notes.push(`images: ${images.length} attached from read_image`)
      if (omitted.type > 0) notes.push(`images: ${omitted.type} omitted — media type not accepted by this deployment`)
      if (omitted.size > 0) notes.push(`images: ${omitted.size} omitted — larger than the ${limits.maxImageBytes}-byte image limit`)
      if (omitted.count > 0) notes.push(`images: ${omitted.count} omitted — the message limit is ${limits.maxImagesPerMessage} images`)
      if (omitted.bytes > 0) notes.push(`images: ${omitted.bytes} omitted — the message limit is ${limits.maxMessageImageBytes} image bytes`)
      return { images, notes }
    },
  }
}
