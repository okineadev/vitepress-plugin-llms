import pc from 'picocolors'

/**
 * Log prefix styling with the plugin name and separator.
 *
 * @constant {string}
 */
const logPrefix = pc.blue('llmstxt') + pc.dim(' » ')

/** Logger object with standardized logging methods. */
// oxlint-disable-next-line sort-keys
const log = {
	/**
	 * Logs an informational message to the console.
	 *
	 * @param message - The message to log.
	 */
	info: (message: string): void => {
		console.log(`${logPrefix}  ${message}`)
	},

	/**
	 * Logs a debug message when DEBUG is set to 1.
	 *
	 * @param message - The message to log.
	 */
	debug: (message: string): void => {
		// oxlint-disable-next-line node/no-process-env
		if (process.env['DEBUG'] === '1') {
			console.log(`${logPrefix}  ${message}`)
		}
	},

	/**
	 * Logs a success message to the console.
	 *
	 * @param message - The message to log.
	 */
	success: (message: string): void => {
		console.log(`${logPrefix}${pc.green('✓')} ${message}`)
	},

	/**
	 * Logs a warning message to the console.
	 *
	 * @param message - The message to log.
	 */
	warn: (message: string): void => {
		console.warn(`${logPrefix}${pc.yellow('⚠')} ${pc.yellow(message)}`)
	},

	/**
	 * Logs an error message to the console.
	 *
	 * @param message - The message to log.
	 */
	error: (message: string): void => {
		console.error(`${logPrefix}${pc.red('✗')} ${pc.red(message)}`)
	},
}

export default log
