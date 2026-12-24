// oxlint-disable max-lines
import type { DefaultTheme } from 'vitepress'

import path from 'node:path'

import type { LinksExtension, PreparedFile, VitePressConfig } from '@/internal-types'
import type { LlmstxtSettings } from '@/types'

import { stripExtPosix, transformToPosixPath } from '@/utils/file-utils'
import { isIgnored } from '@/utils/ignore'
import log from '@/utils/logger'
import { generateLink } from '@/utils/template-utils'

/** Resolved ignore pattern sets used when filtering files for a specific output. */
export interface IgnorePatterns {
	positive: string[]
	negative: string[]
}

interface GenerateTOCLinkOptions {
	domain: LlmstxtSettings['domain']
	relativePath: string
	extension?: LinksExtension | undefined
	base?: string | undefined
}

/**
 * Generates a Markdown-formatted table of contents (TOC) link for a given file.
 *
 * @param file - The prepared file.
 * @param options - Configuration for link generation.
 * @param options.domain - The base domain for the generated link.
 * @param options.relativePath - The relative path of the file, which is converted to a `.md` link.
 * @param options.extension - The link extension for the generated link (default is `.md`).
 * @param options.base - The base URL path from VitePress config.
 * @returns The formatted TOC entry as a Markdown list item.
 */
export const generateTOCLink = (file: PreparedFile, options: GenerateTOCLinkOptions): string => {
	const { domain, relativePath, extension, base } = options
	const { description }: { description?: string } = file.file.data
	return `- [${file.title}](${generateLink(stripExtPosix(relativePath), { base, domain, extension: extension ?? '.md' })})${typeof description === 'string' ? `: ${description.trim()}` : ''}\n`
}
/**
 * Recursively collects all paths from sidebar items.
 *
 * @param items - Array of sidebar items to process
 * @param base - Base path used to resolve relative links (default: empty string)
 * @returns Array of resolved paths collected from the sidebar items
 */
export async function collectPathsFromSidebarItems(
	items: DefaultTheme.SidebarItem[],
	base = '',
): Promise<string[]> {
	return Promise.all(
		items.map(async (item) => {
			const paths: string[] = []

			if (typeof item.link === 'string') {
				paths.push((item.base ?? base) + item.link)
			}

			// Recursively add paths from nested items
			if (item.items && Array.isArray(item.items)) {
				// oxlint-disable-next-line typescript/no-unnecessary-condition
				const nestedPaths = await collectPathsFromSidebarItems(item.items, item.base ?? base ?? '')
				paths.push(...nestedPaths)
			}

			return paths
		}),
	).then((results) => results.flat())
}

/**
 * Normalizes link path for comparison, handling both index.md and directory paths.
 *
 * @param link - The link path to normalize.
 * @returns Normalized link path for consistent comparison.
 */
export function normalizeLinkPath(link: string): string {
	const normalizedPath = stripExtPosix(link)

	if (path.basename(normalizedPath) === 'index') {
		return path.dirname(normalizedPath)
	}

	return normalizedPath
}

function fileLinkPaths(filePath: string): string[] {
	const normalized = normalizeLinkPath(filePath)
	// A remaining .md suffix can also be omitted from a sidebar link.
	return normalized.endsWith('.md') ? [normalized, normalized.slice(0, -'.md'.length)] : [normalized]
}

/**
 * Checks if a file path matches a sidebar path, handling various path formats.
 *
 * @param filePath - The file path to check.
 * @param sidebarPath - The sidebar path to compare against.
 * @returns True if paths match, false otherwise
 */
export function isPathMatch(filePath: string, sidebarPath: string): boolean {
	return fileLinkPaths(filePath).includes(normalizeLinkPath(sidebarPath))
}

type FindSidebarFile = (link: string, base?: string) => PreparedFile | undefined

function sidebarFilePath(file: PreparedFile): string {
	return transformToPosixPath(stripExtPosix(file.path))
}

/**
 * Index the filtered files once, relative to the root of this output.
 * @param files - Files included in this output after filtering.
 * @returns A lookup shared by all sections, including those with different bases.
 */
