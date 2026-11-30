import type { Html } from 'mdast'

import type { SourceSpan } from './types'

function firstOverlappingSpan(spans: SourceSpan[], offset: number): number {
	let low = 0
	let high = spans.length
	while (low < high) {
		// oxlint-disable-next-line no-magic-numbers
		const middle = Math.floor((low + high) / 2)
		const span = spans[middle]!
		if (span.end <= offset) {
			low = middle + 1
		} else {
			high = middle
		}
	}
	return low
}

export function sourceAt(spans: SourceSpan[], offset: number): string | undefined {
	const span = spans[firstOverlappingSpan(spans, offset)]
	return span !== undefined && span.start <= offset ? span.sourcePath : undefined
}

// Copy the tracked parts of the range into a new coordinate space.
export function appendSourceSpans(
	target: SourceSpan[],
	spans: SourceSpan[],
	{ start, end, shift }: { start: number; end: number; shift: number },
): void {
	if (start >= end) {
		return
	}
	for (let index = firstOverlappingSpan(spans, start); index < spans.length; index += 1) {
		const span = spans[index]!
		if (span.start >= end) {
			break
		}
		target.push({
			end: Math.min(span.end, end) + shift,
			sourcePath: span.sourcePath,
			start: Math.max(span.start, start) + shift,
		})
	}
}

// Micromark consumes an initial BOM without counting it in parser offsets.
export function parserOffset(content: string): number {
	return content.startsWith('\uFEFF') ? 1 : 0
}

const lineEnd = /(?<=\n)|(?<=\r)(?!\n)/u

// Map the preserved suffixes of HTML lines after CommonMark removes container prefixes.
// oxlint-disable-next-line max-statements
export function htmlSourceSpans(node: Html, content: string, spans: SourceSpan[]): SourceSpan[] {
	const result: SourceSpan[] = []
	const { start, end } = node.position ?? {}
	if (start?.offset === undefined || end?.offset === undefined) {
		return result
	}
	const offset = parserOffset(content)
	const first = start.offset + offset
	const last = end.offset + offset
	const raw = content.slice(first, last)
	if (raw === node.value) {
		appendSourceSpans(result, spans, { end: last, shift: -first, start: first })
		return result
	}
	const lines = node.value.split(lineEnd)
	let rawOffset = first
	let valueOffset = 0
	for (const [index, rawLine] of raw.split(lineEnd).entries()) {
		const line = lines[index] ?? ''
		const lineEndOffset = rawOffset + rawLine.length
		const lineShift = valueOffset + line.length - lineEndOffset
		appendSourceSpans(result, spans, {
			end: lineEndOffset,
			shift: lineShift,
			start: Math.max(rawOffset, valueOffset - lineShift),
		})
		rawOffset = lineEndOffset
		valueOffset += line.length
	}
	return result
}
