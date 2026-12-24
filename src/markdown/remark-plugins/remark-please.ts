import type { Parent, Root } from 'mdast'

import { type BuildVisitor, visit } from 'unist-util-visit'

import type { NotUndefined } from '@/internal-types'

import { fullTagRegex, tagRegex } from '@/constants'

type HtmlVisitorArgs = NotUndefined<Parameters<BuildVisitor<Root, 'html'>>>

interface PluginContext {
	intent: 'remove' | 'unwrap'
	fullTagRx: RegExp
	openTagRx: RegExp
	closeTagRx: RegExp
}

interface NodePosition {
	node: HtmlVisitorArgs[0]
	index: number
	parent: Parent
}

function handleFullTag(ctx: PluginContext, pos: NodePosition): boolean {
	const match = ctx.fullTagRx.exec(pos.node.value)
	if (!match) {
		return false
	}
	if (ctx.intent === 'remove') {
		pos.parent.children.splice(pos.index, 1)
	} else if (typeof match[1] === 'string') {
		pos.node.value = match[1].trim()
	}
	return true
}

function findClosingTag(ctx: PluginContext, pos: NodePosition): number {
	for (let index = pos.index + 1; index < pos.parent.children.length; index += 1) {
		const node = pos.parent.children[index]
		if (node?.type === 'html' && ctx.closeTagRx.test(node.value)) {
			return index
		}
	}
	return -1
}

function handleSplitTag(ctx: PluginContext, pos: NodePosition): void {
	if (!ctx.openTagRx.test(pos.node.value)) {
		return
	}
	const closeIndex = findClosingTag(ctx, pos)
	if (closeIndex === -1) {
		return
	}
	if (ctx.intent === 'remove') {
		pos.parent.children.splice(pos.index, closeIndex - pos.index + 1)
	} else {
		pos.parent.children.splice(closeIndex, 1)
		pos.parent.children.splice(pos.index, 1)
	}
}

function removeEmptyParagraphs(tree: Root): void {
	const paragraphsToRemove: { index: number; parent: Parent }[] = []
	visit(tree, 'paragraph', (node, index, parent) => {
		if (!parent || typeof index !== 'number') {
			return
		}
		const [firstChild] = node.children
		if (
			node.children.length === 0 ||
			(node.children.length === 1 && firstChild?.type === 'text' && firstChild.value.trim() === '')
		) {
			paragraphsToRemove.push({ index, parent })
		}
	})
	for (const { index, parent } of paragraphsToRemove.reverse()) {
		parent.children.splice(index, 1)
	}
}

function remarkPlease(intent: 'remove' | 'unwrap', tag: string) {
	const ctx: PluginContext = {
		closeTagRx: tagRegex(tag, 'closed'),
		fullTagRx: fullTagRegex(tag),
		intent,
		openTagRx: tagRegex(tag, 'open'),
	}
	return () =>
		(tree: Root): Root => {
			const nodesToProcess: HtmlVisitorArgs[] = []
			visit(tree, 'html', (node, index, parent) => {
				if (parent && typeof index === 'number') {
					nodesToProcess.push([node, index, parent])
				}
			})
			for (const [node, index, parent] of nodesToProcess.reverse()) {
				const pos = { index, node, parent }
				if (!handleFullTag(ctx, pos)) {
					handleSplitTag(ctx, pos)
				}
			}
			removeEmptyParagraphs(tree)
			return tree
		}
}

export default remarkPlease
