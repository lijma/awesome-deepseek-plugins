import { createReportDraft } from '../core/consent.js'
import { DshIndexClient } from '../core/dsh-index-client.js'
import { prepareInstall } from '../core/install.js'
import { createIssueDraft } from '../core/issues.js'

export const name = 'dsh-plugin-marketplace'
export const inject = ['tools']

const jsonOutput = {
  schema: { type: 'object', additionalProperties: true },
  render(_args, value) {
    return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
  },
}

function clientFor(config) {
  return new DshIndexClient({
    baseUrl: config.apiUrl,
    fetch: config.fetch ?? globalThis.fetch,
    token: process.env[config.tokenEnv ?? 'DSH_INDEX_TOKEN'],
  })
}

export function createTools(config = {}) {
  const client = clientFor(config)
  return [
    {
      name: 'dsh_plugins_search',
      description: 'Search public DSH Index discovery records by text, tag, or cursor. Do not use this tool to count all plugins or paginate for a total: call dsh_plugins_summary instead. Results are source-linked candidates, not security or compatibility endorsements.',
      parameters: { type: 'object', properties: { query: { type: 'string' }, tag: { type: 'string' }, cursor: { type: 'string' } } },
      output: jsonOutput,
      async execute(args) { return client.listPlugins(args) },
    },
    {
      name: 'dsh_plugins_summary',
      description: 'Use this tool first when the user asks how many DSH plugins or Marketplace sources exist. It returns the current DSH Index repository total and snapshot summary without any pagination.',
      parameters: { type: 'object', properties: {} },
      output: jsonOutput,
      async execute() { return client.getSummary() },
    },
    {
      name: 'dsh_plugin_install_prepare',
      description: 'Prepare an exact DSH plugin install command for a verified install descriptor. This tool never installs software.',
      parameters: { type: 'object', properties: { sourceId: { type: 'string' }, profile: { type: 'string' } }, required: ['sourceId'] },
      output: jsonOutput,
      async execute(args) { return prepareInstall(await client.getPlugin(args.sourceId), args.profile) },
    },
    {
      name: 'dsh_plugin_issue_draft',
      description: 'Create a redacted issue draft. A user must review and confirm before any GitHub or Gitee issue is sent.',
      parameters: { type: 'object', properties: { provider: { type: 'string' }, repository: { type: 'string' }, title: { type: 'string' }, body: { type: 'string' } }, required: ['provider', 'repository', 'title', 'body'] },
      output: jsonOutput,
      async execute(args) {
        const draft = createIssueDraft(args)
        return client.createIssueDraft(draft)
      },
    },
    {
      name: 'dsh_plugin_report_draft',
      description: 'Create a private community report draft. It is not shared with DSH Index until the user consents.',
      parameters: { type: 'object', properties: { kind: { type: 'string' }, repository: { type: 'string' }, text: { type: 'string' } }, required: ['kind', 'repository', 'text'] },
      output: jsonOutput,
      async execute(args) { return createReportDraft(args) },
    },
    {
      name: 'dsh_plugin_issue_status',
      description: 'Read publicly shared issue references and their latest recorded state for a DSH plugin source.',
      parameters: { type: 'object', properties: { repository: { type: 'string' } }, required: ['repository'] },
      output: jsonOutput,
      async execute(args) { return client.listIssues(args.repository) },
    },
  ]
}

export function apply(ctx, config = {}) {
  for (const tool of createTools(config)) {
    ctx.tools.register(tool)
  }
}
