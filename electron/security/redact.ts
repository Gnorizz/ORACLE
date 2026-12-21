const CONTROL_CHARS_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;

/**
 * Redacts common API keys, bearer tokens, auth query parameters, and standalone
 * credential assignments from free-form text before logging, persistence, or UI display.
 */
export function redactSecrets(raw: string, maxLen = 400): string {
  if (typeof raw !== 'string') return '';
  let text = raw.replace(CONTROL_CHARS_RE, ' ').trim();
  text = text
    // Cloud / LLM / VCS / platform key formats
    .replace(/AIza[0-9A-Za-z\-_]{10,}/g, '[REDACTED_KEY]')
    .replace(/\bsk-[0-9A-Za-z\-_]{12,}\b/g, '[REDACTED_KEY]')
    .replace(/\bgh[pousr]_[0-9A-Za-z]{20,}\b/g, '[REDACTED_KEY]')
    .replace(/\bgithub_pat_[0-9A-Za-z_]{20,}\b/g, '[REDACTED_KEY]')
    .replace(/\bglpat-[0-9A-Za-z\-_]{20,}\b/g, '[REDACTED_KEY]')
    .replace(/\bhf_[0-9A-Za-z]{20,}\b/g, '[REDACTED_KEY]')
    .replace(/\bxox[baprs]-[0-9A-Za-z\-]{10,}\b/g, '[REDACTED_KEY]')
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, '[REDACTED_KEY]')
    // Bearer / Basic auth headers
    .replace(/\bBearer[_\s]+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED_TOKEN]')
    .replace(/\bBasic\s+[A-Za-z0-9+/=]{8,}/gi, 'Basic [REDACTED_TOKEN]')
    // Query parameters carrying secrets or signatures
    .replace(
      /([?&](?:api_key|apikey|x-api-key|token|access_token|refresh_token|id_token|auth_token|client_secret|secret|password|passwd|auth|key|sig|signature|session|sas)=)[^&\s]+/gi,
      '$1[REDACTED]'
    )
    // Standalone key=value or key: value credential assignments
    .replace(
      /\b(api_key|apikey|x-api-key|access_token|refresh_token|id_token|auth_token|client_secret|private_key|secret_key|password|passwd|token|secret)\s*([=:])\s*([^\s"',;]+)/gi,
      '$1$2[REDACTED]'
    );
  return maxLen > 0 ? text.slice(0, maxLen) : text;
}
