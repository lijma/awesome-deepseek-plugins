import { requireConfirmation } from '../core/consent.js'
import { fail } from '../core/errors.js'
import { createIssueDraft } from '../core/issues.js'

function issueUrl(repository, token, number = '') {
  if (!/^[^/\s]+\/[^/\s]+$/u.test(repository)) fail('invalid-repository', 'Repository must use owner/name.')
  const suffix = number === '' ? '' : `/${number}`
  return `https://gitee.com/api/v5/repos/${repository}/issues${suffix}?access_token=${encodeURIComponent(token)}`
}

export function createGiteeIssues({ fetch, token } = {}) {
  if (typeof fetch !== 'function') fail('fetch-unavailable', 'A fetch implementation is required.')
  if (typeof token !== 'string' || token === '') fail('gitee-token-required', 'Gitee issue actions need a user credential.')
  return {
    draft({ repository, title, body }) {
      return createIssueDraft({ provider: 'gitee', repository, title, body })
    },
    async submit(draft, confirmed) {
      requireConfirmation(confirmed, 'Submitting a Gitee issue')
      const response = await fetch(issueUrl(draft.repository, token), {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ title: draft.title, body: draft.body }),
      })
      if (!response.ok) fail('gitee-issue-submit-failed', `Gitee issue creation failed with ${response.status}.`)
      const issue = await response.json()
      return { provider: 'gitee', repository: draft.repository, number: issue.number, state: issue.state, url: issue.html_url }
    },
    async watch({ repository, number, etag }) {
      const response = await fetch(issueUrl(repository, token, number), { headers: etag ? { 'if-none-match': etag } : {} })
      if (response.status === 304) return { changed: false, etag }
      if (!response.ok) fail('gitee-issue-watch-failed', `Gitee issue lookup failed with ${response.status}.`)
      const issue = await response.json()
      return { changed: true, etag: response.headers.get('etag') ?? undefined, state: issue.state, closedAt: issue.closed_at ?? undefined, url: issue.html_url }
    },
  }
}
