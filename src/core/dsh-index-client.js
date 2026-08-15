import { createReportDraft, requireConfirmation } from './consent.js'
import { fail } from './errors.js'

function queryString(params) {
  const entries = Object.entries(params).filter(([, value]) => value !== undefined && value !== '')
  return new URLSearchParams(entries).toString()
}

export class DshIndexClient {
  constructor({ baseUrl = 'https://dshindex.dev/api/marketplace/v1', fetch, token } = {}) {
    if (typeof fetch !== 'function') fail('fetch-unavailable', 'A fetch implementation is required.')
    this.baseUrl = baseUrl.replace(/\/$/u, '')
    this.fetch = fetch
    this.token = token
  }

  async request(path, options = {}) {
    const headers = { accept: 'application/json', ...options.headers }
    if (this.token) headers.authorization = `Bearer ${this.token}`
    const response = await this.fetch(`${this.baseUrl}${path}`, { ...options, headers })
    if (!response.ok) fail('dsh-index-request-failed', `DSH Index request failed with ${response.status}.`)
    return response.json()
  }

  listPlugins({ query, tag, cursor } = {}) {
    const queryPart = queryString({ q: query, tag, cursor })
    return this.request(`/plugins${queryPart ? `?${queryPart}` : ''}`)
  }

  getSummary() {
    return this.request('/summary')
  }

  getPlugin(sourceId) {
    if (typeof sourceId !== 'string' || sourceId.trim() === '') fail('invalid-source-id', 'A plugin source id is required.')
    return this.request(`/plugins/${encodeURIComponent(sourceId)}`)
  }

  submitReport(input) {
    const draft = createReportDraft(input)
    requireConfirmation(input.shareConsent, 'Sharing a community report')
    return this.request('/reports', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(draft),
    })
  }

  createIssueDraft(input) {
    return this.request('/issues/drafts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    })
  }

  trackIssue(input) {
    requireConfirmation(input.shareConsent, 'Sharing an issue reference')
    return this.request('/issues', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    })
  }

  listIssues(repository) {
    if (typeof repository !== 'string' || repository.trim() === '') fail('invalid-repository', 'A repository is required.')
    return this.request(`/issues?${queryString({ repository })}`)
  }
}
