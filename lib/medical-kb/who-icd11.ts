/**
 * CarePulse — Server-Side WHO ICD-11 API Client (OAuth 2.0 Client Credentials)
 *
 * Official Docs: https://icd.who.int/docs/icd-api/API-Authentication/
 * Token Endpoint: https://icdaccessmanagement.who.int/connect/token
 * Base URL: https://id.who.int
 *
 * Credentials (WHO_CLIENT_ID, WHO_CLIENT_SECRET) are read strictly server-side
 * from environment variables and never exposed to client bundles.
 */
import "server-only";

const WHO_TOKEN_ENDPOINT = "https://icdaccessmanagement.who.int/connect/token";
const WHO_API_BASE = "https://id.who.int";

interface CachedToken {
  accessToken: string;
  expiresAtMs: number;
}

let tokenCache: CachedToken | null = null;

export function hasWhoCredentials(): boolean {
  return Boolean(process.env.WHO_CLIENT_ID && process.env.WHO_CLIENT_SECRET);
}

/**
 * Acquires and caches a WHO ICD-11 OAuth 2.0 Bearer token (`scope: icdapi_access`)
 * until 60 seconds before expiration.
 */
export async function getWhoAccessToken(): Promise<string> {
  const now = Date.now();
  if (tokenCache && now < tokenCache.expiresAtMs - 60_000) {
    return tokenCache.accessToken;
  }

  const clientId = process.env.WHO_CLIENT_ID;
  const clientSecret = process.env.WHO_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("WHO_CLIENT_ID and WHO_CLIENT_SECRET must be configured on the server.");
  }

  const res = await fetch(WHO_TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      scope: "icdapi_access",
      grant_type: "client_credentials",
    }),
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => "");
    throw new Error(`WHO OAuth2 token request failed (${res.status}): ${errBody.slice(0, 200)}`);
  }

  const json = (await res.json()) as { access_token: string; expires_in?: number };
  const expiresInSec = Number(json.expires_in ?? 3600);
  tokenCache = {
    accessToken: json.access_token,
    expiresAtMs: now + expiresInSec * 1000,
  };
  return tokenCache.accessToken;
}

export async function whoFetchJson<T = Record<string, unknown>>(
  urlOrPath: string,
  lang = "en"
): Promise<T> {
  const token = await getWhoAccessToken();
  const target = (urlOrPath.startsWith("http")
    ? urlOrPath
    : `${WHO_API_BASE}${urlOrPath.startsWith("/") ? "" : "/"}${urlOrPath}`
  ).replace(/^http:\/\//i, "https://");

  const res = await fetch(target, {
    headers: {
      Authorization: `Bearer ${token}`,
      "API-Version": "v2",
      Accept: "application/json",
      "Accept-Language": lang,
    },
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`WHO ICD-11 API error (${res.status}) for ${target}: ${body.slice(0, 200)}`);
  }

  return (await res.json()) as T;
}

export interface WhoMmsEntity {
  "@id": string;
  code?: string;
  releaseId?: string;
  title?: { "@value": string };
  definition?: { "@value": string };
  parent?: string[];
  child?: string[];
  indexTerm?: { label?: { "@value": string } }[];
}

export async function fetchLatestWhoMmsRoot(releaseId = "2024-01"): Promise<WhoMmsEntity> {
  return whoFetchJson<WhoMmsEntity>(`/icd/release/11/${releaseId}/mms`);
}

export async function fetchWhoMmsEntity(uri: string): Promise<WhoMmsEntity> {
  return whoFetchJson<WhoMmsEntity>(uri);
}
