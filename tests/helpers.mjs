export function response(status = 200, body = {}, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get(name) { return headers[name.toLowerCase()] ?? null } },
    async json() { return body },
  }
}

export function fetchSequence(...items) {
  const calls = []
  return {
    calls,
    async fetch(url, options = {}) {
      calls.push({ url, options })
      const next = items.shift()
      if (!next) throw new Error('Unexpected fetch call.')
      return typeof next === 'function' ? next(url, options) : next
    },
  }
}

export function record({ state = 'installable' } = {}) {
  return {
    repository: 'owner/plugin',
    installation: {
      state,
      profiles: ['web', 'headless'],
      packageName: '@scope/plugin',
      version: '1.2.3',
    },
  }
}
