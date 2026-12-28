import { MailwomanError } from './errors.js';
import type {
  HttpResponseMetadata,
  MailwomanConfiguration,
  MailwomanState,
} from './types.js';

export const DEFAULT_BASE_URL = 'http://localhost:9895';
export const DEFAULT_TIMEOUT_MS = 30_000;

export interface MailwomanRequestResult<TBody> {
  data: TBody;
  response: HttpResponseMetadata<TBody>;
}

/**
 * Resolves and validates the Mailwoman server base URL from `state.configuration`.
 */
export function resolveBaseUrl(configuration?: MailwomanConfiguration): string {
  const raw = configuration?.baseUrl?.trim() || DEFAULT_BASE_URL;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch (cause) {
    throw new MailwomanError(`Invalid Mailwoman baseUrl: "${raw}"`, { cause });
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new MailwomanError(
      `Unsupported protocol in Mailwoman baseUrl "${raw}": expected http or https`,
    );
  }
  return raw.replace(/\/+$/, '');
}

function buildHeaders(
  method: 'GET' | 'POST',
  configuration?: MailwomanConfiguration,
): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...configuration?.headers,
  };

  if (method === 'POST') {
    headers['Content-Type'] = 'application/json';
  }

  const apiKey = configuration?.apiKey?.trim();
  if (apiKey) {
    headers['X-API-Key'] = apiKey;
  }

  return headers;
}

function parseErrorPayload(text: string): {
  body: unknown;
  code?: string;
  detail?: string | null;
} {
  if (!text) {
    return { body: null };
  }
  try {
    const parsed = JSON.parse(text) as unknown;
    if (typeof parsed === 'object' && parsed !== null) {
      const record = parsed as Record<string, unknown>;
      const code = typeof record.error === 'string' ? record.error : undefined;
      const detail =
        typeof record.detail === 'string' || record.detail === null
          ? record.detail
          : undefined;
      return { body: parsed, code, detail };
    }
    return { body: parsed };
  } catch {
    return { body: text };
  }
}

/**
 * Executes an HTTP request against a Mailwoman server endpoint using Node's built-in `fetch`.
 */
export async function requestMailwoman<TBody>(
  state: MailwomanState,
  method: 'GET' | 'POST',
  endpoint: string,
  payload?: Record<string, unknown>,
): Promise<MailwomanRequestResult<TBody>> {
  const configuration = state.configuration;
  const baseUrl = resolveBaseUrl(configuration);
  const normalizedEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const url = `${baseUrl}${normalizedEndpoint}`;
  const timeoutMs = configuration?.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new MailwomanError(
      `Invalid Mailwoman timeoutMs: ${String(timeoutMs)} (must be a positive number)`,
      { method, endpoint: normalizedEndpoint },
    );
  }

  const headers = buildHeaders(method, configuration);
  const init: RequestInit = {
    method,
    headers,
    signal: AbortSignal.timeout(timeoutMs),
  };

  if (method === 'POST') {
    init.body = JSON.stringify(payload ?? {});
  }

  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new MailwomanError(
      `Mailwoman ${method} ${normalizedEndpoint} request failed: ${detail}`,
      {
        method,
        endpoint: normalizedEndpoint,
        detail,
        cause,
      },
    );
  }

  const responseHeaders = Object.fromEntries(res.headers.entries());
  const rawText = await res.text();

  if (!res.ok) {
    const { body, code, detail } = parseErrorPayload(rawText);
    const reason =
      code && detail
        ? `${code} (${detail})`
        : code || (typeof body === 'string' && body.trim()) || res.statusText || 'request failed';
    throw new MailwomanError(
      `Mailwoman ${method} ${normalizedEndpoint} failed with HTTP ${res.status}: ${reason}`,
      {
        status: res.status,
        method,
        endpoint: normalizedEndpoint,
        code,
        detail,
        body,
        headers: responseHeaders,
      },
    );
  }

  let data: TBody;
  try {
    data = JSON.parse(rawText) as TBody;
  } catch (cause) {
    throw new MailwomanError(
      `Mailwoman ${method} ${normalizedEndpoint} returned invalid JSON`,
      {
        status: res.status,
        method,
        endpoint: normalizedEndpoint,
        body: rawText,
        headers: responseHeaders,
        cause,
      },
    );
  }

  return {
    data,
    response: {
      status: res.status,
      statusCode: res.status,
      headers: responseHeaders,
      body: data,
    },
  };
}
