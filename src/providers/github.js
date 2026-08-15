import { requireConfirmation } from '../core/consent.js'
import { fail } from '../core/errors.js'
import { createIssueDraft } from '../core/issues.js'

function issueUrl(repository, number = '') {
  if (!/^[^/\s]+\/[^/\s]+$/u.test(repository)) fail('invalid-repository', 'Repository must use owner/name.')
  return `https://api.github.com/repos/${repository}/issues${number === '' ? '' : `/${number}`}`
}

export function createGitHubIssues({ fetch, token } = {}) {
  if (typeof fetch !== 'function') fail('fetch-unavailable', 'A fetch implementation is required.')
  if (typeof token !== 'string' || token === '') fail('github-token-required', 'GitHub issue actions need a user credential.')
  const headers = {
    accept: 'application/vnd.github+json',
    authorization: `Bearer ${token}`,
    'x-github-api-version': '2026-03-10',
  }
  return {
    draft({ repository, title, body }) {
      return createIssueDraft({ provider: 'github', repository, title, body })
    },
    async submit(draft, confirmed) {
      requireConfirmation(confirmed, 'Submitting a GitHub issue')
      const response = await fetch(issueUrl(draft.repository), {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ title: draft.title, body: draft.body }),
      })
      if (!response.ok) fail('github-issue-submit-failed', `GitHub issue creation failed with ${response.status}.`)
      const issue = await response.json()
      return { provider: 'github', repository: draft.repository, number: issue.number, state: issue.state, url: issue.html_url }
    },
    async watch({ repository, number, etag }) {
      const response = await fetch(issueUrl(repository, number), { headers: { ...headers, ...(etag ? { 'if-none-match': etag } : {}) } })
      if (response.status === 304) return { changed: false, etag }
      if (!response.ok) fail('github-issue-watch-failed', `GitHub issue lookup failed with ${response.status}.`)
      const issue = await response.json()
      return { changed: true, etag: response.headers.get('etag') ?? undefined, state: issue.state, closedAt: issue.closed_at ?? undefined, url: issue.html_url }
    },
  }
}