export function createSidebarFileLookup(files: PreparedFile[]): FindSidebarFile {
	const index = new Map<string, PreparedFile>()
	let needsBase = false
	for (const file of files) {
		const relative = sidebarFilePath(file)
		needsBase ||= relative.startsWith('.') || relative.startsWith('/') || relative.includes('/..')
		for (const key of fileLinkPaths(`/${relative}`)) {
			// Several files can resolve to the same sidebar link. Preserve the first match.
			if (!index.has(key)) {
				index.set(key, file)
			}
		}
	}

	return (link, base = '') => {
		const prefix = path.posix.join(base, '/')
		const normalized = normalizeLinkPath(link)
		if (prefix === '/') {
			return index.get(normalized)
		}

		// Parent segments can escape the base, and an index can inherit a base's .md alias.
		// In these cases the prefix must be applied before normalizing the file.
		if (needsBase || prefix === './' || prefix.endsWith('.md/')) {
			const originalPrefix = base.endsWith('/') ? base : `${base}/`
			return files.find((file) => isPathMatch(originalPrefix + sidebarFilePath(file), link))
		}

		if (normalized === prefix.slice(0, -1)) {
			return index.get('/')
		}
		return normalized.startsWith(prefix) ? index.get(normalized.slice(prefix.length - 1)) : undefined
	}
}

interface ResolveLeafItemsOptions {
	sectionBase: string
	base: string
	domain?: LlmstxtSettings['domain']
	linksExtension?: LinksExtension
	ignorePatterns?: IgnorePatterns
}

/**
 * Returns whether a normalized sidebar link matches the given ignore patterns.
 *
 * Checks both the path without an extension (sidebar form) and a `.md`-suffixed
 * variant (prepared-file form) so glob patterns match either representation.
 *
 * @param normalizedItemLink - Sidebar link path after {@link normalizeLinkPath}
 * @param ignorePatterns - Positive/negative ignore pattern sets for the current output
 * @returns `true` if the link should be treated as intentionally ignored
 */
