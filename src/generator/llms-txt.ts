import type { GrayMatterFile, Input } from '@11ty/gray-matter'
import type { DefaultTheme } from 'vitepress'

import type { LinksExtension, PreparedFile, VitePressConfig } from '@/internal-types'
import type { LlmstxtSettings } from '@/types'

import { defaultLLMsTxtTemplate } from '@/constants'
import { generateTOC, type IgnorePatterns } from '@/generator/toc'
import { clearGrayMatterCache } from '@/utils/helpers'
import { extractTitle } from '@/utils/markdown'
import { expandTemplate } from '@/utils/template-utils'

/** Options for generating the `llms.txt` file. */
export interface GenerateLLMsTxtOptions {
	/** `index.md` file. */
	indexMdFile: GrayMatterFile<Input>

	/** Template to use for generating `llms.txt`. */
	LLMsTxtTemplate?: LlmstxtSettings['customLLMsTxtTemplate']

	/** Template variables for `customLLMsTxtTemplate`. */
	templateVariables?: LlmstxtSettings['customTemplateVariables']

	/** The VitePress configuration. */
	vitepressConfig: VitePressConfig['vitepress']['userConfig']

	/**
	 * The resolved base URL path, which includes the `--base` CLI option. Falls back to the `base` of
	 * `vitepressConfig`.
	 *
	 * {@link VitePressConfig.base}
	 */
	base?: VitePressConfig['base']

	/** The base domain for the generated links. */
	domain?: LlmstxtSettings['domain']

	/** Base URL used to resolve relative links in llms.txt v2.1. */
	baseUrl?: LlmstxtSettings['baseUrl']

	/** The link extension for generated links. */
	linksExtension?: LinksExtension | undefined

	/** Optional sidebar configuration for organizing the TOC. */
	sidebar?: DefaultTheme.Sidebar

	/**
	 * Optional directory filter to only include files within the specified directory. If not provided, all
	 * files will be included.
	 */
	directoryFilter?: string | undefined

	/** Whether to include unlisted pages in the generated TOC. */
	includeUnlistedPages?: boolean

	/**
	 * Optional ignore patterns for this output. Sidebar links matching these patterns are omitted from the
	 * TOC without a warning.
	 */
	ignorePatterns?: IgnorePatterns
}

const resolveTitle = (
	variables: NonNullable<LlmstxtSettings['customTemplateVariables']>,
	indexMdFile: GrayMatterFile<Input>,
	vitepressConfig: GenerateLLMsTxtOptions['vitepressConfig'],
): void => {
	variables['title'] ??=
		// oxlint-disable-next-line typescript/no-unsafe-member-access
		indexMdFile.data['hero']?.name ??
		indexMdFile.data['title'] ??
		vitepressConfig.title ??
		vitepressConfig.titleTemplate ??
		extractTitle(indexMdFile) ??
		'LLMs Documentation'
}

const resolveDescription = (
	variables: NonNullable<LlmstxtSettings['customTemplateVariables']>,
	indexMdFile: GrayMatterFile<Input>,
	vitepressConfig: GenerateLLMsTxtOptions['vitepressConfig'],
): void => {
	variables['description'] ??=
		// oxlint-disable-next-line typescript/no-unsafe-member-access
		indexMdFile.data['hero']?.text ??
		vitepressConfig.description ??
		indexMdFile.data['description'] ??
		indexMdFile.data['titleTemplate']

	if (typeof variables['description'] === 'string') {
		variables['description'] = `> ${variables['description']}`
	}
}

const resolveDetails = (
	variables: NonNullable<LlmstxtSettings['customTemplateVariables']>,
	indexMdFile: GrayMatterFile<Input>,
): void => {
	variables['details'] ??=
		// oxlint-disable-next-line typescript/no-unsafe-member-access
		indexMdFile.data['hero']?.['tagline'] ??
		indexMdFile.data['tagline'] ??
		(variables['description'] === undefined && 'This file contains links to all documentation sections.')
}

const resolveBaseUrl = (
	variables: NonNullable<LlmstxtSettings['customTemplateVariables']>,
	baseUrl: string | undefined,
	hostname: string | undefined,
): void => {
	const resolvedBaseUrl = baseUrl ?? hostname
	variables['baseUrl'] ??=
		typeof resolvedBaseUrl === 'string' && resolvedBaseUrl.trim().length > 0
			? `Base URL: ${resolvedBaseUrl.trim().replace(/\/+$/u, '')}/`
			: undefined
}

const resolveTemplateVariables = ({
	indexMdFile,
	templateVariables = {},
	vitepressConfig,
	domain,
	baseUrl,
}: GenerateLLMsTxtOptions): NonNullable<LlmstxtSettings['customTemplateVariables']> => {
	const variables = { ...templateVariables }
	resolveTitle(variables, indexMdFile, vitepressConfig)
	resolveDescription(variables, indexMdFile, vitepressConfig)
	resolveDetails(variables, indexMdFile)
	if (domain === undefined) {
		resolveBaseUrl(variables, baseUrl, vitepressConfig.sitemap?.hostname)
	}
	return variables
}

/**
 * Generates a LLMs.txt file with a table of contents and links to all documentation sections.
 *
 * @param preparedFiles - An array of prepared files.
 * @param options - Options for generating the `llms.txt` file.
 * @param options.indexMdFile - The index markdown file object.
 * @param options.LLMsTxtTemplate - Custom template string for the file.
 * @param options.templateVariables - Variables to inject into the template.
 * @param options.vitepressConfig - The VitePress configuration object.
 * @param options.base - The resolved base URL path.
 * @param options.domain - The base domain for absolute URLs.
 * @param options.sidebar - Custom sidebar configuration.
 * @param options.directoryFilter - Filter function or pattern for files.
 * @returns A string representing the content of the `llms.txt` file.
 */
export async function generateLLMsTxt(
	preparedFiles: PreparedFile[],
	{
		indexMdFile,
		LLMsTxtTemplate = defaultLLMsTxtTemplate,
		templateVariables = {},
		vitepressConfig,
		base = vitepressConfig.base,
		domain,
		baseUrl,
		sidebar,
		directoryFilter,
		includeUnlistedPages,
		ignorePatterns,
	}: GenerateLLMsTxtOptions,
): Promise<string> {
	clearGrayMatterCache()

	const variables = resolveTemplateVariables({
		baseUrl,
		domain,
		indexMdFile,
		templateVariables,
		vitepressConfig,
	})

	variables['toc'] ??= await generateTOC(preparedFiles, {
		base,
		directoryFilter,
		domain,
		ignorePatterns,
		includeUnlistedPages,
		sidebarConfig: sidebar ?? vitepressConfig.themeConfig?.sidebar,
	})

	return expandTemplate(LLMsTxtTemplate, variables)
}
