import { beforeEach, describe, expect, it, mock } from 'bun:test'
import { remark } from 'remark'

// Mock node:fs before importing the plugin
const mockExistsSync = mock(() => true)
const mockReadFileSync = mock(() => 'Included content from file')
const mockStatSync = mock(() => ({ isFile: (): true => true }))

await mock.module('node:fs', () => ({
	default: {
		existsSync: mockExistsSync,
		readFileSync: mockReadFileSync,
		statSync: mockStatSync,
	},
	existsSync: mockExistsSync,
	readFileSync: mockReadFileSync,
	statSync: mockStatSync,
}))

import dedent from 'dedent'
import path from 'node:path'

import type { PreparedFile } from '@/internal-types'
import type { MarkdownLinkContext, MarkdownLinkTransform } from '@/types'

// Import after mocking
// oxlint-disable-next-line typescript/prefer-ts-expect-error typescript/ban-ts-comment
// @ts-ignore
import remarkInclude from '@/markdown/remark-plugins/snippets'
import prepareMarkdownFiles from '@/plugin/hooks/prepare-markdown'

const workDir = path.resolve('docs')

describe('link sources in Markdown includes', () => {
	const hostPath = path.join(workDir, 'overview', 'white-paper.md')
	const config = {
		vitepress: {
			dynamicRoutes: { fileToModulesMap: {}, routes: [] },
			srcDir: workDir,
			userConfig: { rewrites: { 'overview/white-paper.md': 'guide/paper/index.md' } },
		},
	}
	const outputPath = 'guide/paper.md'
	const context = (sourcePath: string): MarkdownLinkContext => ({ outputPath, sourcePath })

	async function prepare(value: string, transformLink?: MarkdownLinkTransform): Promise<PreparedFile[]> {
		return prepareMarkdownFiles({
			bundle: {},
			config,
			mdFiles: new Map([[hostPath, value]]),
			settings: {
				generateLLMFriendlyDocsForEachPage: true,
				generateLLMsFullTxt: true,
				stripHTML: true,
				transformLink,
				workDir,
			},
		})
	}

	it.serial('uses the actual source of host, included, and nested links', async () => {
		mockExistsSync.mockReturnValue(true)
		mockReadFileSync.mockReset()
		mockReadFileSync
			.mockReturnValueOnce(dedent`
				[Comparison](./COMPARISON.md "Compare") and [the source][source].

				[source]: ./packages/compiler/src/ "Source"

				<!-- @include: @/nested.md{2,2} -->

				<!-- @include: @/regions.md#selected -->

				[<!-- @include: @/label.txt -->](./assembled.md)

				<llm-only>

				[Only](./only.md)

				</llm-only>

				<llm-exclude>

				[Exclude](./exclude.md)

				</llm-exclude>
			`)
			.mockReturnValueOnce(
				'Outside the line range\n[Nested](./nested-target.md)\nOutside the line range',
			)
			.mockReturnValueOnce(
				'<!-- #region selected -->\n[Region](./region-target.md)\n<!-- #endregion -->',
			)
			.mockReturnValueOnce('Assembled')
		const urls: Record<string, string> = {
			'./COMPARISON.md': '/overview/comparison',
			'./packages/compiler/src/': 'https://example.org/compiler/src/',
		}
		const transformLink = mock<MarkdownLinkTransform>((url) => urls[url])
		const [page] = await prepare(
			'# [Title](./title.md)\n\n<!-- @include: ../../WHITEPAPER.md -->',
			transformLink,
		)
		const externalPath = path.resolve('WHITEPAPER.md')
		expect(transformLink.mock.calls).toEqual([
			['./title.md', context(hostPath)],
			['./COMPARISON.md', context(externalPath)],
			['./packages/compiler/src/', context(externalPath)],
			['./nested-target.md', context(path.join(workDir, 'nested.md'))],
			['./region-target.md', context(path.join(workDir, 'regions.md'))],
			['./assembled.md', context(externalPath)],
			['./only.md', context(externalPath)],
		])
		expect(page?.file.content).toContain('[Comparison](/overview/comparison "Compare")')
		expect(page?.file.content).toContain('[source]: https://example.org/compiler/src/ "Source"')
		expect(page?.title).toBe('[Title](./title.md)')
	})

	it.serial('accounts for the BOM before a nested link', async () => {
		mockExistsSync.mockReturnValue(true)
		mockReadFileSync.mockReset()
		mockReadFileSync
			.mockReturnValueOnce('\uFEFF<!-- @include: @/nested.md -->')
			.mockReturnValueOnce('[Link](./to.md)')
		const transformLink = mock<MarkdownLinkTransform>((url) => url)
		await prepare('<!-- @include: ../../outer.txt -->', transformLink)
		expect(transformLink.mock.calls).toEqual([['./to.md', context(path.join(workDir, 'nested.md'))]])
	})

	for (const [container, first, continuation] of [
		['blockquote', '> ', '> '],
		['list item', '-\t', '\t'],
	] as const) {
		it.serial(`keeps source locations through a second include pass in a ${container}`, async () => {
			mockExistsSync.mockReturnValue(true)
			mockReadFileSync.mockReset()
			mockReadFileSync
				.mockReturnValueOnce(
					`# Outer\r\n\r\n${first}<div>\r\n${continuation}<!-- @<!-- @include: @/macro.txt --> @/empty.txt -->\r\n${continuation}<!-- @include: @/external.md -->`,
				)
				.mockReturnValueOnce('include:')
				.mockReturnValueOnce('[Link](./target.md)')
				.mockReturnValueOnce('')
			const transformLink = mock<MarkdownLinkTransform>((url) => url)
			await prepare('<!-- @include: ../../outer.md -->', transformLink)
			expect(transformLink.mock.calls).toEqual([
				['./target.md', context(path.join(workDir, 'external.md'))],
			])
		})
	}
})

