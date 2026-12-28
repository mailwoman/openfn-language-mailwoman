import { MailwomanError } from './errors.js';
import { requestMailwoman } from './http.js';
import { expandReferences } from './references.js';
import type {
  BatchGeocodeOptions,
  BatchGeocodeResponse,
  FormatRequest,
  FormatResponse,
  GeocodeOptions,
  GeocodeResponse,
  HealthResponse,
  InitialState,
  MailwomanState,
  Operation,
  ParseBatchOptions,
  ParseBatchResponse,
  ParseOptions,
  ParseResponse,
  Resolvable,
  ReverseOptions,
  ReverseResponse,
  StandardizeOptions,
  StandardizeRequest,
  StandardizeResponse,
} from './types.js';

/**
 * Produces the next OpenFn workflow state, pushing the previous `state.data` onto
 * `state.references` and setting `state.data` to `responseData`.
 */
export function composeNextState<
  TData,
  TState extends MailwomanState = MailwomanState,
>(state: TState, responseData: TData): MailwomanState<TData> {
  const existingReferences = Array.isArray(state.references)
    ? state.references
    : [];
  return {
    ...state,
    data: responseData,
    references: [...existingReferences, state.data],
  };
}

/**
 * Executes a sequence of OpenFn operations in order, seeding `references: []` and `data: null`
 * when absent on the initial state.
 */
export function execute(
  ...operations: Operation<any, any>[]
): (initialState?: InitialState) => Promise<MailwomanState> {
  return (initialState: InitialState = {}) => {
    const startState: MailwomanState = {
      references: [],
      data: null,
      ...initialState,
    };
    return operations.reduce<Promise<MailwomanState>>(
      (chain, operation) => chain.then((state) => operation(state)),
      Promise.resolve(startState),
    );
  };
}

/**
 * Creates a custom transformation step matching OpenFn's `fn(state => nextState)` helper.
 */
export function fn<
  TIn extends MailwomanState = MailwomanState,
  TOut extends MailwomanState = MailwomanState,
>(transform: Operation<TIn, TOut>): Operation<TIn, TOut> {
  return (state) => transform(state);
}

/**
 * Runs `operation` only when `condition` evaluates truthy against `state`.
 */
export function fnIf<TState extends MailwomanState = MailwomanState>(
  condition: Resolvable<unknown, TState>,
  operation: Operation<TState, MailwomanState>,
): Operation<TState, MailwomanState> {
  return async (state) => {
    const [resolvedCondition] = expandReferences(state, condition);
    return resolvedCondition ? operation(state) : state;
  };
}

/**
 * Runs `operation`, stores its resulting `data` under `state[key]`, and restores the prior `state.data`.
 */
export function as<TState extends MailwomanState = MailwomanState>(
  key: Resolvable<string, TState>,
  operation: Operation<TState, MailwomanState>,
): Operation<TState, MailwomanState> {
  return async (state) => {
    const [resolvedKey] = expandReferences(state, key);
    if (typeof resolvedKey !== 'string' || !resolvedKey) {
      throw new MailwomanError('as(key, operation) requires a non-empty string key');
    }
    const previousData = state.data;
    const result = await operation(state);
    const { data, ...rest } = result;
    return {
      ...state,
      ...rest,
      [resolvedKey]: data,
      data: previousData,
    };
  };
}

/**
 * Iterates over a resolved array, running `operation` with each item placed in `state.data`.
 * After all items complete, `state.data` is restored to its value prior to `each`.
 */
export function each<TItem = unknown, TState extends MailwomanState = MailwomanState>(
  items: Resolvable<readonly TItem[], TState>,
  operation: Operation<MailwomanState<TItem>, MailwomanState>,
): Operation<TState, MailwomanState> {
  return async (state) => {
    const [resolvedItems] = expandReferences(state, items);
    if (!Array.isArray(resolvedItems)) {
      throw new MailwomanError('each(items, operation) requires items to resolve to an array');
    }
    const originalData = state.data;
    let currentState: MailwomanState = state;
    for (const item of resolvedItems) {
      currentState = await operation({
        ...currentState,
        data: item,
      });
    }
    return {
      ...currentState,
      data: originalData,
    };
  };
}

function stripUndefined(record: Record<string, unknown>): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (value !== undefined) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

/**
 * Checks liveness and engine readiness via `GET /health`.
 */
