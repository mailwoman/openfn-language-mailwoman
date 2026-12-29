// SPDX-FileCopyrightText: Sister Software
// SPDX-License-Identifier: MIT

import type { MailwomanState } from "./types.js"

function isStreamLike(value: unknown): boolean {
	if (typeof value !== "object" || value === null) {
		return false
	}

	const candidate = value as { pipe?: unknown; pipeTo?: unknown }

	return typeof candidate.pipe === "function" || typeof candidate.pipeTo === "function"
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	if (typeof value !== "object" || value === null) {
		return false
	}

	if (
		Array.isArray(value) ||
		value instanceof Date ||
		value instanceof RegExp ||
		value instanceof Uint8Array ||
		isStreamLike(value)
	) {
		return false
	}

	const proto = Object.getPrototypeOf(value)

	return proto === Object.prototype || proto === null
}

/**
 * Recursively resolves a single argument against `state`.
 *
 * Function thunks are invoked with `state` and their return values are expanded recursively. Arrays and plain objects
 * are walked so nested thunks resolve lazily at operation runtime.
 */
export function expandReference<TState extends MailwomanState = MailwomanState>(
	state: TState,
	value: unknown
): unknown {
	if (typeof value === "function") {
		const thunk = value as (currentState: TState) => unknown

		return expandReference(state, thunk(state))
	}

	if (Array.isArray(value)) {
		return value.map((item) => expandReference(state, item))
	}

	if (isPlainObject(value)) {
		const resolved: Record<string, unknown> = {}

		for (const [key, entry] of Object.entries(value)) {
			resolved[key] = expandReference(state, entry)
		}

		return resolved
	}

	return value
}

/**
 * Evaluates each argument against `state`, mirroring OpenFn's `expandReferences(state, ...args)`.
 */
export function expandReferences<TState extends MailwomanState = MailwomanState>(
	state: TState,
	...args: unknown[]
): unknown[] {
	return args.map((arg) => expandReference(state, arg))
}