describe('remark-include simple test', () => {
	beforeEach(() => {
		mockExistsSync.mockReset()
		mockReadFileSync.mockReset()
		mockStatSync.mockReset()

		mockExistsSync.mockReturnValue(true)
		mockStatSync.mockReturnValue({ isFile: () => true })
	})

	it('should process basic include', async () => {
		mockReadFileSync.mockReturnValueOnce('Hello from included file!')

		const processor = remark().use(
			remarkInclude({
				srcDir: workDir,
			}),
		)

		const markdown = '# Main\n<!--@include: ./test.md-->\n# End'
		const result = await processor.process({
			cwd: workDir,
			path: path.join(workDir, 'main.md'),
			value: markdown,
		})

		const output = String(result)
		expect(output).toMatchInlineSnapshot(`
		  "# Main

		  Hello from included file!

		  # End
		  "
		`)
	})

	it('should handle missing files', async () => {
		mockExistsSync.mockReturnValue(false)

		const processor = remark().use(
			remarkInclude({
				srcDir: '/test',
			}),
		)

		const markdown = '# Main\n<!--@include: ./missing.md-->\n# End'
		const result = await processor.process(markdown)

		const output = String(result)
		// Should keep the original include comment when file is missing
		expect(output).toContain('<!--@include: ./missing.md-->')
	})

	it('should handle line ranges', async () => {
		const fileContent = 'Line 1\nLine 2\nLine 3\nLine 4\nLine 5'
		mockReadFileSync.mockReturnValue(fileContent)

		const processor = remark().use(
			remarkInclude({
				srcDir: workDir,
			}),
		)

		const markdown = '<!--@include: ./test.md{2,4}-->'
		const result = await processor.process({
			cwd: workDir,
			path: path.join(workDir, 'main.md'),
			value: markdown,
		})

		const output = String(result)

		expect(output).toContain('Line 2')
		expect(output).toContain('Line 3')
		expect(output).toContain('Line 4')
		expect(output).not.toContain('Line 1')
		expect(output).not.toContain('Line 5')
	})

	it('should handle line ranges without ending', async () => {
		const fileContent = 'Line 1\nLine 2\nLine 3\nLine 4\nLine 5'
		mockReadFileSync.mockReturnValue(fileContent)

		const processor = remark().use(
			remarkInclude({
				srcDir: workDir,
			}),
		)

		const markdown = '<!--@include: ./test.md{2,}-->'
		const result = await processor.process({
			cwd: workDir,
			path: path.join(workDir, 'main.md'),
			value: markdown,
		})

		const output = String(result)

		expect(output).toContain('Line 2')
		expect(output).toContain('Line 3')
		expect(output).toContain('Line 4')
		expect(output).not.toContain('Line 1')
	})

	it('should handle regions', async () => {
		const fileContent = dedent`
		  Before region
          <!-- #region test -->
          Inside region content
          <!-- #endregion test -->
          After region`

		mockReadFileSync.mockReturnValue(fileContent)

		const processor = remark().use(
			remarkInclude({
				srcDir: workDir,
			}),
		)

		const markdown = '<!--@include: ./test.md#test-->'
		const result = await processor.process({
			cwd: workDir,
			path: path.join(workDir, 'main.md'),
			value: markdown,
		})

		const output = String(result)

		expect(output).toContain('Inside region content')
		expect(output).not.toContain('Before region')
		expect(output).not.toContain('After region')
	})

	it('should handle @ prefix', async () => {
		mockReadFileSync.mockReturnValue('Content from source root')

		const processor = remark().use(
			remarkInclude({
				srcDir: path.resolve('/source/root'),
			}),
		)

		const markdown = '<!--@include: @/config/file.md-->'
		const result = await processor.process(markdown)

		const output = String(result)
		expect(output).toContain('Content from source root')

		// Check that the path was resolved from srcDir
		expect(mockReadFileSync).toHaveBeenCalledWith(
			expect.stringMatching(path.resolve('/source/root/config/file.md')),
			'utf8',
		)
	})
})

