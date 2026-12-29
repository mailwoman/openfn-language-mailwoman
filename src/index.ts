// SPDX-FileCopyrightText: Sister Software
// SPDX-License-Identifier: MIT

import * as Adaptor from "./adaptor.js"

export default Adaptor

export {
	as,
	batchGeocode,
	composeNextState,
	each,
	execute,
	fn,
	fnIf,
	format,
	geocode,
	health,
	parse,
	parseBatch,
	reverse,
	standardize,
} from "./adaptor.js"

export { expandReference, expandReferences } from "./references.js"
export { MailwomanError } from "./errors.js"
export type { MailwomanErrorOptions } from "./errors.js"
export { DEFAULT_BASE_URL, DEFAULT_TIMEOUT_MS, resolveBaseUrl } from "./http.js"

export type {
	AccessHintRouter,
	AddressPositionPreference,
	BatchGeocodeOptions,
	BatchGeocodeResponse,
	BatchRowError,
	ComponentValue,
	FormatIssue,
	FormatRequest,
	FormatResponse,
	GeocodeBiasPoint,
	GeocodeOptions,
	GeocodeParent,
	GeocodeProfile,
	GeocodeResponse,
	HealthResponse,
	HttpResponseMetadata,
	InitialState,
	InputMode,
	MailwomanConfiguration,
	MailwomanState,
	Operation,
	ParseBatchOptions,
	ParseBatchResponse,
	ParseComponent,
	ParseOptions,
	ParseResponse,
	PostalStandard,
	Resolvable,
	ReverseOptions,
	ReversePlace,
	ReversePOI,
	ReverseResponse,
	StandardizeOptions,
	StandardizeRequest,
	StandardizeResponse,
	StateThunk,
} from "./types.js"
