export class MarketplaceError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'MarketplaceError'
    this.code = code
  }
}

export function fail(code, message) {
  throw new MarketplaceError(code, message)
}
