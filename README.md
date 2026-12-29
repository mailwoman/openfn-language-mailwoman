# `@mailwoman/openfn-adaptor`

OpenFn adaptor for offline postal-address parsing, geocoding, reverse geocoding, formatting, and standardization with a self-hosted [Mailwoman](https://mailwoman.post) server.

Built for public-health, civil-registration, and humanitarian data pipelines connecting **DHIS2**, **OpenCRVS**, **KoboToolbox**, **ODK**, and **CommCare** where patient and household addresses cannot leave local infrastructure for third-party geocoding APIs.

## Features

- Follows the OpenFn adaptor contract: `execute(...operations)` accepts `(state) => Promise<state>` operations, reads `{ baseUrl, apiKey }` from `state.configuration`, updates `state.data` and `state.response`, and accumulates prior `state.data` snapshots in `state.references`.
- Supports lazy state thunks and nested object/array expansion via `expandReferences(state, ...args)`.
- Zero runtime dependencies: uses Node.js built-in `fetch` and `AbortSignal.timeout` (Node 20+).
- Ships dual ESM and CommonJS builds with strict TypeScript declarations and an OpenFn Lightning `configuration-schema.json`.

## Installation

```bash
npm install @mailwoman/openfn-adaptor
```

Start a local Mailwoman server (defaults to `http://localhost:9895`):

```bash
mailwoman serve
```

## Configuration

Provide credentials in `state.configuration` (or via an OpenFn Lightning credential matching [`configuration-schema.json`](./configuration-schema.json)):

```json
{
	"baseUrl": "http://localhost:9895",
	"apiKey": "optional-api-key",
	"timeoutMs": 30000
}
```

- `baseUrl` (string, optional): Base URL of your Mailwoman HTTP server. Defaults to `http://localhost:9895`.
- `apiKey` (string, optional): Sent as the `X-API-Key` HTTP header when set.
- `timeoutMs` (number, optional): Request timeout in milliseconds. Defaults to `30000`.
- `headers` (object, optional): Additional HTTP headers merged onto every request.

## Exported Operations

Every operation returns an OpenFn `(state) => Promise<state>` function and accepts either literal values or `(state) => value` thunks (including nested thunks inside option objects and arrays).

| Operation                                 | HTTP Endpoint       | Description                                                                                                                                                                                                   |
| ----------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `health()`                                | `GET /health`       | Check server liveness and engine status.                                                                                                                                                                      |
| `parse(address, options?)`                | `POST /parse`       | Parse one address into labeled components and a decoded address tree.                                                                                                                                         |
| `parseBatch(addresses, options?)`         | `POST /parse/batch` | Parse an array of addresses, isolating per-row errors.                                                                                                                                                        |
| `geocode(address, options?)`              | `POST /geocode`     | Geocode one address to WGS-84 coordinates, resolution tier, and optional positions, access hint, or standardized projection.                                                                                  |
| `batchGeocode(addresses, options?)`       | `POST /batch`       | Geocode a batch of addresses in input order.                                                                                                                                                                  |
| `reverse(lat, lon, options?)`             | `POST /reverse`     | Reverse-geocode a WGS-84 coordinate to its administrative containment hierarchy and optional nearest POIs.                                                                                                    |
| `format(input)`                           | `POST /format`      | Render structured `{ components, country }` into postal envelope lines, a formatted string, and a canonical match key.                                                                                        |
| `standardize(addressOrRequest, options?)` | `POST /standardize` | Verify and standardize a raw address string or structured `{ components, country }` dictionary against registers and postal standards (`national`, `usps-pub28`, `afnor-nf-z-10-011`, `din-5008`, `upu-s42`). |

### Workflow Helpers

- `execute(...operations)` — Compose operations into a single `(initialState) => Promise<state>` runner.
- `expandReferences(state, ...args)` / `expandReference(state, value)` — Recursively evaluate `(state) => value` thunks, arrays, and plain objects against `state`.
- `composeNextState(state, responseData)` — Produce the next OpenFn state, pushing prior `state.data` onto `state.references`.
- `fn(transform)` — Custom `(state) => nextState` transformation step.
- `fnIf(condition, operation)` — Conditionally execute an operation when `condition` resolves truthy.
- `as(key, operation)` — Run an operation, store its result at `state[key]`, and restore the previous `state.data`.
- `each(items, operation)` — Run an operation once per item in a resolved array.
- `MailwomanError` — Error subclass carrying `status`, `method`, `endpoint`, `code`, `detail`, `body`, and `headers`.

## Example: KoboToolbox to DHIS2 Tracked Entity

See [`examples/kobo-to-dhis2.js`](./examples/kobo-to-dhis2.js) for a complete runnable job.

```js
import { as, execute, fn, fnIf, geocode, reverse, standardize } from "@mailwoman/openfn-adaptor"

const job = execute(
	as(
		"standardizedAddress",
		standardize(
			(state) => state.data.household_address,
			(state) => ({
				country: state.data.country_iso2,
				postal_standard: "national",
				input_mode: "freeform",
			})
		)
	),
	as(
		"geocodedAddress",
		geocode((state) => state.standardizedAddress.single_line, {
			include_positions: true,
		})
	),
	fnIf(
		(state) => typeof state.data.gps_lat === "number",
		as(
			"gpsAdmin",
			reverse(
				(state) => state.data.gps_lat,
				(state) => state.data.gps_lon,
				{ layers: ["admin"] }
			)
		)
	),
	fn((state) => ({
		...state,
		data: {
			trackedEntityType: "nEenWmSyUEp",
			orgUnit: state.data.dhis2_org_unit,
			geometry: {
				type: "Point",
				coordinates: [state.geocodedAddress.lon, state.geocodedAddress.lat],
			},
			attributes: [{ attribute: "VqEFza8wbwA", value: state.standardizedAddress.single_line }],
		},
	}))
)

const nextState = await job({
	configuration: {
		baseUrl: "http://localhost:9895",
		apiKey: process.env.MAILWOMAN_API_KEY,
	},
	data: {
		dhis2_org_unit: "DiszpKrYNg8",
		household_address: "Plot 14 Kenyatta Ave, Nairobi, Kenya",
		country_iso2: "KE",
		gps_lat: -1.2841,
		gps_lon: 36.8219,
	},
})
```

## Development

```bash
npm install
npm run typecheck
npm run build
npm test
npm pack --dry-run
```

## License

MIT — Copyright (c) 2026 Teffen Ellis. See [LICENSE](./LICENSE).
