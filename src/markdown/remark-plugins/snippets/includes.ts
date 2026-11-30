import matter from '@11ty/gray-matter'
import fs from 'node:fs'
import path from 'node:path'

import log from '@/utils/logger'

import type {
	IncludeExpansion,
	LoadIncludeFileOptions,
	ProcessingOptions,
	ReadIncludeFileOptions,
	ResolveIncludeMatchOptions,
	SourceSpan,
} from './types'

import { resolveIncludePath, stripMeta } from './path-utils'
import { includesRE, rangeRE, regionRE } from './patterns'
import { findRegion } from './regions'
import { appendSourceSpans } from './source-spans'

/**
 * Applies region selection to file content, returning the matched region's lines.
 *
 * @param content - Full file content.
 * @param region - Matched region regex result.
 * @param includePath - File path used in warning messages.
 * @returns Sliced content for the region, or original content if region not found.
 */
function applyRegionFilter(content: string, region: RegExpExecArray, includePath: string): string {
	const [regionName] = region
	const lines = content.split(/\r?\n/u)
	const regionData = findRegion(lines, regionName.slice(1))
	if (regionData) {
		return lines.slice(regionData.start, regionData.end).join('\n')
	}
	log.warn(`[remark-include] Region '${regionName}' not found in ${includePath}`)
	return content
}

/**
 * Applies line-range selection to file content.
 * @param content - Full file content.
 * @param range - Matched range regex result containing start/end line numbers.
 * @returns The sliced content for the given line range.
 */
function applyRangeFilter(content: string, range: RegExpExecArray): string {
	const [, startLine, endLine] = range
	const lines = content.split(/\r?\n/u)
	return lines
		.slice(
			// oxlint-disable typescript/strict-boolean-expressions
			startLine ? Number(startLine) - 1 : undefined,
			endLine ? Number(endLine) : undefined,
			// oxlint-enable typescript/strict-boolean-expressions
		)
		.join('\n')
}

/**
 * Reads and filters the content of an include file applying region and range rules.
 * @param options - Options with the include path, region, range, and meta flag.
 * @returns Processed file content string.
 */
function readIncludeFile({ includePath, region, range, hasMeta }: ReadIncludeFileOptions): string {
	let content = fs.readFileSync(includePath, 'utf8')

	if (region) {
		content = applyRegionFilter(content, region, includePath)
	}

	if (range) {
		content = applyRangeFilter(content, range)
	}

	if (!hasMeta && path.extname(includePath) === '.md') {
		;({ content } = matter(content))
	}

	return content
}
/**
 * Validates that the include file exists, reads it, registers it, and recursively processes its includes.
 *
 * @param options - Options with the resolved path, region/range filters, meta flag, and processing context.
 * @returns The fully processed file content string.
 * @throws {Error} If the file does not exist.
 */
function loadIncludeFile({
	includePath,
	region,
	range,
	hasMeta,
	processingOptions,
	trackSources,
}: LoadIncludeFileOptions): IncludeExpansion {
	if (!fs.existsSync(includePath)) {
		throw new Error(`File not found: ${includePath}`)
	}

	const { filePath, includes, srcDir } = processingOptions
	const fileContent = readIncludeFile({ hasMeta, includePath, range, region })
	includes.push(includePath)
	const spans = trackSources ? [{ end: fileContent.length, sourcePath: includePath, start: 0 }] : undefined

	// oxlint-disable-next-line no-use-before-define
	return processIncludes({ content: fileContent, filePath, includes, srcDir }, spans)
}

/**
 * Resolves and loads the content for a single include match, registering it in the includes list.
 * @returns The recursively expanded file, or undefined on error.
 */
function resolveIncludeMatch({
	rawPath,
	processingOptions,
	trackSources,
}: ResolveIncludeMatchOptions): IncludeExpansion | undefined {
	const { srcDir, filePath } = processingOptions
	const range = rangeRE.exec(rawPath)
	const region = regionRE.exec(rawPath)
	const hasMeta = Boolean(region ?? range)
	const cleanPath = hasMeta ? stripMeta({ range, rawPath, region }) : rawPath

	try {
		const includePath = resolveIncludePath({ filePath, rawPath: cleanPath, srcDir })
		return loadIncludeFile({ hasMeta, includePath, processingOptions, range, region, trackSources })
	} catch {
		log.warn(`[remark-include] Include file not found: ${cleanPath}`)
		return undefined
	}
}

/**
 * Processes `<!-- @include: -->` directives in markdown content recursively.
 * @param options - Processing options including source directory, content, file path, and includes list.
 * @param inputSpans - Source locations to retain across replacement, when requested.
 * @returns The expanded content and optional source locations.
 */
function processIncludes(options: ProcessingOptions, inputSpans?: SourceSpan[]): IncludeExpansion {
	const spans: SourceSpan[] | undefined = inputSpans === undefined ? undefined : []
	let cursor = 0
	let shift = 0
	const content = options.content.replace(
		includesRE,
		(fallback: string, rawPath: string, index: number) => {
			const include =
				rawPath.length === 0
					? undefined
					: resolveIncludeMatch({
							processingOptions: options,
							rawPath,
							trackSources: inputSpans !== undefined,
						})
			if (include === undefined) {
				return fallback
			}
			if (spans !== undefined && inputSpans !== undefined && include.spans !== undefined) {
				appendSourceSpans(spans, inputSpans, { end: index, shift, start: cursor })
				appendSourceSpans(spans, include.spans, {
					end: include.content.length,
					shift: index + shift,
					start: 0,
				})
				cursor = index + fallback.length
				shift += include.content.length - fallback.length
			}
			return include.content
		},
	)
	if (spans !== undefined && inputSpans !== undefined) {
		appendSourceSpans(spans, inputSpans, { end: options.content.length, shift, start: cursor })
	}
	return { content, spans }
}

export default processIncludes
