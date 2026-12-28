import type { ViteDevServer } from 'vite'

import { describe, expect, it } from 'bun:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import type { VitePressConfig } from '@/internal-types'

import configureDevServer from '@/plugin/dev-server'

type Middleware = (
	req: { url: string },
	res: { setHeader: (name: string, value: string) => void; end: (body: string) => void },
	next: () => void,
) => void

/** Registers the middleware and requests `url` from it, returning the served body or `undefined`. */
function request(outDir: string, url: string, base = '/'): string | undefined {
	let middleware: Middleware | undefined
	const use = (handler: Middleware) => {
		middleware = handler
	}
	configureDevServer(
		{ middlewares: { use } } as unknown as ViteDevServer,
		{
			base,
			vitepress: { outDir },
		} as unknown as VitePressConfig,
	)

	if (!middleware) throw new Error('Expected the dev server to register a middleware')
	let body: string | undefined
	middleware({ url }, { end: (content) => (body = content), setHeader: () => undefined }, () => undefined)
	return body
}

// cspell:words руководство начало документы
describe('dev server middleware', () => {
	const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'llms-dev-server-'))
	fs.mkdirSync(path.join(outDir, 'руководство'), { recursive: true })
	fs.writeFileSync(path.join(outDir, 'guide.md'), 'plain')
	fs.writeFileSync(path.join(outDir, 'руководство', 'начало.md'), 'cyrillic')
	fs.writeFileSync(path.join(outDir, 'my page.md'), 'space')
	fs.writeFileSync(path.join(outDir, '100%.txt'), 'percent')

	it('serves a file with an ASCII name', () => {
		expect(request(outDir, '/guide.md')).toBe('plain')
	})

	it('serves a file whose name has Cyrillic characters when the browser percent-encodes the URL', () => {
		expect(request(outDir, encodeURI('/руководство/начало.md'))).toBe('cyrillic')
	})

	it('serves a file whose name has a space', () => {
		expect(request(outDir, '/my%20page.md')).toBe('space')
	})

	it('serves a file when the site base has non-ASCII characters', () => {
		expect(request(outDir, encodeURI('/документы/guide.md'), '/документы/')).toBe('plain')
	})

	it('serves a text file with an encoded percent sign', () => {
		expect(request(outDir, '/100%25.txt')).toBe('percent')
	})

	it('does not throw on a malformed percent sequence', () => {
		expect(request(outDir, '/100%.md')).toBeUndefined()
	})
})
