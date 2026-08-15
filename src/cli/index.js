import { DshIndexClient } from '../core/dsh-index-client.js'
import { MarketplaceError, fail } from '../core/errors.js'
import { prepareInstall } from '../core/install.js'
import { createGitHubIssues } from '../providers/github.js'
import { createGiteeIssues } from '../providers/gitee.js'

function option(args, name) {
  const index = args.indexOf(name)
  return index === -1 ? undefined : args[index + 1]
}

function output(write, value) {
  write(JSON.stringify(value, null, 2))
}

function runtime({ env, fetch }) {
  return {
    index: new DshIndexClient({ baseUrl: env.DSH_INDEX_API_URL, token: env.DSH_INDEX_TOKEN, fetch }),
    github: () => createGitHubIssues({ fetch, token: env.GITHUB_TOKEN }),
    gitee: () => createGiteeIssues({ fetch, token: env.GITEE_TOKEN }),
  }
}

function issueProvider(run, provider) {
  if (provider === 'github') return run.github()
  if (provider === 'gitee') return run.gitee()
  fail('unsupported-provider', 'Provider must be github or gitee.')
}

export async function run(args, { env = process.env, fetch = globalThis.fetch, stdout = console.log, stderr = console.error } = {}) {
  try {
    const [group, action, ...rest] = args
    const services = runtime({ env, fetch })
    if (group === 'doctor') {
      output(stdout, { apiUrl: env.DSH_INDEX_API_URL ?? 'https://dshindex.dev/api/marketplace/v1', hasDshIndexToken: Boolean(env.DSH_INDEX_TOKEN), hasGitHubToken: Boolean(env.GITHUB_TOKEN), hasGiteeToken: Boolean(env.GITEE_TOKEN) })
      return 0
    }
    if (group === 'plugins' && action === 'list') {
      output(stdout, await services.index.listPlugins({ query: option(rest, '--query'), tag: option(rest, '--tag'), cursor: option(rest, '--cursor') }))
      return 0
    }
    if (group === 'plugins' && action === 'summary') {
      output(stdout, await services.index.getSummary())
      return 0
    }
    if (group === 'plugins' && action === 'show') {
      output(stdout, await services.index.getPlugin(rest[0]))
      return 0
    }
    if (group === 'install' && action === 'prepare') {
      output(stdout, prepareInstall(await services.index.getPlugin(rest[0]), option(rest, '--profile')))
      return 0
    }
    if (group === 'issue' && action === 'draft') {
      const provider = issueProvider(services, rest[0])
      output(stdout, provider.draft({ repository: rest[1], title: option(rest, '--title'), body: option(rest, '--body') }))
      return 0
    }
    if (group === 'issue' && action === 'submit') {
      const provider = issueProvider(services, rest[0])
      const draft = provider.draft({ repository: rest[1], title: option(rest, '--title'), body: option(rest, '--body') })
      const submitted = await provider.submit(draft, rest.includes('--confirm'))
      const tracked = rest.includes('--share-index')
        ? await services.index.trackIssue({
          provider: rest[0], repository: rest[1], number: submitted.number, url: submitted.url, state: submitted.state, shareConsent: true,
        })
        : undefined
      output(stdout, { ...submitted, ...(tracked ? { marketplaceTracking: tracked } : {}) })
      return 0
    }
    if (group === 'issue' && action === 'watch') {
      const provider = issueProvider(services, rest[0])
      output(stdout, await provider.watch({ repository: rest[1], number: Number(rest[2]), etag: option(rest, '--etag') }))
      return 0
    }
    if (group === 'report' && ['score', 'faq', 'pitfall'].includes(action)) {
      const text = action === 'score' ? option(rest, '--score') : option(rest, '--text')
      output(stdout, await services.index.submitReport({ kind: action, repository: rest[0], text, shareConsent: rest.includes('--share') }))
      return 0
    }
    if (group === 'issue' && action === 'list') {
      output(stdout, await services.index.listIssues(rest[0]))
      return 0
    }
    fail('usage', 'Usage: dsh-index doctor | plugins list/summary/show | install prepare | issue draft/submit/watch/list | report score/faq/pitfall')
  } catch (error) {
    stderr(error instanceof MarketplaceError ? `${error.code}: ${error.message}` : String(error))
    return 1
  }
}
