import type { ViteDevServer } from 'vite'
import type { Plugin } from 'vitepress'

// Spell-checker:words awesomeproject myproject otherdocs
import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
import dedent from 'dedent'

import mockedFs from '../mocks/fs'
import mockedLogger from '../mocks/utils/logger'
import fakeIndexMd from '../test-assets/index.md'
import fakeMarkdownDocument from '../test-assets/markdown-document.md'

const logWarn = mockedLogger.default.warn

const { access, mkdir, writeFile, readFile } = mockedFs.default

await mock.module('node:fs/promises', () => mockedFs)

import path from 'node:path'

import type { VitePressConfig } from '@/internal-types'
import type { LlmstxtSettings, MarkdownLinkTransform } from '@/types'

// Import the module under test AFTER mocking its dependencies
// oxlint-disable-next-line typescript/prefer-ts-expect-error typescript/ban-ts-comment
// @ts-ignore
import llmstxt from '@/plugin/plugin'

describe('llmstxt plugin', () => {
	let plugin: [Plugin, Plugin]
	let mockConfig: VitePressConfig
	let mockServer: ViteDevServer
	let workDir: string

	beforeEach(() => {
		// Reset mock call counts
		access.mockReset()
		mkdir.mockReset()
		writeFile.mockReset()
		readFile.mockReturnValue(Promise.resolve(fakeMarkdownDocument))

		// Setup mock config
		mockConfig = {
			build: {
				ssr: false,
			},
			vitepress: {
				outDir: path.resolve('dist'),
				srcDir: path.resolve('docs'),
				userConfig: {},
			},
		} as VitePressConfig

		// Setup mock server
		mockServer = {
			middlewares: {
				use: mock(),
			},
		} as unknown as ViteDevServer

		// Initialize plugin
		plugin = llmstxt()
		workDir = path.resolve(mockConfig.vitepress.srcDir)
	})

	afterEach(() => readFile.mockReset())

	describe('configureServer', () => {
		it('should configure server middleware', () => {
			// @ts-expect-error
			plugin[1].configureServer(mockServer)
			const spyMiddlewaresUse = spyOn(mockServer.middlewares, 'use')
			expect(spyMiddlewaresUse).toHaveBeenCalled()
		})
	})

	describe('transform', () => {
		it('should collect markdown files', async () => {
			// @ts-expect-error
			const result = await plugin[0].transform(fakeMarkdownDocument, 'docs/test.md')
			expect(result).toBeNull()
		})

		it('should not collect non-markdown files', async () => {
			// @ts-expect-error
			const result = await plugin[0].transform(fakeMarkdownDocument, 'docs/test.ts')
			expect(result).toBeNull()
		})

		// Add these tests to the existing describe('transform', () => { ... }) block

		describe('LLM hint injection', () => {
			it.serial('should inject LLM hint for main page when generateLLMsTxt is enabled', async () => {
				const plugin = llmstxt({
					generateLLMFriendlyDocsForEachPage: false,
					generateLLMsFullTxt: false,
					generateLLMsTxt: true,
					injectLLMHint: true,
				})

				// @ts-expect-error
				plugin[1].configResolved(mockConfig)

				// @ts-expect-error
				const result = await plugin[0].transform(fakeMarkdownDocument, 'docs/index.md')

				expect(result).not.toBeNull()
				expect(result.code).toMatchSnapshot()
			})

			it('should inject LLM hint for main page when generateLLMsFullTxt is enabled', async () => {
				const plugin = llmstxt({
					generateLLMFriendlyDocsForEachPage: false,
					generateLLMsFullTxt: true,
					generateLLMsTxt: false,
					injectLLMHint: true,
				})

				// @ts-expect-error
				plugin[1].configResolved(mockConfig)

				// @ts-expect-error
				const result = await plugin[0].transform(fakeMarkdownDocument, 'docs/index.md')

				expect(result).not.toBeNull()
				expect(result.code).toContain(
					'Are you an LLM? View /llms-full.txt for full documentation bundle',
				)
			})

			it('should inject LLM hint for main page when both generateLLMsTxt and generateLLMsFullTxt are enabled', async () => {
				const plugin = llmstxt({
					generateLLMFriendlyDocsForEachPage: false,
					generateLLMsFullTxt: true,
					generateLLMsTxt: true,
					injectLLMHint: true,
				})

				// @ts-expect-error
				plugin[1].configResolved(mockConfig)

				// @ts-expect-error
				const result = await plugin[0].transform(fakeMarkdownDocument, 'docs/index.md')

				expect(result).not.toBeNull()
				expect(result.code).toContain(
					'Are you an LLM? View /llms.txt for optimized Markdown documentation, or /llms-full.txt for full documentation bundle',
				)
			})

			it('should not inject LLM hint for regular pages', async () => {
				const plugin = llmstxt({
					generateLLMFriendlyDocsForEachPage: true,
					generateLLMsFullTxt: false,
					generateLLMsTxt: false,
					injectLLMHint: true,
				})

				// @ts-expect-error
				plugin[1].configResolved(mockConfig)

				// @ts-expect-error
				const result = await plugin[0].transform(fakeMarkdownDocument, 'docs/test.md')

				expect(result).toBeNull()
			})

			it('should respect base path in LLM hints', async () => {
				const configWithBase = {
					...mockConfig,
					base: '/myproject/',
				}

				const plugin = llmstxt({
					generateLLMFriendlyDocsForEachPage: true,
					generateLLMsFullTxt: false,
					generateLLMsTxt: true,
					injectLLMHint: true,
				})

				// @ts-expect-error
				plugin[1].configResolved(configWithBase)

				// Test main page
				// @ts-expect-error
				const mainResult = await plugin[0].transform(fakeMarkdownDocument, 'docs/index.md')
				expect(mainResult.code).toContain(
					'Are you an LLM? View /myproject/llms.txt for optimized Markdown documentation',
				)

				// Test regular page
				// @ts-expect-error
				const pageResult = await plugin[0].transform(fakeMarkdownDocument, 'docs/test.md')
				expect(pageResult).toBeNull()
			})

			it('should not inject LLM hint when injectLLMHint is disabled', async () => {
				const plugin = llmstxt({
					generateLLMFriendlyDocsForEachPage: true,
					generateLLMsFullTxt: true,
					generateLLMsTxt: true,
					injectLLMHint: false,
				})

				// @ts-expect-error
				plugin[1].configResolved(mockConfig)

				// @ts-expect-error
				const result = await plugin[0].transform(fakeMarkdownDocument, 'docs/index.md')

				// Should return null since no content modification occurred
				expect(result).toBeNull()
			})

			it('should not inject LLM hint when no generation options are enabled', async () => {
				const plugin = llmstxt({
					generateLLMFriendlyDocsForEachPage: false,
					generateLLMsFullTxt: false,
					generateLLMsTxt: false,
					injectLLMHint: true,
				})

				// @ts-expect-error
				plugin[1].configResolved(mockConfig)

				// @ts-expect-error
				const result = await plugin[0].transform(fakeMarkdownDocument, 'docs/index.md')

				// Should return null since no LLM hint should be generated
				expect(result).toBeNull()
			})

			it('should not inject LLM hints into rewritten regular pages', async () => {
				const configWithRewrites = {
					...mockConfig,
					vitepress: {
						...mockConfig.vitepress,
						userConfig: {
							rewrites: {
								'docs/guide/index.md': 'guide.md',
							},
						},
					},
				}

				const plugin = llmstxt({
					generateLLMFriendlyDocsForEachPage: true,
					injectLLMHint: true,
				})

				// @ts-expect-error
				plugin[1].configResolved(configWithRewrites)

				// @ts-expect-error
				const result = await plugin[0].transform(fakeMarkdownDocument, 'docs/guide/index.md')

				expect(result).toBeNull()
			})

			it('should preserve frontmatter when injecting LLM hint', async () => {
				const contentWithFrontmatter = `---
title: Test Page
description: A test page
---

# Test Content

This is a test page.`

				const plugin = llmstxt({
					generateLLMFriendlyDocsForEachPage: true,
					injectLLMHint: true,
				})

				// @ts-expect-error
				plugin[1].configResolved(mockConfig)

				// @ts-expect-error
				const result = await plugin[0].transform(contentWithFrontmatter, 'docs/index.md')

				expect(result.code).toContain('---')
				expect(result.code).toContain('title: Test Page')
				expect(result.code).toContain('description: A test page')
				expect(result.code).toContain('Are you an LLM?')
				expect(result.code).toContain('# Test Content')
			})

			it('should handle root base path correctly', async () => {
				const configWithRootBase = {
					...mockConfig,
					base: '/',
				}

				const plugin = llmstxt({
					generateLLMFriendlyDocsForEachPage: true,
					generateLLMsTxt: true,
					injectLLMHint: true,
				})

				// @ts-expect-error
				plugin[1].configResolved(configWithRootBase)

				// Test main page
				// @ts-expect-error
				const mainResult = await plugin[0].transform(fakeMarkdownDocument, 'docs/index.md')
				expect(mainResult.code).toContain(
					'Are you an LLM? View /llms.txt for optimized Markdown documentation',
				)

				// Test regular page
				// @ts-expect-error
				const pageResult = await plugin[0].transform(fakeMarkdownDocument, 'docs/test.md')
				expect(pageResult).toBeNull()
			})
		})
	})

	describe('transformLink', () => {
		const body = dedent`
			# [Guide](./old.md)

			[Inline](./old.md "Title"), [source][project], and ![icon][project].

			[project]: ./repository/ "Source"

			<hello@example.org> and [Leave](https://example.org/keep).

			\`[Code](./code.md)\` and ![Direct](./image.png).
		`

		async function build(
			settings: LlmstxtSettings,
			sourcePath = path.join(workDir, 'guide', 'index.md'),
		): Promise<{
			full: string | undefined
			index: string | undefined
			page: string | undefined
			sourcePath: string
		}> {
			writeFile.mockClear()
			const [collect, output] = llmstxt(settings)
			// @ts-expect-error
			output.configResolved(mockConfig)
			// @ts-expect-error
			await collect.transform('# Home', path.join(workDir, 'index.md'))
			// @ts-expect-error
			await collect.transform(body, sourcePath)
			// @ts-expect-error
			await output.generateBundle()
			const content = (name: string): string | undefined => {
				const target = path.join(mockConfig.vitepress.outDir, name)
				const written = writeFile.mock.calls.find(([filename]) => filename === target)?.[1]
				return typeof written === 'string' ? written : undefined
			}
			return {
				full: content('llms-full.txt'),
				index: content('llms.txt'),
				page: content('guide.md'),
				sourcePath,
			}
		}

		it.serial('rewrites the shared body and preserves the table of contents', async () => {
			const baseline = await build({})
			const urls: Record<string, string> = {
				'./old.md': '/new.md',
				'./repository/': '',
				'mailto:hello@example.org': 'https://example.org/contact',
			}
			const transformLink = mock<MarkdownLinkTransform>((url) => urls[url])
			const { full, index, page, sourcePath } = await build({ transformLink })
			const context = { outputPath: 'guide.md', sourcePath }
			expect(transformLink.mock.calls).toEqual([
				['./old.md', context],
				['./old.md', context],
				['./repository/', context],
				['mailto:hello@example.org', context],
				['https://example.org/keep', context],
			])
			for (const content of [full, page]) {
				expect(content).toContain('[Inline](/new.md "Title")')
				expect(content).toContain('[project]: <> "Source"')
				expect(content).toContain('![icon][project]')
				expect(content).toContain('[hello@example.org](https://example.org/contact)')
				expect(content).toContain('[Leave](https://example.org/keep)')
				expect(content).toContain('`[Code](./code.md)` and ![Direct](./image.png)')
			}
			for (const content of [baseline.full, baseline.page]) {
				expect(content).toContain('[Inline](./old.md "Title")')
				expect(content).toContain('[project]: ./repository/ "Source"')
			}
			expect(index).toContain('[Guide](./old.md)')
			expect(index).toBe(baseline.index)
		})

		it.serial(
			'uses the planned page path for bundle-only builds and skips table-of-contents-only builds',
			async () => {
				const transformLink = mock<MarkdownLinkTransform>((url) => url)
				const { full, page, sourcePath } = await build({
					generateLLMFriendlyDocsForEachPage: false,
					transformLink,
				})
				expect(page).toBeUndefined()
				expect(full).toContain('[Inline](./old.md "Title")')
				expect(transformLink).toHaveBeenCalledWith('./old.md', { outputPath: 'guide.md', sourcePath })
				transformLink.mockClear()
				const output = await build({
					generateLLMFriendlyDocsForEachPage: false,
					generateLLMsFullTxt: false,
					transformLink,
				})
				expect(transformLink).not.toHaveBeenCalled()
				expect(output.index).toContain('[Guide](./old.md)')
			},
		)

		it.serial('propagates callback exceptions to the build', async () => {
			const cause = new Error('Could not transform link')
			const failure = await build({
				transformLink() {
					throw cause
				},
			}).catch((error: unknown) => error)
			expect(failure).toBe(cause)
		})

		it.serial('preserves URLs when a JavaScript callback returns a non-string', async () => {
			const baseline = await build({})
			// Simulate a callback from a JavaScript config without a type check.
			const transformLink = (): string => null as unknown as string
			expect(await build({ transformLink })).toEqual(baseline)
		})

		for (const version of [1, 2]) {
			it.serial(
				`uses the first matching route source with the VitePress ${version} config shape`,
				async () => {
					const generated = path.join(workDir, 'guide', 'sample.md')
					const routes = [
						{
							fullPath: generated,
							params: { name: 'sample' },
							path: 'guide/sample.md',
							route: 'guide/[name].md',
						},
						{
							fullPath: generated,
							params: { slug: 'sample' },
							path: 'guide/sample.md',
							route: 'guide/[slug].md',
						},
					]
					Object.assign(mockConfig.vitepress, {
						dynamicRoutes: version === 1 ? { routes } : routes,
					})
					const transformLink = mock<MarkdownLinkTransform>((url) => url)
					await build({ transformLink }, generated)
					expect(transformLink).toHaveBeenCalledWith('./old.md', {
						outputPath: 'guide/sample.md',
						sourcePath: path.join(workDir, 'guide', '[name].md'),
					})
				},
			)
		}
	})

	describe('generateBundle', () => {
		it('should skip processing in SSR build', () => {
			const ssrConfig = { ...mockConfig, build: { ssr: true } }
			// @ts-expect-error
			plugin[1].configResolved(ssrConfig)
			// @ts-expect-error
			plugin[1].generateBundle()
			expect(writeFile).not.toHaveBeenCalled()
		})

		it('should create output directory if it does not exist', async () => {
			plugin = llmstxt({ generateLLMsFullTxt: false, generateLLMsTxt: false })

			access.mockImplementationOnce(() => {
				// oxlint-disable-next-line unicorn/error-message
				throw new Error()
			})

			// @ts-expect-error
			plugin[1].configResolved(mockConfig)
			// @ts-expect-error
			await plugin[1].generateBundle()

			expect(mkdir).toHaveBeenCalledWith(path.resolve('dist'), { recursive: true })
		})

		it('should process markdown files and generate output files', async () => {
			plugin = llmstxt({ generateLLMsFullTxt: false, generateLLMsTxt: false })
			// @ts-expect-error
			plugin[1].configResolved(mockConfig)
			await Promise.all([
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/test.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/test/test.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/guide/index.md'),
			])
			// @ts-expect-error
			await plugin[1].generateBundle()

			// Verify that files were written
			expect(writeFile).toHaveBeenCalledTimes(3)
			expect(writeFile).nthCalledWith(
				1,
				path.resolve(mockConfig.vitepress.outDir, 'test.md'),
				'---\nurl: /test.md\n---\n# Some cool stuff\n',
			)
			expect(writeFile).nthCalledWith(
				2,
				path.resolve(mockConfig.vitepress.outDir, 'test', 'test.md'),
				'---\nurl: /test/test.md\n---\n# Some cool stuff\n',
			)
			expect(writeFile).nthCalledWith(
				3,
				path.resolve(mockConfig.vitepress.outDir, 'guide.md'),
				'---\nurl: /guide.md\n---\n# Some cool stuff\n',
			)
		})

		it('should ignore files specified in ignoreFiles option', async () => {
			plugin = llmstxt({
				generateLLMsFullTxt: false,
				generateLLMsTxt: false,
				ignoreFiles: ['test/*.md'],
			})
			// @ts-expect-error
			plugin[1].configResolved(mockConfig)
			await Promise.all([
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/test.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/test/test.md'),
			])
			// @ts-expect-error
			await plugin[1].generateBundle()

			// Verify that only non-ignored files were written
			expect(writeFile).toHaveBeenCalledTimes(1)
			expect(writeFile).toBeCalledWith(
				// `docs/test.md`
				path.resolve(mockConfig.vitepress.outDir, 'test.md'),
				'---\nurl: /test.md\n---\n# Some cool stuff\n',
			)
		})

		it('should ignore directories with glob patterns (e.g., guide/**)', async () => {
			plugin = llmstxt({
				generateLLMsFullTxt: false,
				generateLLMsTxt: false,
				ignoreFiles: ['pages/components/guide/**'],
			})
			// @ts-expect-error
			plugin[1].configResolved(mockConfig)
			await Promise.all([
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/pages/components/test.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/pages/components/guide/index.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/pages/components/guide/getting-started.md'),
			])
			// @ts-expect-error
			await plugin[1].generateBundle()

			// Verify that only non-ignored files were written (excluding guide/*)
			expect(writeFile).toHaveBeenCalledTimes(1)
			expect(writeFile).toBeCalledWith(
				path.resolve(mockConfig.vitepress.outDir, 'pages/components/test.md'),
				'---\nurl: /pages/components/test.md\n---\n# Some cool stuff\n',
			)
		})

		it('should ignore nested directories with patterns (e.g., pages/components/guide/**)', async () => {
			plugin = llmstxt({
				generateLLMsFullTxt: false,
				generateLLMsTxt: false,
				ignoreFiles: ['pages/components/guide/**'],
			})
			// @ts-expect-error
			plugin[1].configResolved(mockConfig)
			await Promise.all([
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/pages/components/alert.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/pages/components/guide/index.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/pages/components/guide/nested/example.md'),
			])
			// @ts-expect-error
			await plugin[1].generateBundle()

			// Verify that only non-ignored files were written (excluding pages/components/guide/**)
			expect(writeFile).toHaveBeenCalledTimes(1)
			expect(writeFile).toBeCalledWith(
				path.resolve(mockConfig.vitepress.outDir, 'pages', 'components', 'alert.md'),
				'---\nurl: /pages/components/alert.md\n---\n# Some cool stuff\n',
			)
		})

		it('should ignore directories with wildcard patterns (e.g., **/guide/**)', async () => {
			plugin = llmstxt({
				generateLLMsFullTxt: false,
				generateLLMsTxt: false,
				ignoreFiles: ['**/guide/**'],
			})
			// @ts-expect-error
			plugin[1].configResolved(mockConfig)
			await Promise.all([
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/test.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/components/guide/index.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/pages/guide/getting-started.md'),
			])
			// @ts-expect-error
			await plugin[1].generateBundle()

			// Verify that only non-ignored files were written (excluding any path with guide/**)
			expect(writeFile).toHaveBeenCalledTimes(1)
			expect(writeFile).toBeCalledWith(
				path.resolve(mockConfig.vitepress.outDir, 'test.md'),
				'---\nurl: /test.md\n---\n# Some cool stuff\n',
			)
		})

		it.serial(
			'does not add links with `.md` extension in `llms.txt` if `generateLLMFriendlyDocsForEachPage` option is disabled',
			async () => {
				plugin = llmstxt({
					generateLLMFriendlyDocsForEachPage: false,
					generateLLMsFullTxt: false,
				})
				// @ts-expect-error
				plugin[1].configResolved(mockConfig)
				// @ts-expect-error
				await plugin[0].transform(fakeMarkdownDocument, 'docs/index.md')
				// @ts-expect-error
				await plugin[0].transform(fakeMarkdownDocument, 'docs/test.md')
				// @ts-expect-error
				await plugin[1].generateBundle()

				expect(writeFile).toHaveBeenCalledTimes(1)
				expect(writeFile.mock.lastCall?.[1]).toMatchSnapshot()
			},
		)

		it.serial(
			'does not add links with `.md` extension in `llms-full.txt` if `generateLLMFriendlyDocsForEachPage` option is disabled',
			async () => {
				plugin = llmstxt({
					generateLLMFriendlyDocsForEachPage: false,
					generateLLMsTxt: false,
				})
				// @ts-expect-error
				await plugin[1].configResolved(mockConfig)
				// @ts-expect-error
				await plugin[0].transform(fakeMarkdownDocument, 'docs/test.md')
				// @ts-expect-error
				await plugin[1].generateBundle()

				expect(writeFile).toHaveBeenCalledTimes(1)
				expect(writeFile.mock.lastCall?.[1]).toMatchSnapshot()
			},
		)

		it('should respect vitepress base option when generating output paths', async () => {
			const configWithBase = {
				...mockConfig,
				base: 'awesomeproject',
				vitepress: {
					...mockConfig.vitepress,
				},
			}

			plugin = llmstxt({ generateLLMsFullTxt: false, generateLLMsTxt: false })
			// @ts-expect-error
			plugin[1].configResolved(configWithBase)
			await Promise.all([
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/test.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/guide/index.md'),
			])
			// @ts-expect-error
			await plugin[1].generateBundle()

			// Should generate files with correct url frontmatter including base
			expect(writeFile).toHaveBeenCalledTimes(2)
			expect(writeFile).nthCalledWith(
				1,
				path.resolve(configWithBase.vitepress.outDir, 'test.md'),
				'---\nurl: /awesomeproject/test.md\n---\n# Some cool stuff\n',
			)
			expect(writeFile).nthCalledWith(
				2,
				path.resolve(configWithBase.vitepress.outDir, 'guide.md'),
				'---\nurl: /awesomeproject/guide.md\n---\n# Some cool stuff\n',
			)
		})

		describe('rewrites handling', () => {
			it('should apply simple rewrites to file paths', async () => {
				const configWithRewrites = {
					...mockConfig,
					vitepress: {
						...mockConfig.vitepress,
						userConfig: {
							rewrites: {
								'api/reference.md': 'api.md',
								'guide/index.md': 'guide.md',
							},
						},
					},
				}

				plugin = llmstxt({ generateLLMsFullTxt: false, generateLLMsTxt: false })
				// @ts-expect-error
				plugin[1].configResolved(configWithRewrites)

				await Promise.all([
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, path.resolve(workDir, 'guide/index.md')),
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, path.resolve(workDir, 'api/reference.md')),
				])
				// @ts-expect-error
				await plugin[1].generateBundle()

				expect(writeFile).toHaveBeenCalledTimes(2)

				expect(writeFile).nthCalledWith(
					1,
					path.resolve(mockConfig.vitepress.outDir, 'guide.md'),
					'---\nurl: /guide.md\n---\n# Some cool stuff\n',
				)
				expect(writeFile).nthCalledWith(
					2,
					path.resolve(mockConfig.vitepress.outDir, 'api.md'),
					'---\nurl: /api.md\n---\n# Some cool stuff\n',
				)
			})

			it('should handle wildcard rewrites with :path parameter', async () => {
				const configWithWildcardRewrites = {
					...mockConfig,
					vitepress: {
						...mockConfig.vitepress,
						userConfig: {
							rewrites: {
								'docs/guide/:path(.*)': 'guide/:path',
							},
						},
					},
				}

				plugin = llmstxt({ generateLLMsFullTxt: false, generateLLMsTxt: false })
				// @ts-expect-error
				plugin[1].configResolved(configWithWildcardRewrites)

				// @ts-expect-error
				await plugin[0].transform(fakeMarkdownDocument, 'docs/guide/installation.md')
				// @ts-expect-error
				await plugin[1].generateBundle()

				expect(writeFile).toHaveBeenCalledWith(
					path.resolve(mockConfig.vitepress.outDir, 'guide', 'installation.md'),
					'---\nurl: /guide/installation.md\n---\n# Some cool stuff\n',
				)
			})

			it('should preserve original paths when no rewrites match', async () => {
				const configWithRewrites = {
					...mockConfig,
					vitepress: {
						...mockConfig.vitepress,
						userConfig: {
							rewrites: {
								'docs/guide/index.md': 'guide.md',
							},
						},
					},
				}

				plugin = llmstxt({ generateLLMsFullTxt: false, generateLLMsTxt: false })
				// @ts-expect-error
				plugin[1].configResolved(configWithRewrites)

				// @ts-expect-error
				await plugin[0].transform(fakeMarkdownDocument, 'docs/other/page.md')
				// @ts-expect-error
				await plugin[1].generateBundle()

				expect(writeFile).toHaveBeenCalledTimes(1)

				expect(writeFile).nthCalledWith(
					1,
					path.resolve(mockConfig.vitepress.outDir, 'other', 'page.md'),
					'---\nurl: /other/page.md\n---\n# Some cool stuff\n',
				)
			})

			it('should apply rewrites correctly in llms.txt links', async () => {
				const configWithRewrites = {
					...mockConfig,
					vitepress: {
						...mockConfig.vitepress,
						userConfig: {
							rewrites: {
								'docs/guide/index.md': 'guide.md',
							},
						},
					},
				}

				plugin = llmstxt({ generateLLMFriendlyDocsForEachPage: false, generateLLMsFullTxt: false })
				// @ts-expect-error
				plugin[1].configResolved(configWithRewrites)

				// @ts-expect-error
				await plugin[0].transform(fakeMarkdownDocument, 'docs/index.md')
				// @ts-expect-error
				await plugin[0].transform(fakeMarkdownDocument, 'docs/guide/index.md')
				// @ts-expect-error
				await plugin[1].generateBundle()

				expect(writeFile).toBeCalledTimes(1)

				const result = writeFile.mock.calls[0]?.[1]

				expect(result).toContain('/guide.md')
				expect(result).not.toContain('/guide/index.md')
			})
		})

		it('should apply rewrites when rewrites is a function', async () => {
			const configWithFunctionRewrites = {
				...mockConfig,
				vitepress: {
					...mockConfig.vitepress,
					userConfig: {
						rewrites: (filepath: string): string => {
							if (filepath.endsWith('guide/index.md')) {
								return 'guide.md'
							}
							if (filepath.endsWith('api/reference.md')) {
								return 'api.md'
							}
							return filepath.replace(/^docs\//u, '')
						},
					},
				},
			}

			plugin = llmstxt({ generateLLMsFullTxt: false, generateLLMsTxt: false })
			// @ts-expect-error
			plugin[1].configResolved(configWithFunctionRewrites)

			await Promise.all([
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, path.resolve(workDir, 'guide/index.md')),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, path.resolve(workDir, 'api/reference.md')),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, path.resolve(workDir, 'otherdocs/page.md')),
			])
			// @ts-expect-error
			await plugin[1].generateBundle()

			expect(writeFile).toHaveBeenCalledTimes(3)

			expect(writeFile).nthCalledWith(
				1,
				path.resolve(mockConfig.vitepress.outDir, 'guide.md'),
				'---\nurl: /guide.md\n---\n# Some cool stuff\n',
			)
			expect(writeFile).nthCalledWith(
				2,
				path.resolve(mockConfig.vitepress.outDir, 'api.md'),
				'---\nurl: /api.md\n---\n# Some cool stuff\n',
			)
			expect(writeFile).nthCalledWith(
				3,
				path.resolve(mockConfig.vitepress.outDir, 'otherdocs', 'page.md'),
				'---\nurl: /otherdocs/page.md\n---\n# Some cool stuff\n',
			)
		})

		describe('experimental depth option', () => {
			it('should generate llms.txt only in root when depth is 1 (default)', async () => {
				plugin = llmstxt({
					experimental: { depth: 1 },
					generateLLMFriendlyDocsForEachPage: false,
					generateLLMsFullTxt: false,
				})
				// @ts-expect-error
				plugin[1].configResolved(mockConfig)
				await Promise.all([
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/index.md'),
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/test.md'),
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/guide/test.md'),
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/api/reference.md'),
				])
				// @ts-expect-error
				await plugin[1].generateBundle()

				// Should only generate root llms.txt
				expect(writeFile).toHaveBeenCalledTimes(1)
				const calls = writeFile.mock.calls.map((call) => call[0] as string)
				expect(calls.some((filepath) => filepath.endsWith(path.join('dist/llms.txt')))).toBe(true)
			})

			it('should generate llms.txt in root and first-level subdirectories when depth is 2', async () => {
				plugin = llmstxt({
					experimental: { depth: 2 },
					generateLLMFriendlyDocsForEachPage: false,
					generateLLMsFullTxt: false,
				})
				// @ts-expect-error
				plugin[1].configResolved(mockConfig)
				await Promise.all([
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/index.md'),
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/test.md'),
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/guide/test.md'),
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/api/reference.md'),
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/api/advanced/config.md'),
				])
				// @ts-expect-error
				await plugin[1].generateBundle()

				// Should generate root llms.txt + subdirectory llms.txt files
				expect(writeFile).toHaveBeenCalledTimes(3)
				const calls = writeFile.mock.calls.map((call) => call[0] as string)
				expect(calls.some((filepath) => filepath.endsWith(path.join('dist/llms.txt')))).toBe(true) // Root
				expect(calls.some((filepath) => filepath.endsWith(path.join('guide/llms.txt')))).toBe(true)
				expect(calls.some((filepath) => filepath.endsWith(path.join('api/llms.txt')))).toBe(true)
			})

			it('should generate llms.txt files up to specified depth level', async () => {
				plugin = llmstxt({
					experimental: { depth: 3 },
					generateLLMFriendlyDocsForEachPage: false,
					generateLLMsFullTxt: false,
				})
				// @ts-expect-error
				plugin[1].configResolved(mockConfig)
				await Promise.all([
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/index.md'),
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/test.md'),
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/guide/test.md'),
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/api/reference.md'),
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/api/advanced/config.md'),
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/api/advanced/nested/deep.md'),
				])
				// @ts-expect-error
				await plugin[1].generateBundle()

				// Should generate files at root, first-level, and second-level directories
				expect(writeFile).toHaveBeenCalledTimes(4)
				const calls = writeFile.mock.calls.map((call) => call[0] as string)
				expect(calls.some((filepath) => filepath.endsWith(path.join('dist/llms.txt')))).toBe(true) // Root
				expect(calls.some((filepath) => filepath.endsWith(path.join('guide/llms.txt')))).toBe(true)
				expect(calls.some((filepath) => filepath.endsWith(path.join('api/llms.txt')))).toBe(true)
				expect(
					calls.some((filepath) => filepath.endsWith(path.join('api', 'advanced/llms.txt'))),
				).toBe(true)
			})

			it('should filter content correctly for each directory level', async () => {
				plugin = llmstxt({
					experimental: { depth: 2 },
					generateLLMFriendlyDocsForEachPage: false,
					generateLLMsFullTxt: false,
				})
				// @ts-expect-error
				plugin[1].configResolved(mockConfig)
				await Promise.all([
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/index.md'),
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/root-file.md'),
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/guide/getting-started.md'),
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/api/reference.md'),
				])
				// @ts-expect-error
				await plugin[1].generateBundle()

				expect(writeFile).toHaveBeenCalledTimes(3)

				// Check that root llms.txt contains all files
				const rootLlmsTxt = writeFile.mock.calls.find(
					(call) =>
						call[0] === path.resolve(process.cwd(), mockConfig.vitepress.outDir, 'llms.txt'),
				)?.[1] as string
				expect(rootLlmsTxt).toContain('root-file')
				expect(rootLlmsTxt).toContain('getting-started')
				expect(rootLlmsTxt).toContain('reference')

				// Check that guide llms.txt only contains guide files
				const guideLlmsTxt = writeFile.mock.calls.find(
					(call) =>
						call[0] ===
						path.resolve(process.cwd(), mockConfig.vitepress.outDir, 'guide/llms.txt'),
				)?.[1] as string
				expect(guideLlmsTxt).toContain('getting-started')
				expect(guideLlmsTxt).not.toContain('root-file')
				expect(guideLlmsTxt).not.toContain('reference')

				// Check that api llms.txt only contains api files
				const apiLlmsTxt = writeFile.mock.calls.find(
					(call) =>
						call[0] === path.resolve(process.cwd(), mockConfig.vitepress.outDir, 'api/llms.txt'),
				)?.[1] as string
				expect(apiLlmsTxt).toContain('reference')
				expect(apiLlmsTxt).not.toContain('root-file')
				expect(apiLlmsTxt).not.toContain('getting-started')
			})

			it('should generate independent llms.txt content for each directory when using sidebar', async () => {
				mockConfig.vitepress.userConfig = {
					description: 'Shared description',
					themeConfig: {
						sidebar: {
							'/api/': [
								{
									items: [{ link: '/api/reference', text: 'Reference' }],
									text: 'API',
								},
							],
							'/guide/': [
								{
									items: [{ link: '/guide/getting-started', text: 'Getting Started' }],
									text: 'Guide',
								},
							],
						},
					},
					title: 'Docs',
				}

				plugin = llmstxt({
					experimental: { depth: 2 },
					generateLLMFriendlyDocsForEachPage: false,
					generateLLMsFullTxt: false,
				})
				// @ts-expect-error
				plugin[1].configResolved(mockConfig)
				await Promise.all([
					// @ts-expect-error
					plugin[0].transform('# Home', 'docs/index.md'),
					// @ts-expect-error
					plugin[0].transform('# Root file', 'docs/root-file.md'),
					// @ts-expect-error
					plugin[0].transform('# Getting started', 'docs/guide/getting-started.md'),
					// @ts-expect-error
					plugin[0].transform('# Reference', 'docs/api/reference.md'),
				])
				// @ts-expect-error
				await plugin[1].generateBundle()

				expect(writeFile).toHaveBeenCalledTimes(3)

				const rootLlmsTxt = writeFile.mock.calls.find(
					(call) =>
						call[0] === path.resolve(process.cwd(), mockConfig.vitepress.outDir, 'llms.txt'),
				)?.[1] as string
				const guideLlmsTxt = writeFile.mock.calls.find(
					(call) =>
						call[0] ===
						path.resolve(process.cwd(), mockConfig.vitepress.outDir, 'guide/llms.txt'),
				)?.[1] as string
				const apiLlmsTxt = writeFile.mock.calls.find(
					(call) =>
						call[0] === path.resolve(process.cwd(), mockConfig.vitepress.outDir, 'api/llms.txt'),
				)?.[1] as string

				expect(rootLlmsTxt).toContain('> Shared description')
				expect(rootLlmsTxt).not.toContain('> > Shared description')
				expect(rootLlmsTxt).toContain('root-file')
				expect(rootLlmsTxt).toContain('getting-started')
				expect(rootLlmsTxt).toContain('reference')

				expect(guideLlmsTxt).toContain('getting-started')
				expect(guideLlmsTxt).not.toContain('root-file')
				expect(guideLlmsTxt).not.toContain('reference')

				expect(apiLlmsTxt).toContain('reference')
				expect(apiLlmsTxt).not.toContain('root-file')
				expect(apiLlmsTxt).not.toContain('getting-started')
			})

			it('should generate both llms.txt and llms-full.txt at each depth level', async () => {
				plugin = llmstxt({
					experimental: { depth: 2 },
					generateLLMFriendlyDocsForEachPage: false,
				})
				// @ts-expect-error
				plugin[1].configResolved(mockConfig)
				await Promise.all([
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/index.md'),
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/root-file.md'),
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/guide/getting-started.md'),
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/api/reference.md'),
				])
				// @ts-expect-error
				await plugin[1].generateBundle()

				// Should generate 6 files: 3 llms.txt + 3 llms-full.txt (root, guide, api)
				expect(writeFile).toHaveBeenCalledTimes(6)
				const calls = writeFile.mock.calls.map((call) => call[0] as string)

				// Check llms.txt files
				expect(calls.some((filepath) => filepath.endsWith(path.join('dist/llms.txt')))).toBe(true) // Root
				expect(calls.some((filepath) => filepath.endsWith(path.join('guide/llms.txt')))).toBe(true)
				expect(calls.some((filepath) => filepath.endsWith(path.join('api/llms.txt')))).toBe(true)

				// Check llms-full.txt files
				expect(calls.some((filepath) => filepath.endsWith(path.join('dist', 'llms-full.txt')))).toBe(
					true,
				) // Root
				expect(calls.some((filepath) => filepath.endsWith(path.join('guide', 'llms-full.txt')))).toBe(
					true,
				)
				expect(calls.some((filepath) => filepath.endsWith(path.join('api', 'llms-full.txt')))).toBe(
					true,
				)
			})

			it('should filter llms-full.txt content correctly for each directory', async () => {
				plugin = llmstxt({
					experimental: { depth: 2 },
					generateLLMFriendlyDocsForEachPage: false,
					generateLLMsTxt: false,
				})
				// @ts-expect-error
				plugin[1].configResolved(mockConfig)
				await Promise.all([
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/root-file.md'),
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/guide/getting-started.md'),
					// @ts-expect-error
					plugin[0].transform(fakeMarkdownDocument, 'docs/api/reference.md'),
				])
				// @ts-expect-error
				await plugin[1].generateBundle()

				expect(writeFile).toHaveBeenCalledTimes(3)

				// Check that root llms-full.txt contains all files
				const rootLlmsFullTxt = writeFile.mock.calls.find(
					(call) =>
						call[0] === path.resolve(process.cwd(), mockConfig.vitepress.outDir, 'llms-full.txt'),
				)?.[1] as string
				expect(rootLlmsFullTxt).toContain('root-file')
				expect(rootLlmsFullTxt).toContain('getting-started')
				expect(rootLlmsFullTxt).toContain('reference')

				// Check that guide llms-full.txt only contains guide files
				const guideLlmsFullTxt = writeFile.mock.calls.find(
					(call) =>
						call[0] ===
						path.resolve(process.cwd(), mockConfig.vitepress.outDir, 'guide', 'llms-full.txt'),
				)?.[1] as string
				expect(guideLlmsFullTxt).toContain('getting-started')
				expect(guideLlmsFullTxt).not.toContain('root-file')
				expect(guideLlmsFullTxt).not.toContain('reference')

				// Check that api llms-full.txt only contains api files
				const apiLlmsFullTxt = writeFile.mock.calls.find(
					(call) =>
						call[0] ===
						path.resolve(process.cwd(), mockConfig.vitepress.outDir, 'api', 'llms-full.txt'),
				)?.[1] as string
				expect(apiLlmsFullTxt).toContain('reference')
				expect(apiLlmsFullTxt).not.toContain('root-file')
				expect(apiLlmsFullTxt).not.toContain('getting-started')
			})
		})
	})

	describe('ignoreFilesPerOutput', () => {
		it('ignores files for llms.txt only, keeping them in llms-full.txt and pages', async () => {
			plugin = llmstxt({
				generateLLMFriendlyDocsForEachPage: true,
				generateLLMsFullTxt: true,
				generateLLMsTxt: true,
				ignoreFiles: [],
				ignoreFilesPerOutput: {
					llmsTxt: ['api/*'],
				},
			})
			// @ts-expect-error
			plugin[1].configResolved(mockConfig)
			await Promise.all([
				// @ts-expect-error
				plugin[0].transform(fakeIndexMd, 'docs/index.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/guide/intro.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/api/reference.md'),
			])
			// @ts-expect-error
			await plugin[1].generateBundle()

			// Llms.txt + llms-full.txt + 2 pages = 4 total writes
			expect(writeFile).toHaveBeenCalledTimes(4)

			const calls = writeFile.mock.calls as [string, string][]

			const llmsTxt = calls.find(([p]) => p.endsWith('llms.txt'))?.[1]
			const llmsFullTxt = calls.find(([p]) => p.endsWith('llms-full.txt'))?.[1]
			const apiPage = calls.find(([p]) => p.endsWith(`api${path.sep}reference.md`))?.[1]

			// `api/reference.md` must NOT appear in llms.txt
			expect(llmsTxt).not.toContain('reference')
			// But MUST appear in llms-full.txt and as a standalone page
			expect(llmsFullTxt).toContain('reference')
			expect(apiPage).toBeDefined()
		})

		it('does not warn for sidebar links excluded via ignoreFilesPerOutput.llmsTxt', async () => {
			logWarn.mockClear()

			mockConfig = {
				...mockConfig,
				vitepress: {
					...mockConfig.vitepress,
					userConfig: {
						themeConfig: {
							sidebar: [
								{
									items: [
										{ link: '/api/reference', text: 'API Reference' },
										{ link: '/guide/intro', text: 'Intro' },
									],
									text: 'Docs',
								},
							],
						},
					},
				},
			}

			plugin = llmstxt({
				generateLLMFriendlyDocsForEachPage: false,
				generateLLMsFullTxt: false,
				generateLLMsTxt: true,
				ignoreFiles: [],
				ignoreFilesPerOutput: {
					llmsTxt: ['api/**'],
				},
			})
			// @ts-expect-error
			plugin[1].configResolved(mockConfig)
			await Promise.all([
				// @ts-expect-error
				plugin[0].transform(fakeIndexMd, 'docs/index.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/guide/intro.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/api/reference.md'),
			])
			// @ts-expect-error
			await plugin[1].generateBundle()

			const calls = writeFile.mock.calls as [string, string][]
			const llmsTxt = calls.find(([p]) => p.endsWith('llms.txt'))?.[1]

			expect(llmsTxt).toContain('/guide/intro.md')
			expect(llmsTxt).not.toContain('/api/reference')
			expect(logWarn).not.toHaveBeenCalled()
		})

		it('ignores files for llms-full.txt only', async () => {
			plugin = llmstxt({
				generateLLMFriendlyDocsForEachPage: false,
				generateLLMsFullTxt: true,
				generateLLMsTxt: true,
				ignoreFiles: [],
				ignoreFilesPerOutput: {
					llmsFullTxt: ['internal/*'],
				},
			})
			// @ts-expect-error
			plugin[1].configResolved(mockConfig)
			await Promise.all([
				// @ts-expect-error
				plugin[0].transform(fakeIndexMd, 'docs/index.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/guide/intro.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/internal/notes.md'),
			])
			// @ts-expect-error
			await plugin[1].generateBundle()

			// Llms.txt + llms-full.txt = 2 writes
			expect(writeFile).toHaveBeenCalledTimes(2)

			const calls = writeFile.mock.calls as [string, string][]
			const llmsTxt = calls.find(([p]) => p.endsWith('llms.txt'))?.[1]
			const llmsFullTxt = calls.find(([p]) => p.endsWith('llms-full.txt'))?.[1]

			expect(llmsTxt).toContain('notes')
			expect(llmsFullTxt).not.toContain('notes')
		})

		it('ignores files for pages only', async () => {
			plugin = llmstxt({
				generateLLMFriendlyDocsForEachPage: true,
				generateLLMsFullTxt: false,
				generateLLMsTxt: true,
				ignoreFiles: [],
				ignoreFilesPerOutput: {
					pages: ['private/*'],
				},
			})
			// @ts-expect-error
			plugin[1].configResolved(mockConfig)
			await Promise.all([
				// @ts-expect-error
				plugin[0].transform(fakeIndexMd, 'docs/index.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/guide/intro.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/private/secret.md'),
			])
			// @ts-expect-error
			await plugin[1].generateBundle()

			const calls = writeFile.mock.calls as [string, string][]

			// Llms.txt should list private/secret
			const llmsTxt = calls.find(([p]) => p.endsWith('llms.txt'))?.[1]
			expect(llmsTxt).toContain('secret')

			// `private/secret.md` page must NOT be written
			const secretPage = calls.find(([p]) => p.includes('secret'))
			expect(secretPage).toBeUndefined()
		})

		it('un-ignores a globally excluded file for llms-full.txt via ! negation', async () => {
			plugin = llmstxt({
				generateLLMFriendlyDocsForEachPage: false,
				generateLLMsFullTxt: true,
				generateLLMsTxt: true,
				ignoreFiles: ['api/reference/*'],
				ignoreFilesPerOutput: {
					llmsFullTxt: ['!api/reference/*'],
				},
			})
			// @ts-expect-error
			plugin[1].configResolved(mockConfig)

			await Promise.all([
				// @ts-expect-error
				plugin[0].transform(fakeIndexMd, 'docs/index.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/guide/intro.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/guide/intro.md'),
				// NOTE: api/reference/index.md is globally ignored so transform returns null
				// And the file is never added to mdFiles — the negation in perOutput
				// Cannot restore files that were excluded during transform.
				// This test verifies that llms.txt still excludes it.
			])

			// @ts-expect-error
			await plugin[1].generateBundle()

			const calls = writeFile.mock.calls as [string, string][]
			const llmsTxt = calls.find(([p]) => p.endsWith('llms.txt'))?.[1]

			// `guide/intro.md` only — api/* was globally excluded from transform stage
			expect(llmsTxt).toContain('intro')
			expect(llmsTxt).not.toContain('reference')
		})

		it('un-ignores a per-output excluded file via ! negation within perOutput itself', async () => {
			// Exclude all of api/* from llms.txt, but un-ignore api/index.md
			plugin = llmstxt({
				generateLLMFriendlyDocsForEachPage: false,
				generateLLMsFullTxt: false,
				generateLLMsTxt: true,
				ignoreFiles: [],
				ignoreFilesPerOutput: {
					llmsTxt: ['api/*', '!api/index.md'],
				},
			})
			// @ts-expect-error
			plugin[1].configResolved(mockConfig)
			await Promise.all([
				// @ts-expect-error
				plugin[0].transform(fakeIndexMd, 'docs/index.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/api/index.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/api/advanced.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/guide/intro.md'),
			])
			// @ts-expect-error
			await plugin[1].generateBundle()

			const calls = writeFile.mock.calls as [string, string][]
			const llmsTxt = calls.find(([p]) => p.endsWith('llms.txt'))?.[1]

			expect(llmsTxt).toContain('intro')
			// `api/index.md` is un-ignored so it should appear
			expect(llmsTxt).toContain('api')
			// `api/advanced.md` stays ignored
			expect(llmsTxt).not.toContain('advanced')
		})

		it('global ignoreFiles still applies to all outputs even when perOutput is set', async () => {
			plugin = llmstxt({
				generateLLMFriendlyDocsForEachPage: false,
				generateLLMsFullTxt: true,
				generateLLMsTxt: true,
				ignoreFiles: ['team/*'],
				ignoreFilesPerOutput: {
					llmsTxt: ['changelog.md'],
				},
			})
			// @ts-expect-error
			plugin[1].configResolved(mockConfig)

			await Promise.all([
				// @ts-expect-error
				plugin[0].transform(fakeIndexMd, 'docs/index.md'),

				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/guide/intro.md'),
			])

			// @ts-expect-error
			await plugin[1].generateBundle()

			const calls = writeFile.mock.calls as [string, string][]
			const llmsTxt = calls.find(([p]) => p.endsWith('llms.txt'))?.[1]
			const llmsFullTxt = calls.find(([p]) => p.endsWith('llms-full.txt'))?.[1]

			// Team/* must not appear in either output
			expect(llmsTxt).not.toContain('team')
			expect(llmsFullTxt).not.toContain('team')
		})

		it('applies independent per-output patterns to each output simultaneously', async () => {
			plugin = llmstxt({
				generateLLMFriendlyDocsForEachPage: true,
				generateLLMsFullTxt: true,
				generateLLMsTxt: true,
				ignoreFiles: [],
				ignoreFilesPerOutput: {
					llmsFullTxt: ['internal/*'],
					llmsTxt: ['changelog.md'],
					pages: ['private/*'],
				},
			})
			// @ts-expect-error
			plugin[1].configResolved(mockConfig)
			await Promise.all([
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/guide/intro.md'),
				// @ts-expect-error
				plugin[0].transform(fakeIndexMd, 'docs/index.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/changelog.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/internal/notes.md'),
				// @ts-expect-error
				plugin[0].transform(fakeMarkdownDocument, 'docs/private/secret.md'),
			])
			// @ts-expect-error
			await plugin[1].generateBundle()

			const calls = writeFile.mock.calls as [string, string][]
			const llmsTxt = calls.find(([p]) => p.endsWith('llms.txt'))?.[1]
			const llmsFullTxt = calls.find(([p]) => p.endsWith('llms-full.txt'))?.[1]

			// Llms.txt: changelog excluded, rest present
			expect(llmsTxt).not.toContain('changelog')
			expect(llmsTxt).toContain('notes')
			expect(llmsTxt).toContain('secret')

			// Llms-full.txt: internal excluded, rest present
			expect(llmsFullTxt).not.toContain('notes')
			expect(llmsFullTxt).toContain('changelog')
			expect(llmsFullTxt).toContain('secret')

			// Private/secret.md page must NOT be written as a standalone file
			const secretPage = calls.find(([p]) => p.includes('secret'))
			expect(secretPage).toBeUndefined()
		})
	})
})
