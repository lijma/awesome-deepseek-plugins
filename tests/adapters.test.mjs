import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'
import { run } from '../src/cli/index.js'
import { MarketplaceInstalledNotice, apply as applyClient, createMarketplaceInputBridge, createMarketplaceSidebarAction, init as initClient, inject, writeMarketplaceInstallPrompt } from '../src/client/index.js'
import { apply as applyHost, createTools, inject as hostInject, name } from '../src/host/index.js'
import { fetchSequence, record, response } from './helpers.mjs'

test('client contributes through supported Marketplace settings and sidebar slots', () => {
  assert.deepEqual(inject, ['slots'])
  assert.match(MarketplaceInstalledNotice(), /Marketplace/u)
  assert.equal(applyClient({}), undefined)
  const calls = []
  applyClient({ slots: { inject(slot, callback) { calls.push(slot); callback() }, register(...args) { calls.push(args) } } })
  assert.equal(calls[0], 'settings.plugins.tab')
  assert.equal(calls[1][0].name, 'settings.plugins.tab')
  assert.equal(calls[1][0].label, 'Marketplace')
  assert.equal(calls[2], 'sidebar.footer.action')
  assert.equal(calls[3][0].name, 'sidebar.footer.action')
  assert.equal(calls[4], 'conversation.input.dock')
  assert.equal(calls[5][0].name, 'conversation.input.dock')
  const fallback = []
  applyClient({ slots: { register(...args) { fallback.push(args) } } }, { apiUrl: '' })
  assert.equal(fallback.length, 3)
  applyClient({ slots: { register() {} } }, { apiUrl: 'https://index.test/api' })
})

test('built client bundle registers the DSH ModuleLoader handoff', async () => {
  const source = await readFile(new URL('../dist/client/index.js', import.meta.url), 'utf8')
  let handoff
  const sandbox = { __ModuleLoader__: { load(value) { handoff = value } } }
  sandbox.globalThis = sandbox
  vm.runInNewContext(source, sandbox)
  assert.equal(handoff.id, '@dshindex/dsh-plugin-marketplace')
  const plugin = handoff.factory(() => undefined)
  assert.deepEqual(Array.from(plugin.inject), ['slots'])
  assert.equal(typeof plugin.apply, 'function')
})

function reactHarness() {
  const state = []
  const effects = []
  const cleanups = []
  const effectDeps = []
  let cursor = 0
  let effectCursor = 0
  const react = {
    Fragment: 'fragment',
    createElement(type, props, ...children) { return { type, props: props ?? {}, children } },
    useState(initial) {
      const slot = cursor++
      if (!(slot in state)) state[slot] = initial
      return [state[slot], (value) => { state[slot] = typeof value === 'function' ? value(state[slot]) : value }]
    },
    useEffect(effect, deps) {
      const slot = effectCursor++
      const previous = effectDeps[slot]
      const changed = !previous || !deps || deps.length !== previous.length || deps.some((value, index) => value !== previous[index])
      effectDeps[slot] = deps
      if (changed) effects.push(effect)
    },
  }
  return {
    react,
    render(Component, props) { cursor = 0; effectCursor = 0; effects.length = 0; return Component(props) },
    async commit() {
      for (const effect of effects) {
        const cleanup = await effect()
        if (typeof cleanup === 'function') cleanups.push(cleanup)
      }
    },
    cleanup() { while (cleanups.length) cleanups.pop()() },
  }
}

function find(tree, predicate) {
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = find(child, predicate)
      if (found) return found
    }
    return undefined
  }
  if (!tree || typeof tree !== 'object') return undefined
  if (predicate(tree)) return tree
  for (const child of tree.children ?? []) {
    const found = find(child, predicate)
    if (found) return found
  }
  return undefined
}

async function settleClientEffects() {
  await new Promise((resolve) => setTimeout(resolve, 0))
  await new Promise((resolve) => setTimeout(resolve, 0))
}