export function health(): Operation<MailwomanState, MailwomanState<HealthResponse>> {
  return async (state) => {
    const { data, response } = await requestMailwoman<HealthResponse>(
      state,
      'GET',
      '/health',
    );
    return {
      ...composeNextState(state, data),
      response,
    };
  };
}

/**
 * Parses a single postal address into labeled components and a decoded address tree via `POST /parse`.
 */
export function parse<TState extends MailwomanState = MailwomanState>(
  address: Resolvable<string, TState>,
  options?: Resolvable<ParseOptions, TState>,
): Operation<TState, MailwomanState<ParseResponse>> {
  return async (state) => {
    const [resolvedAddress, resolvedOptions] = expandReferences(
      state,
      address,
      options,
    );
    if (typeof resolvedAddress !== 'string' || !resolvedAddress.trim()) {
      throw new MailwomanError('parse(address) requires a non-empty address string', {
        method: 'POST',
        endpoint: '/parse',
      });
    }
    const opts = (resolvedOptions ?? {}) as ParseOptions;
    const body = stripUndefined({
      address: resolvedAddress,
      debug: opts.debug,
      input_mode: opts.input_mode,
    });
    const { data, response } = await requestMailwoman<ParseResponse>(
      state,
      'POST',
      '/parse',
      body,
    );
    return {
      ...composeNextState(state, data),
      response,
    };
  };
}

/**
 * Parses an array of postal addresses in a single request via `POST /parse/batch`.
 */
export function parseBatch<TState extends MailwomanState = MailwomanState>(
  addresses: Resolvable<readonly string[], TState>,
  options?: Resolvable<ParseBatchOptions, TState>,
): Operation<TState, MailwomanState<ParseBatchResponse>> {
  return async (state) => {
    const [resolvedAddresses, resolvedOptions] = expandReferences(
      state,
      addresses,
      options,
    );
    if (!Array.isArray(resolvedAddresses)) {
      throw new MailwomanError('parseBatch(addresses) requires an array of strings', {
        method: 'POST',
        endpoint: '/parse/batch',
      });
    }
    const opts = (resolvedOptions ?? {}) as ParseBatchOptions;
    const body = stripUndefined({
      addresses: resolvedAddresses,
      debug: opts.debug,
      input_mode: opts.input_mode,
    });
    const { data, response } = await requestMailwoman<ParseBatchResponse>(
      state,
      'POST',
      '/parse/batch',
      body,
    );
    return {
      ...composeNextState(state, data),
      response,
    };
  };
}

/**
 * Geocodes a postal address to WGS-84 coordinates and administrative metadata via `POST /geocode`.
 */
export function geocode<TState extends MailwomanState = MailwomanState>(
  address: Resolvable<string, TState>,
  options?: Resolvable<GeocodeOptions, TState>,
): Operation<TState, MailwomanState<GeocodeResponse>> {
  return async (state) => {
    const [resolvedAddress, resolvedOptions] = expandReferences(
      state,
      address,
      options,
    );
    if (typeof resolvedAddress !== 'string' || !resolvedAddress.trim()) {
      throw new MailwomanError('geocode(address) requires a non-empty address string', {
        method: 'POST',
        endpoint: '/geocode',
      });
    }
    const opts = (resolvedOptions ?? {}) as GeocodeOptions;
    const body = stripUndefined({
      ...opts,
      address: resolvedAddress,
    });
    const { data, response } = await requestMailwoman<GeocodeResponse>(
      state,
      'POST',
      '/geocode',
      body,
    );
    return {
      ...composeNextState(state, data),
      response,
    };
  };
}

/**
 * Geocodes a batch of postal addresses via `POST /batch`.
 */
export function batchGeocode<TState extends MailwomanState = MailwomanState>(
  addresses: Resolvable<readonly string[], TState>,
  options?: Resolvable<BatchGeocodeOptions, TState>,
): Operation<TState, MailwomanState<BatchGeocodeResponse>> {
  return async (state) => {
    const [resolvedAddresses, resolvedOptions] = expandReferences(
      state,
      addresses,
      options,
    );
    if (!Array.isArray(resolvedAddresses)) {
      throw new MailwomanError('batchGeocode(addresses) requires an array of strings', {
        method: 'POST',
        endpoint: '/batch',
      });
    }
    const opts = (resolvedOptions ?? {}) as BatchGeocodeOptions;
    const body = stripUndefined({
      addresses: resolvedAddresses,
      input_mode: opts.input_mode,
    });
    const { data, response } = await requestMailwoman<BatchGeocodeResponse>(
      state,
      'POST',
      '/batch',
      body,
    );
    return {
      ...composeNextState(state, data),
      response,
    };
  };
}

