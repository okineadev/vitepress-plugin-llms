import type { Connect, ViteDevServer } from 'vite'

import fs from 'node:fs'
import path from 'node:path'
import pc from 'picocolors'

import type { VitePressConfig } from '@/internal-types'

import log from '@/utils/logger'

/** Configures the development server to handle `llms.txt` and markdown files for LLMs. */
// oxlint-disable-next-line jsdoc/require-param
function configureDevServer(server: ViteDevServer, config: VitePressConfig): void {
	log.info('Dev server configured for serving plain text docs for LLMs')
	server.middlewares.use(
		// oxlint-disable-next-line typescript/ban-ts-comment
		// @ts-expect-error
		// oxlint-disable-next-line max-statements
		(req: Omit<Connect.IncomingMessage, 'url'> & { url: string }, res, next): void => {
			if (req.url.endsWith('.md') || req.url.endsWith('.txt')) {
				try {
					// `req.url` is absolute and includes the site base (e.g. `/base/guide/page.md`), so strip the base before resolving it against the output directory
					const base = config.base || '/'
					// Decode each filename once, keeping the browser's path segments intact.
					const url = req.url.split('/').map(decodeURIComponent)
					if (url.some((part) => part === '..' || part.includes('/') || part.includes('\\'))) {
						return next()
					}
					const pathname = url.join('/')
					const urlWithoutBase = pathname.startsWith(base) ? pathname.slice(base.length) : pathname
					const filePath = path.join(config.vitepress.outDir || 'dist', urlWithoutBase)
					const content = fs.readFileSync(filePath, 'utf8')
					res.setHeader('Content-Type', 'text/plain; charset=utf-8')
					res.end(content)
					return
				} catch {
					log.warn(`Failed to return ${pc.cyan(req.url)}: File not found`)
				}
			}

			// Pass to next middleware if not handled
			next()
		},
	)
}

export default configureDevServer
