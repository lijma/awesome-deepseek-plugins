import assert from 'node:assert/strict'
import test from 'node:test'
import { MarketplaceError } from '../src/core/errors.js'
import { createGiteeIssues } from '../src/providers/gitee.js'
import { createGitHubIssues } from '../src/providers/github.js'
import { fetchSequence, response } from './helpers.mjs'

function error(code, fn) {
  assert.throws(fn, (value) => value instanceof MarketplaceError && value.code === code)
}

for (const [provider, create, tokenName, apiBase] of [
  ['GitHub', createGitHubIssues, 'github-token', 'https://api.github.com/repos/owner/repo/issues'],
  ['Gitee', createGiteeIssues, 'gitee-token', 'https://gitee.com/api/v5/repos/owner/repo/issues'],
]) {
  test(`${provider} provider validates credentials and drafts`, () => {
    error('fetch-unavailable', () => create({ token: tokenName }))
    error(`${provider.toLowerCase()}-token-required`, () => create({ fetch() {} }))
    error(`${provider.toLowerCase()}-token-required`, () => create({ fetch() {}, token: '' }))
    const { fetch } = fetchSequence()
    const adapter = create({ fetch, token: tokenName })
    assert.deepEqual(adapter.draft({ repository: 'owner/repo', title: 'Bug', body: 'password=private' }), {
      provider: provider.toLowerCase(), repository: 'owner/repo', title: 'Bug', body: '[REDACTED]', state: 'draft',
    })
  })

  test(`${provider} provider submits only with confirmation and watches issue state`, async () => {
    const sequence = fetchSequence(
      response(201, { number: 9, state: 'open', html_url: 'https://issue.test/9' }),
      response(304),
      response(200, { state: 'closed', closed_at: '2026-08-16', html_url: 'https://issue.test/9' }, { etag: 'new-etag' }),
      response(200, { state: 'open', html_url: 'https://issue.test/9' }),
      response(500),
      response(500),
    )
    const adapter = create({ fetch: sequence.fetch, token: tokenName })
    const draft = adapter.draft({ repository: 'owner/repo', title: 'Bug', body: 'Body' })
    await assert.rejects(() => adapter.submit(draft, false), (value) => value.code === 'confirmation-required')
    assert.deepEqual(await adapter.submit(draft, true), { provider: provider.toLowerCase(), repository: 'owner/repo', number: 9, state: 'open', url: 'https://issue.test/9' })
    assert.match(sequence.calls[0].url, new RegExp(`^${apiBase.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}`))
    assert.equal(sequence.calls[0].options.method, 'POST')
    assert.deepEqual(await adapter.watch({ repository: 'owner/repo', number: 9, etag: 'old-etag' }), { changed: false, etag: 'old-etag' })
    assert.deepEqual(await adapter.watch({ repository: 'owner/repo', number: 9 }), { changed: true, etag: 'new-etag', state: 'closed', closedAt: '2026-08-16', url: 'https://issue.test/9' })
    assert.deepEqual(await adapter.watch({ repository: 'owner/repo', number: 9 }), { changed: true, etag: undefined, state: 'open', closedAt: undefined, url: 'https://issue.test/9' })
    await assert.rejects(() => adapter.submit(draft, true), (value) => value.code === `${provider.toLowerCase()}-issue-submit-failed`)
    await assert.rejects(() => adapter.watch({ repository: 'owner/repo', number: 9 }), (value) => value.code === `${provider.toLowerCase()}-issue-watch-failed`)
    await assert.rejects(() => adapter.watch({ repository: 'not-a-repository', number: 9 }), (value) => value.code === 'invalid-repository')
  })
}
