import type { Definition, Link, Root } from 'mdast'
import type { OutputBundle } from 'rollup'

import matter from '@11ty/gray-matter'
import path from 'node:path'
import { visit } from 'unist-util-visit'

import type { PreparedFile, VitePressConfig } from '@/internal-types'
import type { LlmstxtSettings, MarkdownLinkContext, MarkdownLinkTransform } from '@/types'

import { processVPParams } from '@/utils/dynamic-routes'
import { extractTitle } from '@/utils/markdown'
import { resolveOutputFilePath } from '@/utils/vitepress-rewrites'

import createMarkdownProcessor from './markdown-processor'

function extractImageMap(bundle: OutputBundle): Map<string, string> {
	const imageMap = new Map<string, string>()
	if (typeof bundle !== 'object') {
		return imageMap
	}
	for (const asset of Object.values(bundle)) {
		if (/(?:png|jpe?g|gif|svg|webp)$/iu.test(path.extname(asset.fileName))) {
			const name = path.posix.basename(asset.fileName)
			imageMap.set(name, asset.fileName)
		}
	}
	return imageMap
}

function resolvePagePath(file: string, workDir: string, rewrites: VitePressConfig['rewrites']): string {
	const resolved = path.relative(workDir, resolveOutputFilePath(file, workDir, rewrites))
	const directory = path.dirname(resolved)
	return path.basename(resolved) === 'index.md' && directory !== '.' && directory !== ''
		? `${directory}.md`
		: resolved
}

interface PageLinkTransform {
	linkSources: WeakMap<Definition | Link, string>
	transformLink: MarkdownLinkTransform
}

function transformMarkdownLinks(
	tree: Root,
	{ linkSources, transformLink }: PageLinkTransform,
	context: MarkdownLinkContext,
): boolean {
	const outputPath = context.outputPath.split(path.sep).join('/')
	let changed = false
	visit(tree, ['link', 'definition'] as const, (node) => {
		const includedPath = linkSources.get(node)
		const sourcePath = includedPath === undefined ? context.sourcePath : path.resolve(includedPath)
		const url = transformLink(node.url, { outputPath, sourcePath })
		if (typeof url === 'string' && url !== node.url) {
			node.url = url
			changed = true
		}
	})
	return changed
}

interface DynamicRouteSource {
	fullPath: string
	route: string
}

type MarkdownSiteConfig = Pick<VitePressConfig['vitepress'], 'srcDir' | 'userConfig'> & {
	dynamicRoutes?: { routes: DynamicRouteSource[] } | DynamicRouteSource[]
}

function resolveDynamicSources({ dynamicRoutes, srcDir }: MarkdownSiteConfig): Map<string, string> {
	const sources = new Map<string, string>()
	// VitePress 2 stores the resolved routes directly in an array.
	const routes = Array.isArray(dynamicRoutes) ? dynamicRoutes : dynamicRoutes?.routes
	for (const { fullPath, route } of routes ?? []) {
		const generatedPath = path.resolve(fullPath)
		// VitePress loads the first matching route when more than one generates the same page.
		if (!sources.has(generatedPath)) {
			sources.set(generatedPath, path.resolve(srcDir, route))
		}
	}
	return sources
}

interface MarkdownPreparation {
	bundle: OutputBundle
	mdFiles: Map<string, string>
	settings: Pick<
		Required<LlmstxtSettings>,
		| 'generateLLMFriendlyDocsForEachPage'
		| 'generateLLMsFullTxt'
		| 'stripHTML'
		| 'transformLink'
		| 'workDir'
	>
	config: { vitepress: MarkdownSiteConfig }
}

async function prepareMarkdownFiles({
	bundle,
	mdFiles,
	settings,
	config,
}: MarkdownPreparation): Promise<PreparedFile[]> {
	const imageMap = extractImageMap(bundle)
	const { stripHTML, workDir } = settings
	const { userConfig } = config.vitepress
	const transformLink =
		settings.generateLLMFriendlyDocsForEachPage || settings.generateLLMsFullTxt
			? settings.transformLink
			: undefined
	const routeSources = transformLink === undefined ? undefined : resolveDynamicSources(config.vitepress)
	return Promise.all(
		[...mdFiles].map(async ([file, content]) => {
			const linkTransform: PageLinkTransform | undefined =
				transformLink === undefined ? undefined : { linkSources: new WeakMap(), transformLink }
			const absolutePath = path.resolve(file)
			const sourcePath = routeSources?.get(absolutePath) ?? absolutePath
			const processor = createMarkdownProcessor({
				imageMap,
				linkSources: linkTransform?.linkSources,
				sourcePath,
				stripHTML,
				workDir,
			})
			const input = { cwd: workDir, path: file, value: processVPParams(content) }
			const tree = await processor.run(processor.parse(input), input)
			const processedMarkdown = matter(processor.stringify(tree, input))
			// Keep table-of-contents labels and ordering independent of transformed URLs in headings.
			const title = extractTitle(processedMarkdown)?.trim() ?? 'Untitled'
			const outputPath = resolvePagePath(file, workDir, userConfig.rewrites)
			return {
				file:
					linkTransform !== undefined &&
					transformMarkdownLinks(tree, linkTransform, { outputPath, sourcePath })
						? matter(processor.stringify(tree, input))
						: processedMarkdown,
				path: outputPath,
				title,
			}
		}),
	)
}

export default prepareMarkdownFiles