/**
 * Reverse-geocodes a WGS-84 coordinate `(lat, lon)` to its containing administrative hierarchy
 * and optional nearest POIs via `POST /reverse`.
 */
export function reverse<TState extends MailwomanState = MailwomanState>(
  lat: Resolvable<number, TState>,
  lon: Resolvable<number, TState>,
  options?: Resolvable<ReverseOptions, TState>,
): Operation<TState, MailwomanState<ReverseResponse>> {
  return async (state) => {
    const [resolvedLat, resolvedLon, resolvedOptions] = expandReferences(
      state,
      lat,
      lon,
      options,
    );
    if (
      typeof resolvedLat !== 'number' ||
      !Number.isFinite(resolvedLat) ||
      typeof resolvedLon !== 'number' ||
      !Number.isFinite(resolvedLon)
    ) {
      throw new MailwomanError(
        'reverse(lat, lon) requires finite numeric latitude and longitude values',
        {
          method: 'POST',
          endpoint: '/reverse',
        },
      );
    }
    const opts = (resolvedOptions ?? {}) as ReverseOptions;
    const body = stripUndefined({
      lat: resolvedLat,
      lon: resolvedLon,
      layers: opts.layers,
      limit: opts.limit,
      radius: opts.radius,
    });
    const { data, response } = await requestMailwoman<ReverseResponse>(
      state,
      'POST',
      '/reverse',
      body,
    );
    return {
      ...composeNextState(state, data),
      response,
    };
  };
}

/**
 * Renders structured address components to a country-formatted postal address and canonical match key
 * via `POST /format`.
 */
export function format<TState extends MailwomanState = MailwomanState>(
  input: Resolvable<FormatRequest, TState>,
): Operation<TState, MailwomanState<FormatResponse>> {
  return async (state) => {
    const [resolvedInput] = expandReferences(state, input);
    if (
      typeof resolvedInput !== 'object' ||
      resolvedInput === null ||
      Array.isArray(resolvedInput)
    ) {
      throw new MailwomanError(
        'format(input) requires an object with { components, country }',
        {
          method: 'POST',
          endpoint: '/format',
        },
      );
    }
    const req = resolvedInput as FormatRequest;
    const body = stripUndefined({
      components: req.components,
      country: req.country,
      standard: req.standard,
      includeS42Elements: req.includeS42Elements,
      options: req.options,
    });
    const { data, response } = await requestMailwoman<FormatResponse>(
      state,
      'POST',
      '/format',
      body,
    );
    return {
      ...composeNextState(state, data),
      response,
    };
  };
}

/**
 * Verifies and standardizes a raw postal address string or structured component dictionary
 * via `POST /standardize`.
 */
export function standardize<TState extends MailwomanState = MailwomanState>(
  addressOrRequest: Resolvable<string | StandardizeRequest, TState>,
  options?: Resolvable<StandardizeOptions, TState>,
): Operation<TState, MailwomanState<StandardizeResponse>> {
  return async (state) => {
    const [resolvedInput, resolvedOptions] = expandReferences(
      state,
      addressOrRequest,
      options,
    );
    const opts = (resolvedOptions ?? {}) as StandardizeOptions;

    let merged: StandardizeRequest;
    if (typeof resolvedInput === 'string') {
      if (!resolvedInput.trim()) {
        throw new MailwomanError(
          'standardize(address) requires a non-empty address string or component dictionary',
          {
            method: 'POST',
            endpoint: '/standardize',
          },
        );
      }
      merged = { ...opts, address: resolvedInput };
    } else if (
      typeof resolvedInput === 'object' &&
      resolvedInput !== null &&
      !Array.isArray(resolvedInput)
    ) {
      merged = { ...(resolvedInput as StandardizeRequest), ...opts };
    } else {
      throw new MailwomanError(
        'standardize(address) requires a string or StandardizeRequest object',
        {
          method: 'POST',
          endpoint: '/standardize',
        },
      );
    }

    const body = stripUndefined({
      address: merged.address,
      components: merged.components,
      country: merged.country,
      postal_standard: merged.postal_standard,
      input_mode: merged.input_mode,
      allow_osm_standardization: merged.allow_osm_standardization,
    });

    const { data, response } = await requestMailwoman<StandardizeResponse>(
      state,
      'POST',
      '/standardize',
      body,
    );
    return {
      ...composeNextState(state, data),
      response,
    };
  };
}
