// SPDX-FileCopyrightText: Sister Software
// SPDX-License-Identifier: MIT

export interface MailwomanErrorOptions {
	status?: number
	method?: string
	endpoint?: string
	code?: string
	detail?: string | null
	body?: unknown
	headers?: Record<string, string>
	cause?: unknown
}

/**
 * Error thrown when a Mailwoman HTTP call fails or returns a non-2xx status.
 */
export class MailwomanError extends Error {
	readonly status?: number
	readonly method?: string
	readonly endpoint?: string
	readonly code?: string
	readonly detail?: string | null
	readonly body?: unknown
	readonly headers?: Record<string, string>

	constructor(message: string, options: MailwomanErrorOptions = {}) {
		super(message, options.cause !== undefined ? { cause: options.cause } : undefined)
		this.name = "MailwomanError"
		this.status = options.status
		this.method = options.method
		this.endpoint = options.endpoint
		this.code = options.code
		this.detail = options.detail
		this.body = options.body
		this.headers = options.headers
	}
}
