const SECRET_PATTERNS = [
  /gh[pousr]_[A-Za-z0-9_]{8,}/gu,
  /(?:api[_-]?key|token|password)\s*[:=]\s*[^\s]+/giu,
]

export function redact(text) {
  return SECRET_PATTERNS.reduce((result, pattern) => result.replace(pattern, '[REDACTED]'), String(text))
}
