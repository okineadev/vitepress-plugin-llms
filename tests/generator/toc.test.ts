import type { DefaultTheme } from 'vitepress'

import { beforeEach, describe, expect, it } from 'bun:test'

import {
	createSidebarFileLookup,
	generateTOC,
	generateTOCLink,
	isPathMatch,
	normalizeLinkPath,
} from '@/generator/toc'

import mockedLogger from '../mocks/utils/logger'
import {
	fooMdSample,
	outDir,
	preparedFilesSample,
	preparedFilesWithCommonPrefixSample,
	sampleDomain,
	sampleObjectVitePressSidebar,
	sampleObjectVitePressSidebarWithBase,
	sampleObjectVitePressSidebarWithCommonPrefix,
	sampleObjectVitePressSidebarWithoutSections,
	sampleVitePressSidebar,
} from '../resources'

const logWarn = mockedLogger.default.warn

describe('generateTOC', () => {
	it('generates a table of contents', async () => {
		expect(await generateTOC([fooMdSample], {})).toBe('## Table of Contents\n\n- [Title](/foo.md)\n')
	})

	it('correctly attaches the domain', async () => {
		expect(
			await generateTOC([fooMdSample], {
				domain: sampleDomain,
			}),
		).toBe(`## Table of Contents\n\n- [Title](${sampleDomain}/foo.md)\n`)
	})

	it('correctly generates TOC with link descriptions', async () => {
		expect(await generateTOC(preparedFilesSample.slice(1), {})).toBe(
			'## Table of Contents\n\n- [Getting started](/test/getting-started.md): Instructions on how to get started with the tool\n- [Quickstart](/test/quickstart.md): Instructions for quick project initialization\n- [Some other section](/test/other.md)\n',
		)
	})

	it('uses the first matching page for repeated links and treats all its aliases as listed', async () => {
		const files = [
			{ ...fooMdSample, path: 'guide/index.md', title: 'First' },
			{ ...fooMdSample, path: 'guide.md', title: 'Second' },
			fooMdSample,
		]
		const toc = await generateTOC(files, {
			sidebarConfig: [{ items: [{ link: '/guide' }, { link: '/guide/index.html' }], text: 'Guide' }],
		})

		expect(toc).toMatchInlineSnapshot(`
		  "## Guide

		  - [First](/guide/index.md)
		  - [First](/guide/index.md)

		  ## Other

		  - [Title](/foo.md)
		  "
		`)
	})

	it('resolves nested sections using their own base', async () => {
		const files = [fooMdSample, { ...fooMdSample, path: 'guide/foo.md', title: 'Guide page' }]
		const toc = await generateTOC(files, {
			base: '/docs/',
			includeUnlistedPages: false,
			sidebarConfig: [
				{
					base: '/guide/',
					items: [{ link: 'foo' }, { items: [{ link: 'foo' }], text: 'Nested' }],
					text: 'Guide',
				},
			],
		})

		expect(toc).toMatchInlineSnapshot(`
		  "## Guide

		  - [Guide page](/docs/guide/foo.md)

		  ### Nested

		  - [Title](/guide/foo.md)

		  "
		`)
	})

	it.serial('organizes TOC based on sidebar configuration', async () => {
		const files = preparedFilesSample.slice(1)
		const toc = await generateTOC(files, {
			sidebarConfig: sampleVitePressSidebar,
		})

		expect(toc).toMatchSnapshot()
	})

	it.serial('handles object-based sidebar configuration correctly', async () => {
		const files = preparedFilesSample.slice(1)
		const toc = await generateTOC(files, {
			sidebarConfig: sampleObjectVitePressSidebar,
		})

		expect(toc).toMatchSnapshot()
	})

	it.serial('handles object-based sidebar with base options configuration correctly', async () => {
		const files = preparedFilesSample
		const toc = await generateTOC(files, {
			sidebarConfig: sampleObjectVitePressSidebarWithBase,
		})

		expect(toc).toMatchSnapshot()
	})

	it.serial('appends the specified `linksExtension` to the generated links', async () => {
		const toc = await generateTOC(preparedFilesSample.slice(1), {
			linksExtension: '.html',
		})

		expect(toc).toMatchSnapshot()
	})

	it.serial('correctly generates TOC with links that are not in any section', async () => {
		expect(
			await generateTOC(preparedFilesSample.slice(1), {
				sidebarConfig: sampleObjectVitePressSidebarWithoutSections,
			}),
		).toMatchSnapshot()
	})

	it('does not generate empty sections', async () => {
		// Create a sidebar with an empty section
		const sidebarWithEmptySection: DefaultTheme.Sidebar = [
			{
				items: [],
				text: 'Empty Section', // No items in this section
			},
			{
				items: [{ link: '/test/getting-started', text: 'Getting Started' }],
				text: 'Test Section',
			},
		]

		const toc = await generateTOC(preparedFilesSample.slice(1), {
			sidebarConfig: sidebarWithEmptySection,
		})

		// The empty section should not appear in the TOC
		expect(toc).not.toContain('## Empty Section')
		// But the non-empty section should still be there
		expect(toc).toContain('## Test Section')
	})

	it('does not generate nested empty sections', async () => {
		// Create a sidebar with nested empty sections
		const sidebarWithNestedEmptySections: DefaultTheme.Sidebar = [
			{
				items: [
					{
						items: [],
						text: 'Components', // Empty nested section
					},
					{
						items: [],
						text: 'Interfaces', // Another empty nested section
					},
				],
				text: 'API',
			},
			{
				items: [{ link: '/test/getting-started', text: 'Getting Started' }],
				text: 'Test Section',
			},
		]

		const toc = await generateTOC(preparedFilesSample.slice(1), {
			sidebarConfig: sidebarWithNestedEmptySections,
		})

		// The empty parent section should not appear
		expect(toc).not.toContain('## API')
		// Nested empty sections should not appear
		expect(toc).not.toContain('## Components')
		expect(toc).not.toContain('## Interfaces')
		// But the non-empty section should still be there
		expect(toc).toContain('## Test Section')
	})

	it('combines a parent and its only nested sidebar group into one H2 section', async () => {
		const nestedSidebar: DefaultTheme.Sidebar = [
			{
				items: [
					{
						items: [{ link: '/test/getting-started', text: 'Getting Started' }],
						text: 'Guides',
					},
				],
				text: 'Documentation',
			},
		]

		const toc = await generateTOC(preparedFilesSample.slice(1), {
			includeUnlistedPages: false,
			sidebarConfig: nestedSidebar,
		})

		expect(toc).toContain('## Documentation / Guides')
		expect(toc).toContain('- [Getting started](/test/getting-started.md)')
		expect(toc).not.toMatch(/^#{3,} /mu)
		expect(toc).not.toMatch(/^## Documentation\n/mu)
	})

	it('increments heading depth for multiple nested sidebar groups', async () => {
		const nestedSidebar: DefaultTheme.Sidebar = [
			{
				items: [
					{
						items: [
							{
								items: [{ link: '/test/getting-started', text: 'Basic setup' }],
								text: 'Installation',
							},
							{
								items: [{ link: '/test/quickstart', text: 'Advanced setup' }],
								text: 'Running',
							},
						],
						text: 'Getting Started',
					},
					{
						items: [
							{
								items: [{ link: '/test/other', text: 'Setup issue' }],
								text: 'Troubleshooting',
							},
						],
						text: 'FAQ',
					},
				],
			},
		]

		const toc = await generateTOC(preparedFilesSample.slice(1), {
			includeUnlistedPages: false,
			sidebarConfig: nestedSidebar,
		})

		expect(toc).toContain('## Getting Started\n\n### Installation')
		expect(toc).toContain('### Running')
		expect(toc).toContain('## FAQ / Troubleshooting')
		expect(toc).not.toMatch(/^#{4,} /mu)
	})

	it('does not generate sections with non-matching files', async () => {
		// Create a sidebar with links to files that don't exist in preparedFiles
		const sidebarWithNonMatchingFiles: DefaultTheme.Sidebar = [
			{
				items: [
					{ link: '/test/non-existent', text: 'Non-existent' },
					{ link: '/test/missing', text: 'Another Missing' },
				],
				text: 'Non-matching Section',
			},
			{
				items: [{ link: '/test/getting-started', text: 'Getting Started' }],
				text: 'Test Section',
			},
		]

		const toc = await generateTOC(preparedFilesSample.slice(1), {
			sidebarConfig: sidebarWithNonMatchingFiles,
		})

		// The section with non-matching files should not appear
		expect(toc).not.toContain('## Non-matching Section')
		// But the section with matching files should still be there
		expect(toc).toContain('## Test Section')
	})

	describe('ignorePatterns', () => {
		beforeEach(() => {
			logWarn.mockClear()
		})

		it('does not warn for unmatched sidebar links that match ignorePatterns', async () => {
			const sidebarWithIgnoredLinks: DefaultTheme.Sidebar = [
				{
					items: [
						{ link: '/api/reference/addAlias', text: 'addAlias' },
						{ link: '/api/reference/Wxt', text: 'Wxt' },
					],
					text: 'API Reference',
				},
				{
					items: [{ link: '/test/getting-started', text: 'Getting Started' }],
					text: 'Guide',
				},
			]

			const toc = await generateTOC(preparedFilesSample.slice(1), {
				ignorePatterns: { negative: [], positive: ['api/reference/**'] },
				sidebarConfig: sidebarWithIgnoredLinks,
			})

			expect(toc).not.toContain('## API Reference')
			expect(toc).toContain('## Guide')
			expect(logWarn).not.toHaveBeenCalled()
		})

		it('still warns for unmatched sidebar links that are not ignored', async () => {
			const sidebarWithMissingLink: DefaultTheme.Sidebar = [
				{
					items: [{ link: '/test/missing-page', text: 'Missing' }],
					text: 'Broken',
				},
			]

			await generateTOC(preparedFilesSample.slice(1), {
				ignorePatterns: { negative: [], positive: ['api/reference/**'] },
				sidebarConfig: sidebarWithMissingLink,
			})

			expect(logWarn).toHaveBeenCalled()
			expect(String(logWarn.mock.calls[0]?.[0])).toContain('No matching file found for sidebar link')
		})
	})

	describe('includeUnlistedPages', () => {
		it('includes unlisted pages by default', async () => {
			const toc = await generateTOC(preparedFilesSample.slice(1), {
				sidebarConfig: sampleObjectVitePressSidebar,
			})

			expect(toc).toContain('## Other')
			expect(toc).toContain('- [Some other section](/test/other.md)')
		})

		it('does not include unlisted pages when disabled', async () => {
			const toc = await generateTOC(preparedFilesSample.slice(1), {
				includeUnlistedPages: false,
				sidebarConfig: sampleObjectVitePressSidebar,
			})

			expect(toc).not.toContain('## Other')
			expect(toc).toContain('## Getting Started')
			expect(toc).toContain('## API Reference')
		})

		it('does not include unlisted pages when all files are already covered by the sidebar', async () => {
			const sidebarWithAllFiles: DefaultTheme.Sidebar = [
				{
					items: [
						{ link: '/test/getting-started', text: 'Getting Started' },
						{ link: '/test/quickstart', text: 'Quickstart' },
						{ link: '/test/other', text: 'Some other section' },
					],
					text: 'All files',
				},
			]

			const toc = await generateTOC(preparedFilesSample.slice(1), {
				includeUnlistedPages: true,
				sidebarConfig: sidebarWithAllFiles,
			})

			expect(toc).not.toContain('## Other')
			expect(toc).toContain('## All files')
		})
	})

	it.serial('resolves paths with common prefixes correctly', async () => {
		const toc = await generateTOC(preparedFilesWithCommonPrefixSample, {
			sidebarConfig: sampleObjectVitePressSidebarWithCommonPrefix,
		})

		expect(toc).toMatchSnapshot()
	})

	it.serial('resolves paths with base options', async () => {
		const toc = await generateTOC(preparedFilesWithCommonPrefixSample, {
			base: '/docs',
			sidebarConfig: sampleObjectVitePressSidebarWithCommonPrefix,
		})

		expect(toc).toMatchSnapshot()
	})

	it.serial('resolves paths with base options and base sections', async () => {
		const toc = await generateTOC(preparedFilesSample, {
			base: '/docs',
			sidebarConfig: sampleObjectVitePressSidebarWithBase,
		})

		expect(toc).toMatchSnapshot()
	})
})

describe('generateTOCLink', () => {
	it('generates a TOC link with description', () => {
		const result = generateTOCLink(fooMdSample, {
			domain: sampleDomain,
			extension: '.md',
			relativePath: `${outDir}/path`,
		})
		expect(result).toBe(`- [Title](${sampleDomain}/${outDir}/path.md)\n`)
	})

	it('generates a TOC link without description', () => {
		const result = generateTOCLink(fooMdSample, {
			domain: sampleDomain,
			extension: '.md',
			relativePath: `${outDir}/path`,
		})
		expect(result).toBe(`- [Title](${sampleDomain}/${outDir}/path.md)\n`)
	})
})

describe('createSidebarFileLookup', () => {
	it('matches a base index and respects path segment boundaries', () => {
		const index = { ...fooMdSample, path: 'index.md' }
		const findFile = createSidebarFileLookup([index, fooMdSample])
		expect(findFile('/docs', '/docs/')).toBe(index)
		expect(findFile('/docs/foo.md', '/docs')).toBe(fooMdSample)
		expect(findFile('/docs-extra/foo', '/docs')).toBeUndefined()
	})

	it('normalizes a parent segment after applying the base', () => {
		const parent = { ...fooMdSample, path: '../foo.md' }
		const findFile = createSidebarFileLookup([parent, fooMdSample])
		expect(findFile('/foo', '/docs/')).toBe(parent)
		expect(findFile('/docs/foo', '/docs/')).toBe(fooMdSample)
	})

	it('keeps the first match when a remaining .md suffix is omitted', () => {
		const first = { ...fooMdSample, path: 'foo.md/index.md' }
		const findFile = createSidebarFileLookup([first, fooMdSample])
		expect(findFile('/foo', '/docs/')).toBeUndefined()
		expect(findFile('/docs/foo', '/docs/')).toBe(first)
	})
})

describe('normalizeLinkPath', () => {
	it('normalizes a path with index.md', () => {
		const result = normalizeLinkPath('docs/index.md')
		expect(result).toBe('docs')
	})

	it('normalizes a regular path', () => {
		const result = normalizeLinkPath('docs/guide.md')
		expect(result).toBe('docs/guide')
	})
})

describe('isPathMatch', () => {
	it('matches identical paths', () => {
		const result = isPathMatch('docs/guide.md', 'docs/guide')
		expect(result).toBe(true)
	})

	it('matches paths with .md extension', () => {
		const result = isPathMatch('docs/guide.md', 'docs/guide')
		expect(result).toBe(true)
	})

	it('does not match different paths', () => {
		const result = isPathMatch('docs/guide.md', 'docs/tutorial')
		expect(result).toBe(false)
	})
})

describe('generateTOC with directoryFilter', () => {
	it.serial('should include all files when directoryFilter is "." (root)', async () => {
		const result = await generateTOC(preparedFilesSample, {
			directoryFilter: '.',
		})
		expect(result).toMatchSnapshot()
	})

	it.serial('should filter files by directory when directoryFilter is specified', async () => {
		const result = await generateTOC(preparedFilesSample, {
			directoryFilter: 'test',
		})

		expect(result).toMatchSnapshot()
	})

	it('should return empty TOC when no files match directoryFilter', async () => {
		const result = await generateTOC(preparedFilesSample, {
			directoryFilter: 'nonexistent',
		})

		expect(result).toBe('')
	})
})
