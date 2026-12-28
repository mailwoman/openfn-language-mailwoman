export interface MailwomanConfiguration {
  /** Base URL of the self-hosted Mailwoman HTTP server. Defaults to `http://localhost:9895`. */
  baseUrl?: string;
  /** Optional API key sent in the `X-API-Key` request header. */
  apiKey?: string;
  /** Per-request timeout in milliseconds. Defaults to `30000`. */
  timeoutMs?: number;
  /** Additional HTTP headers merged onto every request. */
  headers?: Record<string, string>;
}

export interface HttpResponseMetadata<TBody = unknown> {
  status: number;
  statusCode: number;
  headers: Record<string, string>;
  body: TBody;
}

export interface MailwomanState<TData = unknown> {
  configuration?: MailwomanConfiguration;
  data: TData;
  references: unknown[];
  response?: HttpResponseMetadata<unknown>;
  [key: string]: unknown;
}

export type InitialState<TData = unknown> = Partial<MailwomanState<TData>> & {
  [key: string]: unknown;
};

export type Operation<
  TIn extends MailwomanState = MailwomanState,
  TOut extends MailwomanState = MailwomanState,
> = (state: TIn) => TOut | Promise<TOut>;

export type StateThunk<
  TValue,
  TState extends MailwomanState = MailwomanState,
> = (state: TState) => TValue;

export type Resolvable<
  TValue,
  TState extends MailwomanState = MailwomanState,
> =
  | TValue
  | StateThunk<TValue, TState>
  | (TValue extends readonly (infer TItem)[]
      ? readonly Resolvable<TItem, TState>[]
      : TValue extends Date | RegExp | Uint8Array
        ? TValue
        : TValue extends object
          ? { [K in keyof TValue]: Resolvable<TValue[K], TState> }
          : never);

export type InputMode = 'auto' | 'formatted' | 'freeform';

export type PostalStandard =
  | 'national'
  | 'usps-pub28'
  | 'afnor-nf-z-10-011'
  | 'din-5008'
  | 'upu-s42';

export type GeocodeProfile = 'functional' | 'legal';

export type AddressPositionPreference =
  | 'entrance'
  | 'rooftop'
  | 'parcel'
  | 'access';

export type AccessHintRouter = 'valhalla' | 'graphhopper' | 'osrm';

export type ComponentValue = string | string[];

export interface ParseOptions {
  debug?: boolean;
  input_mode?: InputMode;
}

export interface ParseBatchOptions {
  debug?: boolean;
  input_mode?: InputMode;
}

export interface GeocodeBiasPoint {
  lat: number;
  lon: number;
  weight?: number;
}

export interface GeocodeParent {
  id: number;
  scope?: 'hard' | 'soft';
}

export interface GeocodeOptions {
  input_mode?: InputMode;
  bias?: GeocodeBiasPoint[];
  parent?: GeocodeParent | null;
  include_tree?: boolean;
  outcome_hint?: string;
  outcome_filter?: string[];
  include_positions?: boolean;
  position_preference?: AddressPositionPreference;
  profile?: GeocodeProfile;
  allow_osm_standardization?: boolean;
  include_standardized?: boolean;
  postal_standard?: PostalStandard;
  include_access_hint?: boolean;
  access_hint_router?: AccessHintRouter;
}

export interface BatchGeocodeOptions {
  input_mode?: InputMode;
}

export interface ReverseOptions {
  layers?: string[];
  limit?: number;
  radius?: number;
}

export interface FormatRequest {
  components: Record<string, ComponentValue>;
  country: string;
  standard?: PostalStandard;
  includeS42Elements?: boolean;
  options?: Record<string, unknown>;
}

export interface StandardizeOptions {
  country?: string;
  postal_standard?: PostalStandard;
  input_mode?: InputMode;
  allow_osm_standardization?: boolean;
}

export interface StandardizeRequest extends StandardizeOptions {
  address?: string;
  components?: Record<string, ComponentValue>;
}

export interface HealthResponse {
  status: 'ok';
  uptime_s: number;
  [key: string]: unknown;
}

export interface ParseComponent {
  tag: string;
  value: string;
  start?: number;
  end?: number;
  confidence?: number;
  [key: string]: unknown;
}

export interface ParseResponse {
  input: string;
  components: ParseComponent[];
  tree: Record<string, unknown>;
  debug: string | null;
  engine?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface BatchRowError {
  input: string;
  error: string;
}

export interface ParseBatchResponse {
  results: Array<ParseResponse | BatchRowError>;
  engine?: Record<string, unknown>;
}

export interface GeocodeResponse {
  input: string;
  lat: number | null;
  lon: number | null;
  countryCode: string | null;
  resolution_tier: string;
  epistemic_status?: string;
  components: Record<string, string>;
  tree: Record<string, unknown> | null;
  support: Record<string, unknown> | null;
  attribution?: Record<string, unknown>;
  access_hint?: Record<string, unknown> | null;
  standardized?: Record<string, unknown>;
  engine?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface BatchGeocodeResponse {
  results: Array<GeocodeResponse | BatchRowError>;
  engine?: Record<string, unknown>;
}

export interface ReversePlace {
  id: number;
  name: string;
  placetype: string;
  country: string;
  lat: number;
  lon: number;
  distanceKm: number | null;
}

export interface ReversePOI {
  name: string;
  category: string | null;
  brandWikidata: string | null;
  lat: number;
  lon: number;
  country: string;
  distanceM: number;
  street: string | null;
}

export interface ReverseResponse {
  lat: number;
  lon: number;
  containment: 'polygon' | 'approximate';
  hierarchy: ReversePlace[];
  pois?: ReversePOI[];
  formatted?: string | null;
  attribution?: Record<string, unknown>;
  engine?: Record<string, unknown>;
}

export interface FormatIssue {
  code: string;
  message: string;
  field?: string;
  line?: number;
  maxLength?: number;
  actualLength?: number;
  maxLines?: number;
  actualLines?: number;
}

export interface FormatResponse {
  formatted: string;
  canonicalKey: string;
  lines: string[];
  standard?: PostalStandard;
  issues?: FormatIssue[];
  s42Elements?: Record<string, string>;
  engine?: Record<string, unknown>;
}

export interface StandardizeResponse {
  action: string;
  basis: string;
  components: Record<string, string>;
  formatted: string;
  single_line: string;
  lines: string[];
  standard: PostalStandard;
  field_provenance: Record<string, string>;
  componentMatchGrades: Record<string, string>;
  corrections: Array<Record<string, unknown>>;
  formatting_changes: Array<Record<string, unknown>>;
  issues: FormatIssue[];
  source_text_disagreement: boolean;
  record_source: Record<string, unknown> | null;
  input: string;
  parsed_components: Record<string, string>;
  countryCode: string | null;
  lat: number | null;
  lon: number | null;
  resolution_tier: string | null;
  epistemic_status: string | null;
  attribution?: Record<string, unknown>;
  engine?: Record<string, unknown>;
  [key: string]: unknown;
}