describe('remark-include code snippets', () => {
	beforeEach(() => {
		mockExistsSync.mockReset()
		mockReadFileSync.mockReset()
		mockStatSync.mockReset()

		mockExistsSync.mockReturnValue(true)
		mockStatSync.mockReturnValue({ isFile: () => true })
	})

	it('should process basic code snippet', async () => {
		const jsCode = `function hello() {
  console.log("Hello World!");
}`
		mockReadFileSync.mockReturnValueOnce(jsCode)

		const processor = remark().use(
			remarkInclude({
				srcDir: '/test',
			}),
		)

		const markdown = '# Example\n<<< @/example.js\n# End'
		const result = await processor.process(markdown)

		const output = String(result)
		expect(output).toMatchInlineSnapshot(`
		  "# Example

		  \`\`\`js
		  function hello() {
		    console.log("Hello World!");
		  }
		  \`\`\`

		  # End
		  "
		`)
		expect(mockExistsSync).toHaveBeenCalledTimes(1)
		expect(mockReadFileSync).toHaveBeenCalledTimes(1)
	})

	it('should process consecutive snippets and preserve text after them', async () => {
		mockReadFileSync
			.mockReturnValueOnce('<script setup lang="ts"></script>')
			.mockReturnValueOnce('export interface ComponentProps {}')

		const processor = remark().use(
			remarkInclude({
				srcDir: '/test',
			}),
		)

		const markdown = dedent`\
		  ::: code-group

          <<< @/Component.vue
          <<< @/Component.types.ts

          :::`
		const result = await processor.process(markdown)
		const output = String(result)

		expect(output).toContain('<script setup lang="ts"></script>')
		expect(output).toContain('export interface ComponentProps {}')
		expect(output).toContain(':::')
		expect(mockReadFileSync).toHaveBeenCalledTimes(2)
	})

	it('should handle snippet with custom language', async () => {
		const code = `print("Hello Python!")`
		mockReadFileSync.mockReturnValue(code)

		const processor = remark().use(
			remarkInclude({
				srcDir: '/test',
			}),
		)

		const markdown = '<<< @/example.py{python}'
		const result = await processor.process(markdown)

		const output = String(result)
		expect(output).toMatchInlineSnapshot(`
		  "\`\`\`python
		  print("Hello Python!")
		  \`\`\`
		  "
		`)
	})

	it('should handle snippet with title', async () => {
		const code = `const greeting = "Hello!";`
		mockReadFileSync.mockReturnValue(code)

		const processor = remark().use(
			remarkInclude({
				srcDir: '/test',
			}),
		)

		const markdown = '<<< @/example.js[My Example]'
		const result = await processor.process(markdown)

		const output = String(result)
		expect(output).toMatchInlineSnapshot(`
		  "\`\`\`js[My Example]
		  const greeting = "Hello!";
		  \`\`\`
		  "
		`)
	})

	it('should handle snippet with highlighted line ranges', async () => {
		const code = dedent`
			Line 1: import
			Line 2: function start
			Line 3: console.log
			Line 4: function end
			Line 5: export
		`
		mockReadFileSync.mockReturnValue(code)

		const processor = remark().use(
			remarkInclude({
				srcDir: '/test',
			}),
		)

		const markdown = '<<< @/example.js{2-4}'
		const result = await processor.process(markdown)

		const output = String(result)
		expect(output).toMatchInlineSnapshot(`
		  "\`\`\`js{2-4}
		  Line 1: import
		  Line 2: function start
		  Line 3: console.log
		  Line 4: function end
		  Line 5: export
		  \`\`\`
		  "
		`)
	})

	it('should handle snippet with regions', async () => {
		const code = dedent`\
		  // Before region
          // #region auth
          function login(user) {
            return authenticate(user);
          }
          // #endregion auth
          // After region`

		mockReadFileSync.mockReturnValue(code)

		const processor = remark().use(
			remarkInclude({
				srcDir: '/test',
			}),
		)

		const markdown = '<<< @/auth.js#auth'
		const result = await processor.process(markdown)

		const output = String(result)
		expect(output).toMatchInlineSnapshot(`
		  "\`\`\`js
		  function login(user) {
		    return authenticate(user);
		  }
		  \`\`\`
		  "
		`)
	})

	it('should handle snippet with all options', async () => {
		const code = dedent`\
          // #region utils
          function add(a, b) {
            return a + b;
          }

          function multiply(a, b) {
            return a * b;
          }
          // #endregion utils`

		mockReadFileSync.mockReturnValue(code)

		const processor = remark().use(
			remarkInclude({
				srcDir: '/test',
			}),
		)

		const markdown = '<<< @/math.js#utils{1,5 typescript class="highlight"}[Math Utils]'
		const result = await processor.process(markdown)

		const output = String(result)
		expect(output).toMatchInlineSnapshot(`
		  "\`\`\`typescript{1,5}[Math Utils] class="highlight"
		  function add(a, b) {
		    return a + b;
		  }

		  function multiply(a, b) {
		    return a * b;
		  }
		  \`\`\`
		  "
		`)
	})

	it('should handle missing snippet files', async () => {
		mockExistsSync.mockReturnValue(false)

		const processor = remark().use(
			remarkInclude({
				srcDir: '/test',
			}),
		)

		const markdown = '# Example\n<<< @/missing.js\n# End'
		const result = await processor.process(markdown)

		const output = String(result)
		// Should keep the original snippet syntax when file is missing
		expect(output).toMatchInlineSnapshot(`
		  "# Example

		  <<< @/missing.js

		  # End
		  "
		`)
	})

	it('should handle relative paths in snippets', async () => {
		const code = `console.log("Relative path test");`
		mockReadFileSync.mockReturnValue(code)

		const processor = remark().use(
			remarkInclude({
				srcDir: workDir,
			}),
		)

		const markdown = '<<< ./relative/example.js'
		const result = await processor.process({
			cwd: workDir,
			path: path.join(workDir, 'main.md'),
			value: markdown,
		})

		const output = String(result)
		expect(output).toMatchInlineSnapshot(`
		  "\`\`\`js
		  console.log("Relative path test");
		  \`\`\`
		  "
		`)

		// Check that relative path was resolved correctly
		expect(mockReadFileSync).toHaveBeenCalledWith(
			expect.stringMatching(/relative[/\\]example\.js$/u),
			'utf8',
		)
	})

	it('should handle different file extensions', async () => {
		const pythonCode = `def hello():
    print("Hello from Python!")`
		mockReadFileSync.mockReturnValue(pythonCode)

		const processor = remark().use(
			remarkInclude({
				srcDir: '/test',
			}),
		)

		const markdown = '<<< @/example.py'
		const result = await processor.process(markdown)

		const output = String(result)
		expect(output).toMatchInlineSnapshot(`
		  "\`\`\`py
		  def hello():
		      print("Hello from Python!")
		  \`\`\`
		  "
		`)
	})

	it('should handle HTML region markers in snippets', async () => {
		const htmlCode = dedent`\
		  <div>
		  <!-- #region content -->
		  <h1>Title</h1>
		  <p>Content here</p>
		  <!-- #endregion content -->
		  </div>`

		mockReadFileSync.mockReturnValue(htmlCode)

		const processor = remark().use(
			remarkInclude({
				srcDir: '/test',
			}),
		)

		const markdown = '<<< @/template.html#content'
		const result = await processor.process(markdown)

		const output = String(result)
		expect(output).toMatchInlineSnapshot(`
		  "\`\`\`html
		  <h1>Title</h1>
		  <p>Content here</p>
		  \`\`\`
		  "
		`)
	})

	it('should handle CSS region markers in snippets', async () => {
		const cssCode = dedent`\
		  /* #region layout */
		  .container {
		    max-width: 1200px;
		    margin: 0 auto;
		  }
		  /* #endregion layout */

		  .other-styles {
		    color: red;
		  }`

		mockReadFileSync.mockReturnValue(cssCode)

		const processor = remark().use(
			remarkInclude({
				srcDir: '/test',
			}),
		)

		const markdown = '<<< @/styles.css#layout'
		const result = await processor.process(markdown)

		const output = String(result)
		expect(output).toMatchInlineSnapshot(`
		  "\`\`\`css
		  .container {
		    max-width: 1200px;
		    margin: 0 auto;
		  }
		  \`\`\`
		  "
		`)
	})
})
