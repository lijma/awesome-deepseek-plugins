import { fail } from './errors.js'
import { redact } from './redact.js'

const PROVIDERS = new Set(['github', 'gitee'])

export function createIssueDraft({ provider, repository, title, body }) {
  if (!PROVIDERS.has(provider)) fail('unsupported-provider', 'Provider must be github or gitee.')
  if (typeof repository !== 'string' || !/^[^/\s]+\/[^/\s]+$/u.test(repository)) {
    fail('invalid-repository', 'Repository must use owner/name.')
  }
  if (typeof title !== 'string' || title.trim() === '') fail('invalid-title', 'Issue title is required.')
  if (typeof body !== 'string' || body.trim() === '') fail('invalid-issue-body', 'Issue body is required.')
  return { provider, repository, title, body: redact(body), state: 'draft' }
}