function isSidebarLinkIgnored(normalizedItemLink: string, ignorePatterns: IgnorePatterns): boolean {
	const relativePath = normalizedItemLink.replace(/^\//u, '')
	const { positive, negative } = ignorePatterns
	return isIgnored(relativePath, positive, negative) || isIgnored(`${relativePath}.md`, positive, negative)
}

/**
 * Resolves leaf sidebar items (those with a `link`) into TOC link strings.
 * Items that have no matching prepared file are skipped with a warning, unless the
 * link matches {@link ResolveLeafItemsOptions.ignorePatterns} (intentional exclusion).
 *
 * @param items - Sidebar items to process
 * @param findFile - Lookup shared by all sections in this output
 * @param options - Configuration for link resolution
 * @param options.sectionBase - Base path defined at the current section level
 * @param options.base - Global/base fallback path for resolving links
 * @param options.domain - Optional domain used for absolute URL generation
 * @param options.linksExtension - Optional extension to append to generated links
 * @param options.ignorePatterns - Optional ignore patterns; matching unmatched links skip without warning
 * @returns Array of resolved TOC link strings
 */
async function resolveLeafItems(
	items: DefaultTheme.SidebarItem[],
	findFile: FindSidebarFile,
	options: ResolveLeafItemsOptions,
): Promise<string[]> {
	const { sectionBase, base, domain, linksExtension, ignorePatterns } = options

	const leafItems = items.filter(
		(item): item is DefaultTheme.SidebarItem & { link: string } => typeof item.link === 'string',
	)

	const resolved = await Promise.all(
		leafItems.map(async (item): Promise<string | undefined> => {
			const normalizedItemLink = normalizeLinkPath(
				path.posix.join(base, item.base ?? sectionBase, item.link),
			)
			const matchingFile = findFile(normalizedItemLink, base)

			if (matchingFile) {
				return generateTOCLink(matchingFile, {
					base,
					domain,
					extension: linksExtension,
					relativePath: matchingFile.path,
				})
			}

			if (ignorePatterns && isSidebarLinkIgnored(normalizedItemLink, ignorePatterns)) {
				return undefined
			}

			log.warn(
				`No matching file found for sidebar link: ${item.link} (normalized: ${normalizedItemLink})`,
			)
			return undefined
		}),
	)

	return resolved.filter((item): item is string => item !== undefined)
}

/**
 * Builds a markdown header for a section.
 *
 * @param sectionText - Section title
 * @param depth - Header depth level
 * @returns Header string or empty string
 */
function buildHeader(sectionText: string | undefined, depth: number): string {
	// oxlint-disable-next-line no-negated-condition
	return sectionText !== undefined ? `${'#'.repeat(depth)} ${sectionText}\n\n` : ''
}

/**
 * Assembles the final TOC string from links and nested sections.
 *
 * @param linkItems - Flat list of links
 * @param nestedSections - Nested section strings
 * @returns Combined content string
 */
function buildContent(linkItems: string[], nestedSections: string[]): string {
	let content = ''

	if (linkItems.length > 0) {
		content += linkItems.join('')
	}

	if (linkItems.length > 0 && nestedSections.length > 0) {
		content += '\n'
	}

	if (nestedSections.length > 0) {
		content += nestedSections.join('\n')
	}

	return content
}

interface SectionContent {
	linkItems: string[]
	nestedSections: string[]
}

interface AssembleSectionTOCOptions {
	sectionText: string | undefined
	depth: number
	content: SectionContent
	includeHeader: boolean
}

/**
 * Assembles the final TOC string from a section header, leaf links, and nested sub-sections.
 *
 * @param options - Options for assembling the section TOC.
 * @param options.sectionText - Section title.
 * @param options.depth - Header depth level.
 * @param options.content - Flat link list and nested section strings that form the section body.
 * @param options.includeHeader - Whether to include the section header.
 * @returns Final TOC string
 */
function assembleSectionTOC({
	sectionText,
	depth,
	content,
	includeHeader,
}: AssembleSectionTOCOptions): string {
	const { linkItems, nestedSections } = content
	if (linkItems.length === 0 && nestedSections.length === 0) {
		return ''
	}

	return (includeHeader ? buildHeader(sectionText, depth) : '') + buildContent(linkItems, nestedSections)
}

interface ResolveNestedSectionsOptions {
	sectionBase: string
	base: string
	depth: number
	headingPrefix?: string
	domain?: LlmstxtSettings['domain']
	linksExtension?: LinksExtension | undefined
	ignorePatterns?: IgnorePatterns
}

/**
 * Recursively processes nested sidebar items into TOC sections.
 *
 * Filters only items that contain children, processes them via
 * {@link processSidebarSection}, and removes empty results.
 *
 * @param items - Sidebar items to inspect for nested sections
 * @param findFile - Lookup shared by all sections in this output
 * @param options - Configuration for link resolution and heading depth
 * @param options.sectionBase - Base path defined at the current section level
 * @param options.base - Global/base fallback path for resolving links
 * @param options.depth - Current heading depth level
 * @param options.domain - Optional domain used for absolute URL generation
 * @param options.linksExtension - Optional extension to append to generated links
 * @returns Array of non-empty TOC strings for nested sections
 */
async function resolveNestedSections(
	items: DefaultTheme.SidebarItem[],
	findFile: FindSidebarFile,
	options: ResolveNestedSectionsOptions,
): Promise<string[]> {
	const { sectionBase, base, depth, domain, headingPrefix, linksExtension, ignorePatterns } = options

	const nestedItems = items.filter(
		(item): item is DefaultTheme.SidebarItem & { items: DefaultTheme.SidebarItem[] } =>
			Array.isArray(item.items) && item.items.length > 0,
	)

	const results = await Promise.all(
		nestedItems.map(async (item) =>
			// oxlint-disable-next-line no-use-before-define
			processSidebarSection(item, findFile, {
				// oxlint-disable-next-line typescript/no-unnecessary-condition
				base: item.base ?? sectionBase ?? base ?? '',
				depth,
				domain,
				headingPrefix,
				ignorePatterns,
				linksExtension,
			}),
		),
	)

	return results.filter((section_) => section_.trim() !== '')
}

interface ProcessSidebarSectionOptions {
	domain?: LlmstxtSettings['domain']
	linksExtension?: LinksExtension | undefined
	depth?: number
	base?: string
	headingPrefix?: string
	ignorePatterns?: IgnorePatterns
}

/**
 * Processes a sidebar section and converts it into a TOC string.
 *
 * Resolves both direct link items and nested sections recursively,
 * then combines them into a formatted markdown structure.
 *
 * @param section - Sidebar section to process
 * @param findFile - Lookup shared by all sections in this output
 * @param options - Additional options for processing the section
 * @param options.domain - Optional domain used for absolute URL generation
 * @param options.linksExtension - Optional extension to append to generated links
 * @param options.depth - Current heading depth level (default: 3)
 * @param options.base - Base path used for resolving relative links
 * @returns A markdown-formatted TOC string for the section, or empty string if no content
 */
// oxlint-disable-next-line max-lines-per-function
async function processSidebarSection(
	section: DefaultTheme.SidebarItem,
	findFile: FindSidebarFile,
	options: ProcessSidebarSectionOptions = {},
): Promise<string> {
	if (!section.items || !Array.isArray(section.items)) {
		return ''
	}

	const {
		domain,
		linksExtension,
		// oxlint-disable-next-line no-magic-numbers
		depth = 2,
		base = '',
		headingPrefix,
		ignorePatterns,
	} = options

	const sectionBase = section.base ?? ''

	const linkItems = await resolveLeafItems(section.items, findFile, {
		base,
		domain,
		ignorePatterns,
		linksExtension,
		sectionBase,
	})
	const nestedItems = section.items.filter(
		(item): item is DefaultTheme.SidebarItem & { items: DefaultTheme.SidebarItem[] } =>
			Array.isArray(item.items) && item.items.length > 0,
	)
	const collapseIntoChild = linkItems.length === 0 && section.items.length === 1 && nestedItems.length === 1
	const sectionHeading = [headingPrefix, section.text].filter(Boolean).join(' / ')
	const nonEmptyNestedSections = await resolveNestedSections(section.items, findFile, {
		base,
		depth: collapseIntoChild || section.text === undefined ? depth : depth + 1,
		domain,
		headingPrefix: collapseIntoChild ? sectionHeading : undefined,
		ignorePatterns,
		linksExtension,
		sectionBase,
	})

	return collapseIntoChild
		? buildContent(linkItems, nonEmptyNestedSections)
		: assembleSectionTOC({
				content: { linkItems, nestedSections: nonEmptyNestedSections },
				depth,
				includeHeader: sectionHeading !== '',
				sectionText: sectionHeading,
			})
}

/** Options for generating a Table of Contents (TOC). */
export interface GenerateTOCOptions {
	/** Optional domain to prefix URLs with. */
	domain?: LlmstxtSettings['domain']

	/** Optional VitePress sidebar configuration. */
	sidebarConfig?: DefaultTheme.Sidebar

	/** Whether to include unlisted pages in the generated TOC. */
	includeUnlistedPages?: boolean

	/** The link extension for generated links. */
	linksExtension?: LinksExtension

	/**
	 * The base URL path from VitePress config.
	 *
	 * {@link VitePressConfig.base}
	 */
	base?: VitePressConfig['base'] | undefined

	/**
	 * Optional directory filter to only include files within the specified directory. If not provided, all
	 * files will be included.
	 */
	directoryFilter?: string | undefined

	/**
	 * Optional ignore patterns for the current output. Sidebar links that match these patterns are skipped
	 * silently instead of emitting a "no matching file" warning.
	 */
	ignorePatterns?: IgnorePatterns
}

/**
 * Filters prepared files based on a directory filter.
 *
 * @param preparedFiles - All prepared files
 * @param directoryFilter - Optional directory filter
 * @returns Filtered list of files
 */
function filterFiles(preparedFiles: PreparedFile[], directoryFilter?: string): PreparedFile[] {
	if (typeof directoryFilter !== 'string') {
		return preparedFiles
	}

	if (directoryFilter === '.') {
		return preparedFiles
	}

	const normalizedFilter = transformToPosixPath(directoryFilter)

	return preparedFiles.filter((file) => {
		const normalizedPath = transformToPosixPath(file.path)
		return normalizedPath.startsWith(`${normalizedFilter}/`) || normalizedPath === normalizedFilter
	})
}

interface GenerateFileEntriesOptions {
	domain?: LlmstxtSettings['domain']
	linksExtension?: LinksExtension
	base?: string
}

async function generateFileEntries(
	files: PreparedFile[],
	{ domain, linksExtension, base = '' }: GenerateFileEntriesOptions,
): Promise<string[]> {
	return Promise.all(
		files.map(async (file) =>
			generateTOCLink(file, { base, domain, extension: linksExtension, relativePath: file.path }),
		),
	)
}

/**
 * Finds files that are not included in sidebar paths.
 *
 * @param files - Files to check
 * @param sidebarPaths - Paths extracted from sidebar
 * @returns Files not present in sidebar
 */
function findUnsortedFiles(files: PreparedFile[], sidebarPaths: string[]): PreparedFile[] {
	const listed = new Set(sidebarPaths.map((link) => normalizeLinkPath(link)))
	return files.filter((file) => {
		const relativePath = `/${sidebarFilePath(file)}`
		return !fileLinkPaths(relativePath).some((key) => listed.has(key))
	})
}

function getSidebarSections(sidebar: DefaultTheme.SidebarItem[]): DefaultTheme.SidebarItem[] {
	return sidebar.filter((section) => Array.isArray(section.items) && section.items.length > 0)
}

async function generateSectionTOC({
	sections,
	files,
	domain,
	linksExtension,
	base,
	ignorePatterns,
}: GenerateSectionTOCOptions): Promise<string> {
	const findFile = createSidebarFileLookup(files)
	const results = await Promise.all(
		sections.map(async (section) =>
			processSidebarSection(section, findFile, {
				base,
				depth: 2,
				domain,
				ignorePatterns,
				linksExtension,
			}),
		),
	)

	return `${results.join('\n')}\n`
}

/**
 * Flattens the sidebar configuration when it's an object with path keys.
 *
 * @param sidebarConfig - The sidebar configuration from VitePress.
 * @returns An array of sidebar items.
 */
export function flattenSidebarConfig(sidebarConfig: DefaultTheme.Sidebar): DefaultTheme.SidebarItem[] {
	// If it's already an array, return as is
	if (Array.isArray(sidebarConfig)) {
		return sidebarConfig
	}

	// If it's an object with path keys, flatten it
	if (typeof sidebarConfig === 'object') {
		return Object.values(sidebarConfig).flat()
	}

	// If it's neither, return an empty array
	return []
}

interface GenerateSidebarTOCOptions {
	sidebarConfig: DefaultTheme.Sidebar
	files: PreparedFile[]

	domain?: LlmstxtSettings['domain']
	linksExtension?: LinksExtension

	includeUnlistedPages?: boolean

	base?: string

	ignorePatterns?: IgnorePatterns
}

interface GenerateSectionTOCOptions extends Omit<GenerateSidebarTOCOptions, 'sidebarConfig'> {
	sections: DefaultTheme.SidebarItem[]
}

async function generateUnlistedPagesSectionTOC({
	sections,
	files,
	domain,
	linksExtension,
	base,
}: GenerateSectionTOCOptions): Promise<string> {
	const sidebarPaths = await collectPathsFromSidebarItems(sections)

	const unsortedFiles = findUnsortedFiles(files, sidebarPaths)

	if (unsortedFiles.length === 0) {
		return ''
	}

	const entries = await generateFileEntries(unsortedFiles, { base, domain, linksExtension })

	return `## Other\n\n${entries.join('')}`
}

/**
 * Generates TOC content based on sidebar configuration.
 *
 * @param options - Function options
 * @param options.sidebarConfig - Sidebar configuration
 * @param options.files - Filtered files
 * @param options.domain - Optional domain
 * @param options.linksExtension - Optional link extension
 * @param options.includeUnlistedPages - Whether to include unlisted pages in the generated TOC
 * @param options.base - Base path
 *
 * @returns TOC string or empty string if sidebar is empty
 */
async function generateSidebarTOC({
	sidebarConfig,
	files,
	domain,
	linksExtension,
	includeUnlistedPages = true,
	base = '',
	ignorePatterns,
}: GenerateSidebarTOCOptions): Promise<string> {
	const flattenedSidebar = flattenSidebarConfig(sidebarConfig)

	if (flattenedSidebar.length === 0) {
		return ''
	}

	const sections = getSidebarSections(flattenedSidebar)

	const generatedTOC = await Promise.all([
		generateSectionTOC({
			base,
			domain,
			files,
			ignorePatterns,
			linksExtension,
			sections,
		}),
		includeUnlistedPages
			? generateUnlistedPagesSectionTOC({
					base,
					domain,
					files,
					ignorePatterns,
					linksExtension,
					sections,
				})
			: Promise.resolve(''),
	])

	return generatedTOC.join('')
}

/**
 * Generates a Table of Contents (TOC) for the provided prepared files.
 *
 * If a sidebar configuration is provided, the TOC is structured according
 * to it. Otherwise, a flat TOC is generated.
 *
 * @param preparedFiles - Prepared file metadata
 * @param options - TOC generation options
 * @returns Markdown-formatted TOC string
 */
export async function generateTOC(
	preparedFiles: PreparedFile[],
	options: GenerateTOCOptions,
): Promise<string> {
	const {
		domain,
		sidebarConfig,
		linksExtension,
		base,
		directoryFilter,
		includeUnlistedPages = true,
		ignorePatterns,
	} = options

	const filteredFiles = filterFiles(preparedFiles, directoryFilter)

	if (sidebarConfig) {
		const sidebarTOC = await generateSidebarTOC({
			base,
			domain,
			files: filteredFiles,
			ignorePatterns,
			includeUnlistedPages,
			linksExtension,
			sidebarConfig,
		})

		if (sidebarTOC) {
			return sidebarTOC
		}
	}

	const entries = await generateFileEntries(filteredFiles, { base, domain, linksExtension })

	return entries.length > 0 ? `## Table of Contents\n\n${entries.join('')}` : ''
}
