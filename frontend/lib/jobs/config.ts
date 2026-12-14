/**
 * RapidAPI Configuration and Credential Isolation
 * Sprint 12 - Workstream A
 */

export interface RapidApiConfig {
  apiKey: string | null;
  jsearchHost: string;
  indeedHost: string;
  glassdoorHost: string;
}

export function getRapidApiConfig(): RapidApiConfig {
  const apiKey =
    process.env.RAPIDAPI_KEY ||
    process.env["x-rapidapi-key"] ||
    process.env["x-api-key"] ||
    null;

  return {
    apiKey: apiKey ? apiKey.trim() : null,
    jsearchHost: process.env.JSEARCH_RAPIDAPI_HOST?.trim() || "jsearch.p.rapidapi.com",
    indeedHost: process.env.INDEED_RAPIDAPI_HOST?.trim() || "indeed12.p.rapidapi.com",
    glassdoorHost: process.env.GLASSDOOR_RAPIDAPI_HOST?.trim() || "glassdoor-real-time.p.rapidapi.com",
  };
}

/**
 * Sanitizes URLs and log strings to redact any credential occurrences
 */
export function sanitizeLogString(str: string): string {
  if (!str) return str;
  return str.replace(/([?&]x-rapidapi-key=)[^&]+/gi, "$1[REDACTED]")
            .replace(/(key=)[^&]+/gi, "$1[REDACTED]")
            .replace(/(token=)[^&]+/gi, "$1[REDACTED]");
}

