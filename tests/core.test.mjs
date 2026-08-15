import assert from 'node:assert/strict'
import test from 'node:test'
import { createReportDraft, requireConfirmation, shouldOfferFeedback } from '../src/core/consent.js'
import { DshIndexClient } from '../src/core/dsh-index-client.js'
import { MarketplaceError, fail } from '../src/core/errors.js'
import { prepareInstall } from '../src/core/install.js'
import { createIssueDraft } from '../src/core/issues.js'
import { redact } from '../src/core/redact.js'
import { fetchSequence, record, response } from './helpers.mjs'

function error(code, fn) {
  assert.throws(fn, (value) => value instanceof MarketplaceError && value.code === code)
}

test('errors retain their code and message', () => {
  const value = new MarketplaceError('example', 'Example message')
  assert.equal(value.name, 'MarketplaceError')
  assert.equal(value.code, 'example')
  error('failed', () => fail('failed', 'Failed.'))
})

test('feedback policy only offers attributable, non-deferred feedback', () => {
  assert.equal(shouldOfferFeedback({ attributable: true, promptMode: 'ask', now: 10 }), true)
  assert.equal(shouldOfferFeedback({ attributable: false, promptMode: 'ask', now: 10 }), false)
  assert.equal(shouldOfferFeedback({ attributable: true, promptMode: 'never', now: 10 }), false)
  assert.equal(shouldOfferFeedback({ attributable: true, promptMode: 'ask', now: 10, deferredUntil: 11 }), false)
  assert.equal(shouldOfferFeedback({ attributable: true, promptMode: 'ask', now: 10, deferredUntil: 10 }), true)
})

test('reports stay private drafts and require valid content and consent', () => {
  assert.deepEqual(createReportDraft({ kind: 'faq', repository: 'owner/repo', text: 'Answer' }), {
    kind: 'faq', repository: 'owner/repo', text: 'Answer', visibility: 'private-draft',
  })
  error('invalid-report-kind', () => createReportDraft({ kind: 'other', repository: 'owner/repo', text: 'x' }))
  error('invalid-repository', () => createReportDraft({ kind: 'faq', repository: '', text: 'x' }))
  error('invalid-report-text', () => createReportDraft({ kind: 'faq', repository: 'owner/repo', text: '' }))
  assert.equal(requireConfirmation(true, 'Share'), undefined)
  error('confirmation-required', () => requireConfirmation(false, 'Share'))
})

test('redaction removes common secret shapes', () => {
  assert.equal(redact('ghp_abcdefgh and token: keep-me api-key=other password=hidden'), '[REDACTED] and [REDACTED] [REDACTED] [REDACTED]')
  assert.equal(redact(undefined), 'undefined')
})

test('issue drafts validate provider and redact body', () => {
  assert.deepEqual(createIssueDraft({ provider: 'github', repository: 'owner/repo', title: 'Bug', body: 'token: private' }), {
    provider: 'github', repository: 'owner/repo', title: 'Bug', body: '[REDACTED]', state: 'draft',
  })
  error('unsupported-provider', () => createIssueDraft({ provider: 'other', repository: 'owner/repo', title: 'Bug', body: 'Body' }))
  error('invalid-repository', () => createIssueDraft({ provider: 'github', repository: 'not-a-repo', title: 'Bug', body: 'Body' }))
  error('invalid-title', () => createIssueDraft({ provider: 'github', repository: 'owner/repo', title: '', body: 'Body' }))
  error('invalid-issue-body', () => createIssueDraft({ provider: 'github', repository: 'owner/repo', title: 'Bug', body: '' }))
})

test('install preparation emits only an exact supported command', () => {
  assert.deepEqual(prepareInstall(record(), 'web'), {
    profile: 'web', repository: 'owner/plugin', packageName: '@scope/plugin', version: '1.2.3', command: 'dsh',
    args: ['plugin', '--profile', 'web', 'add', '@scope/plugin@1.2.3'],
  })
  error('not-installable', () => prepareInstall(record({ state: 'discovered' })))
  error('unsupported-profile', () => prepareInstall(record(), 'desktop'))
  error('profile-not-supported', () => prepareInstall({ ...record(), installation: { ...record().installation, profiles: ['web'] } }, 'headless'))
  error('invalid-package', () => prepareInstall({ ...record(), installation: { ...record().installation, packageName: '' } }))
  error('invalid-version', () => prepareInstall({ ...record(), installation: { ...record().installation, version: '' } }))
})

test('DSH Index client validates, queries, authenticates, and submits only after consent', async () => {
  error('fetch-unavailable', () => new DshIndexClient())
  const sequence = fetchSequence(
    response(200, { entries: [] }),
    response(200, { summary: { total: 1 } }),
    response(200, { sourceId: 'owner/repo' }),
    response(200, { accepted: true }),
    response(200, { provider: 'github', state: 'draft' }),
    response(200, { accepted: true }),
    response(200, { issues: [] }),
    response(503),
  )
  const client = new DshIndexClient({ baseUrl: 'https://index.test/', fetch: sequence.fetch, token: 'index-token' })
  assert.deepEqual(await client.listPlugins({ query: 'git tools', tag: 'workflow', cursor: 'next' }), { entries: [] })
  assert.equal(sequence.calls[0].url, 'https://index.test/plugins?q=git+tools&tag=workflow&cursor=next')
  assert.equal(sequence.calls[0].options.headers.authorization, 'Bearer index-token')
  assert.deepEqual(await client.getSummary(), { summary: { total: 1 } })
  assert.equal(sequence.calls[1].url, 'https://index.test/summary')
  assert.deepEqual(await client.getPlugin('owner/repo'), { sourceId: 'owner/repo' })
  assert.deepEqual(await client.submitReport({ kind: 'score', repository: 'owner/repo', text: '5', shareConsent: true }), { accepted: true })
  assert.equal(sequence.calls[3].options.method, 'POST')
  assert.deepEqual(await client.createIssueDraft({ provider: 'github', repository: 'owner/repo', title: 'Bug', body: 'Body' }), { provider: 'github', state: 'draft' })
  assert.deepEqual(await client.trackIssue({ provider: 'github', repository: 'owner/repo', number: 4, url: 'https://github.com/owner/repo/issues/4', state: 'open', shareConsent: true }), { accepted: true })
  assert.deepEqual(await client.listIssues('owner/repo'), { issues: [] })
  error('invalid-source-id', () => client.getPlugin(''))
  error('invalid-repository', () => client.listIssues(''))
  error('confirmation-required', () => client.submitReport({ kind: 'score', repository: 'owner/repo', text: '5', shareConsent: false }))
  error('confirmation-required', () => client.trackIssue({ shareConsent: false }))
  await assert.rejects(() => client.listPlugins({}), (value) => value.code === 'dsh-index-request-failed')
})

test('DSH Index client omits empty query data and optional authorization', async () => {
  const sequence = fetchSequence(response(200, { ok: true }), response(200, { total: 1 }))
  const client = new DshIndexClient({ fetch: sequence.fetch })
  assert.deepEqual(await client.listPlugins({ query: '', tag: undefined }), { ok: true })
  assert.equal(sequence.calls[0].url, 'https://dshindex.dev/api/marketplace/v1/plugins')
  assert.equal(sequence.calls[0].options.headers.authorization, undefined)
  assert.deepEqual(await client.getSummary(), { total: 1 })
})
