import type { Definition, Html, Link, Root } from 'mdast'
import type { VFile } from 'vfile'

import { fromMarkdown } from 'mdast-util-from-markdown'
import { visit } from 'unist-util-visit'

import type { IncludeExpansion, IncludeOptions, SourceSpan } from './types'

import processIncludes from './includes'
import { includesRE, snippetRE } from './patterns'
import processSnippets from './snippets'
import { htmlSourceSpans, parserOffset, sourceAt } from './source-spans'

export type { IncludeOptions } from './types'

interface IncludeSources {
	html: WeakMap<Html, SourceSpan[]>
	links: WeakMap<Definition | Link, string>
}

function recordSources(tree: Root, { content, spans }: IncludeExpansion, sources: IncludeSources): void {
	if (spans === undefined) {
		return
	}
	const offset = parserOffset(content)
	visit(tree, ['link', 'definition', 'html'] as const, (node) => {
		if (node.type === 'html') {
			// An include can insert another HTML node that the outer traversal visits next.
			if (node.value.search(includesRE) !== -1) {
				sources.html.set(node, htmlSourceSpans(node, content, spans))
			}
		} else if (node.position?.start.offset !== undefined) {
			const source = sourceAt(spans, node.position.start.offset + offset)
			if (source !== undefined) {
				sources.links.set(node, source)
			}
		}
	})
}

/** Remark plugin for markdown file inclusion and code snippets (VitePress-style) */
// oxlint-disable-next-line jsdoc/require-returns
function remarkInclude({ srcDir, linkSources, sourcePath }: IncludeOptions) {
	return () =>
		(tree: Root, file: VFile): void => {
			const includes: string[] = []
			const options = { filePath: file.path, includes, srcDir }
			const sources: IncludeSources | undefined =
				linkSources === undefined ? undefined : { html: new WeakMap(), links: linkSources }

			// oxlint-disable-next-line max-statements
			visit(tree, (node, index, parent) => {
				if (parent === undefined || typeof index !== 'number') {
					return
				}

				if (node.type === 'html' && includesRE.test(node.value)) {
					const inputSpans =
						sources === undefined
							? undefined
							: (sources.html.get(node) ?? [
									{ end: node.value.length, sourcePath: sourcePath ?? file.path, start: 0 },
								])
					const expansion = processIncludes({ ...options, content: node.value }, inputSpans)
					if (expansion.content !== node.value) {
						const parsed = fromMarkdown(expansion.content)
						if (sources !== undefined) {
							recordSources(parsed, expansion, sources)
						}
						parent.children.splice(index, 1, ...parsed.children)
					}
				} else if (node.type === 'text' && snippetRE.test(node.value)) {
					const snippets = processSnippets({ ...options, content: node.value })
					if (snippets !== undefined) {
						parent.children.splice(index, 1, ...snippets)
					}
				}
			})

			file.data['includes'] = includes
		}
}

export default remarkInclude
