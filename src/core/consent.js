import { fail } from './errors.js'

export function requireConfirmation(value, action) {
  if (value !== true) fail('confirmation-required', `${action} needs explicit confirmation.`)
}

export function shouldOfferFeedback({ attributable, promptMode, now, deferredUntil }) {
  return attributable === true
    && promptMode !== 'never'
    && (deferredUntil === undefined || deferredUntil <= now)
}

export function createReportDraft({ kind, repository, text }) {
  if (!['score', 'faq', 'pitfall'].includes(kind)) fail('invalid-report-kind', 'Report kind must be score, faq, or pitfall.')
  if (typeof repository !== 'string' || repository.trim() === '') fail('invalid-repository', 'Repository is required.')
  if (typeof text !== 'string' || text.trim() === '') fail('invalid-report-text', 'Report text is required.')
  return { kind, repository, text, visibility: 'private-draft' }
}
