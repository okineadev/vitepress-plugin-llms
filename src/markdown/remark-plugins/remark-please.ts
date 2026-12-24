import type { Html, Paragraph, Parent, Root } from 'mdast'

import { fullTagRegex, tagRegex } from '@/constants'

interface PluginContext {
	intent: 'remove' | 'unwrap'
	fullTagRx: RegExp
	openTagRx: RegExp
	closeTagRx: RegExp
}

interface NodePosition {
	node: Html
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

function isEmptyParagraph(node: Paragraph): boolean {
	const [firstChild] = node.children
	return (
		node.children.length === 0 ||
		(node.children.length === 1 && firstChild?.type === 'text' && firstChild.value.trim() === '')
	)
}

function processChildren(parent: Parent, ctx: PluginContext): void {
	// Walk backwards so removing a tag or its following siblings leaves earlier indexes valid.
	for (let index = parent.children.length - 1; index >= 0; index -= 1) {
		const node = parent.children[index]!
		if (node.type === 'html') {
			const pos = { index, node, parent }
			if (!handleFullTag(ctx, pos)) {
				handleSplitTag(ctx, pos)
			}
		} else if ('children' in node) {
			processChildren(node, ctx)
			if (node.type === 'paragraph' && isEmptyParagraph(node)) {
				parent.children.splice(index, 1)
			}
		}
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
			processChildren(tree, ctx)
			return tree
		}
}

export default remarkPlease