test('Marketplace sidebar action renders a supported interactive browser window', async () => {
  assert.equal(createMarketplaceSidebarAction()(), MarketplaceInstalledNotice())
  assert.equal(createMarketplaceInputBridge()(), null)
  assert.equal(writeMarketplaceInstallPrompt('https://example.test/repo'), false)
  const harness = reactHarness()
  const primitives = {
    IconCordisPluginOutline14: () => null,
    IconCloseOutline16: () => null,
    IconSearchOutline16: () => null,
    IconRightUpOutline16: () => null,
    IconSendOutline16: () => null,
  }
  initClient((id) => id === 'react' ? harness.react : primitives)
  const written = []
  const Bridge = createMarketplaceInputBridge()
  harness.render(Bridge, { input: { draft: 'Keep this note' }, inputActions: { setDraft(value) { written.push(value) } } })
  await harness.commit()
  const originalFetch = globalThis.fetch
  const responses = [
    { ok: true, json: async () => ({ summary: { total: 995 } }) },
    { ok: true, json: async () => ({ entries: [
      { sourceId: 'owner/repo', repository: 'owner/repo', description: 'Flow', state: 'discovered', repositoryUrl: 'https://example.test/repo' },
      { sourceId: 'owner/installable', repository: 'owner/installable', state: 'installable', repositoryUrl: 'https://example.test/installable' },
    ] }) },
    { ok: true, json: async () => ({}) },
    { ok: true, json: async () => ({ entries: [
      { sourceId: 'owner/repo', repository: 'owner/repo', description: 'Flow', state: 'discovered', repositoryUrl: 'https://example.test/repo' },
    ] }) },
    { ok: false, status: 503 },
    () => Promise.reject({ name: 'AbortError' }),
    { ok: true, json: async () => ({}) },
    { ok: true, json: async () => ({}) },
    { ok: false, status: 503 },
    { ok: true, json: async () => ({ entries: [] }) },
  ]
  globalThis.fetch = async () => {
    const next = responses.shift() ?? { ok: true, json: async () => ({ entries: [] }) }
    return typeof next === 'function' ? next() : next
  }
  try {
    const Action = createMarketplaceSidebarAction('https://index.test/api/')
    let tree = harness.render(Action, { wide: true })
    await harness.commit()
    const trigger = find(tree, (node) => node.type === 'button' && node.props['aria-haspopup'] === 'dialog')
    assert.equal(trigger.props.children, undefined)
    trigger.props.onClick()
    tree = harness.render(Action, { wide: true })
    await harness.commit()
    await settleClientEffects()
    tree = harness.render(Action, { wide: false })
    const dialog = find(tree, (node) => node.type === 'div' && node.props.role === 'dialog')
    assert.ok(dialog)
    assert.ok(find(tree, (node) => node.type === 'p' && node.children.join('').includes('995 sources indexed')))
    const install = find(tree, (node) => node.type === 'button' && node.children.flat().includes('Install'))
    install.props.onClick()
    assert.deepEqual(written, ['Keep this note\nInstall plugin https://example.test/repo'])
    harness.cleanup()
    tree = harness.render(Action, { wide: true })
    assert.equal(find(tree, (node) => node.props?.role === 'dialog'), undefined)
    trigger.props.onClick()
    tree = harness.render(Action, { wide: true })
    await harness.commit()
    await settleClientEffects()
    tree = harness.render(Action, { wide: false })
    const search = find(tree, (node) => node.type === 'input')
    find(tree, (node) => node.type === 'button' && node.children.flat().includes('Install')).props.onClick()
    tree = harness.render(Action, { wide: true })
    assert.ok(find(tree, (node) => node.type === 'p' && node.props.role === 'alert'))
    search.props.onChange({ target: { value: 'flow' } })
    tree = harness.render(Action, { wide: true })
    await harness.commit()
    await settleClientEffects()
    tree = harness.render(Action, { wide: true })
    assert.ok(find(tree, (node) => node.type === 'p' && node.props.role === 'alert'))
    search.props.onChange({ target: { value: 'abort' } })
    tree = harness.render(Action, { wide: true })
    await harness.commit()
    await settleClientEffects()
    const close = find(tree, (node) => node.type === 'button' && node.props['aria-label'] === 'Close Marketplace')
    close.props.onClick()
    tree = harness.render(Action, { wide: true })
    assert.equal(find(tree, (node) => node.props?.role === 'dialog'), undefined)
    trigger.props.onClick()
    tree = harness.render(Action, { wide: true })
    await harness.commit()
    await settleClientEffects()
    tree = harness.render(Action, { wide: true })
    assert.match(JSON.stringify(tree), /No sources matched this search\./u)
    const overlay = find(tree, (node) => node.props?.role === 'dialog')
    overlay.props.onClick({ target: overlay, currentTarget: overlay })
    tree = harness.render(Action, { wide: true })
    trigger.props.onClick()
    tree = harness.render(Action, { wide: true })
    await harness.commit()
    await settleClientEffects()
    harness.render(Bridge, { input: { draft: '' }, inputActions: { setDraft(value) { written.push(value) } } })
    await harness.commit()
    assert.equal(writeMarketplaceInstallPrompt('https://example.test/empty'), true)
    assert.deepEqual(written.at(-1), 'Install plugin https://example.test/empty')
    harness.cleanup()
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('host tools search, prepare, draft and keep all writes as drafts', async () => {
  const sequence = fetchSequence(
    response(200, { entries: ['one'] }),
    response(200, { summary: { total: 1 } }),
    response(200, record()),
    response(200, { provider: 'gitee', repository: 'owner/repo', title: 'Failure', body: '[REDACTED]', state: 'draft' }),
    response(200, { issues: [] }),
  )
  const tools = createTools({ apiUrl: 'https://index.test/api', fetch: sequence.fetch, tokenEnv: 'MISSING_MARKETPLACE_TOKEN' })
  assert.equal(tools.length, 6)
  assert.match(tools[0].description, /dsh_plugins_summary/u)
  assert.match(tools[1].description, /how many DSH plugins/u)
  assert.deepEqual(tools[0].output.render({}, { enabled: true }), [{ type: 'text', text: '{\n  "enabled": true\n}' }])
  assert.deepEqual(await tools[0].execute({ query: 'flow' }), { entries: ['one'] })
  assert.equal(sequence.calls[0].url, 'https://index.test/api/plugins?q=flow')
  assert.deepEqual(await tools[1].execute({}), { summary: { total: 1 } })
  assert.equal(sequence.calls[1].url, 'https://index.test/api/summary')
  assert.deepEqual(await tools[2].execute({ sourceId: 'owner/plugin', profile: 'headless' }), {
    profile: 'headless', repository: 'owner/plugin', packageName: '@scope/plugin', version: '1.2.3', command: 'dsh',
    args: ['plugin', '--profile', 'headless', 'add', '@scope/plugin@1.2.3'],
  })
  assert.deepEqual(await tools[3].execute({ provider: 'gitee', repository: 'owner/repo', title: 'Failure', body: 'token: hidden' }), {
    provider: 'gitee', repository: 'owner/repo', title: 'Failure', body: '[REDACTED]', state: 'draft',
  })
  assert.deepEqual(await tools[4].execute({ kind: 'pitfall', repository: 'owner/repo', text: 'Needs review' }), {
    kind: 'pitfall', repository: 'owner/repo', text: 'Needs review', visibility: 'private-draft',
  })
  assert.deepEqual(await tools[5].execute({ repository: 'owner/repo' }), { issues: [] })
})

test('host defaults use the platform fetch and default credential environment name', () => {
  const tools = createTools()
  assert.equal(tools[0].name, 'dsh_plugins_search')
})

test('host registers tools through the Cordis tool registry', () => {
  assert.equal(name, 'dsh-plugin-marketplace')
  assert.deepEqual(hostInject, ['tools'])
  const registered = []
  applyHost({
    tools: { register(tool) { registered.push(tool.name) } },
  }, { fetch: async () => response() })
  assert.equal(registered.length, 6)
})

async function cli(args, fetch, env = {}) {
  const stdout = []
  const stderr = []
  const code = await run(args, { fetch, env, stdout(value) { stdout.push(value) }, stderr(value) { stderr.push(value) } })
  return { code, stdout: stdout.map((value) => JSON.parse(value)), stderr }
}

test('CLI doctor declares credential presence without exposing their values', async () => {
  const result = await cli(['doctor'], async () => response(), {
    DSH_INDEX_API_URL: 'https://api.test', DSH_INDEX_TOKEN: 'secret-index', GITHUB_TOKEN: 'secret-github', GITEE_TOKEN: 'secret-gitee',
  })
  assert.equal(result.code, 0)
  assert.deepEqual(result.stdout[0], { apiUrl: 'https://api.test', hasDshIndexToken: true, hasGitHubToken: true, hasGiteeToken: true })
  assert.equal(JSON.stringify(result.stdout).includes('secret'), false)
  const defaultApi = await cli(['doctor'], async () => response(), {})
  assert.equal(defaultApi.stdout[0].apiUrl, 'https://dshindex.dev/api/marketplace/v1')
})

test('CLI handles public data, install preparation, reports, and malformed input', async () => {
  const sequence = fetchSequence(
    response(200, { entries: [] }),
    response(200, { summary: { total: 1 } }),
    response(200, record()),
    response(200, record()),
    response(200, { accepted: true }),
    response(200, { accepted: true }),
    response(200, { accepted: true }),
  )
  const env = { DSH_INDEX_API_URL: 'https://index.test', DSH_INDEX_TOKEN: 'index-token' }
  assert.equal((await cli(['plugins', 'list', '--query', 'git', '--tag', 'workflow', '--cursor', 'x'], sequence.fetch, env)).code, 0)
  assert.equal((await cli(['plugins', 'summary'], sequence.fetch, env)).stdout[0].summary.total, 1)
  assert.equal((await cli(['plugins', 'show', 'owner/repo'], sequence.fetch, env)).stdout[0].repository, 'owner/plugin')
  assert.equal((await cli(['install', 'prepare', 'owner/repo', '--profile', 'web'], sequence.fetch, env)).stdout[0].command, 'dsh')
  assert.equal((await cli(['report', 'score', 'owner/repo', '--score', '5', '--share'], sequence.fetch, env)).stdout[0].accepted, true)
  assert.equal((await cli(['report', 'faq', 'owner/repo', '--text', 'Answer', '--share'], sequence.fetch, env)).code, 0)
  assert.equal((await cli(['report', 'pitfall', 'owner/repo', '--text', 'Avoid this', '--share'], sequence.fetch, env)).code, 0)
  const invalid = await cli(['unknown'], sequence.fetch, env)
  assert.equal(invalid.code, 1)
  assert.match(invalid.stderr[0], /^usage:/u)
  const unsupported = await cli(['issue', 'draft', 'other', 'owner/repo', '--title', 'Bug', '--body', 'Body'], sequence.fetch, env)
  assert.equal(unsupported.code, 1)
  assert.match(unsupported.stderr[0], /^unsupported-provider:/u)
})

test('CLI issues require provider credentials, drafts before submit, and watch status', async () => {
  const sequence = fetchSequence(
    response(201, { number: 4, state: 'open', html_url: 'https://issue.test/4' }),
    response(201, { number: 5, state: 'open', html_url: 'https://issue.test/5' }),
    response(202, { accepted: true, status: 'pending' }),
    response(200, { state: 'open', html_url: 'https://issue.test/4' }, { etag: 'tag' }),
    response(200, { issues: [] }),
    response(200, { state: 'closed', closed_at: '2026-08-16', html_url: 'https://issue.test/4' }, { etag: 'new-etag' }),
    response(200, { state: 'open', html_url: 'https://issue.test/4' }),
    response(500),
    response(500),
  )
  const env = { GITHUB_TOKEN: 'token' }
  const draft = await cli(['issue', 'draft', 'github', 'owner/repo', '--title', 'Bug', '--body', 'token: private'], sequence.fetch, env)
  assert.equal(draft.code, 0)
  assert.equal(draft.stdout[0].body, '[REDACTED]')
  const rejected = await cli(['issue', 'submit', 'github', 'owner/repo', '--title', 'Bug', '--body', 'Body'], sequence.fetch, env)
  assert.equal(rejected.code, 1)
  assert.match(rejected.stderr[0], /^confirmation-required:/u)
  const submitted = await cli(['issue', 'submit', 'github', 'owner/repo', '--title', 'Bug', '--body', 'Body', '--confirm'], sequence.fetch, env)
  assert.equal(submitted.stdout[0].number, 4)
  const shared = await cli(['issue', 'submit', 'github', 'owner/repo', '--title', 'Bug', '--body', 'Body', '--confirm', '--share-index'], sequence.fetch, env)
  assert.equal(shared.stdout[0].marketplaceTracking.accepted, true)
  const watched = await cli(['issue', 'watch', 'github', 'owner/repo', '4', '--etag', 'old'], sequence.fetch, env)
  assert.equal(watched.stdout[0].etag, 'tag')
  const listed = await cli(['issue', 'list', 'owner/repo'], sequence.fetch, env)
  assert.deepEqual(listed.stdout[0], { issues: [] })
  const missingToken = await cli(['issue', 'draft', 'gitee', 'owner/repo', '--title', 'Bug', '--body', 'Body'], sequence.fetch, {})
  assert.equal(missingToken.code, 1)
  assert.match(missingToken.stderr[0], /^gitee-token-required:/u)
  const exceptional = await cli(['plugins', 'list'], async () => { throw new Error('network down') })
  assert.equal(exceptional.code, 1)
  assert.equal(exceptional.stderr[0], 'Error: network down')
})
