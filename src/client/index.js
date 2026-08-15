const DEFAULT_API_URL = 'https://dshindex.dev/api/marketplace/v1'

let clientRequire
let activeDraftWriter

export const inject = ['slots']

export function init(require) {
  clientRequire = require
}

export function MarketplaceInstalledNotice() {
  return 'Open Marketplace from the Harness sidebar to browse source-linked DSH plugin candidates.'
}

function requireReact() {
  return typeof clientRequire === 'function' ? clientRequire('react') : null
}

function requirePrimitives() {
  return clientRequire('@deepseek-ai/dsh-client-ui-primitives')
}

function compactEntry(entry) {
  return {
    key: entry.sourceId,
    title: entry.repository,
    description: entry.description || 'No repository description was provided.',
    url: entry.repositoryUrl,
  }
}

export function writeMarketplaceInstallPrompt(url) {
  if (typeof activeDraftWriter !== 'function') return false
  activeDraftWriter(`Install plugin ${url}`)
  return true
}

export function createMarketplaceInputBridge() {
  const React = requireReact()
  if (!React) return () => null
  const { useEffect } = React

  return function MarketplaceInputBridge({ input, inputActions }) {
    useEffect(() => {
      const writer = (prompt) => {
        const current = input.draft.trimEnd()
        inputActions.setDraft(current ? `${current}\n${prompt}` : prompt)
      }
      activeDraftWriter = writer
      return () => { if (activeDraftWriter === writer) activeDraftWriter = undefined }
    }, [input, inputActions])
    return null
  }
}

export function createMarketplaceSidebarAction(apiUrl = DEFAULT_API_URL) {
  const React = requireReact()
  if (!React) return MarketplaceInstalledNotice
  const primitives = requirePrimitives()
  const { createElement, useEffect, useState } = React
  const PluginIcon = primitives.IconCordisPluginOutline14
  const CloseIcon = primitives.IconCloseOutline16
  const SearchIcon = primitives.IconSearchOutline16
  const OpenIcon = primitives.IconRightUpOutline16
  const InstallIcon = primitives.IconSendOutline16
  const icon = (Icon, key, size = 14) => createElement(Icon, { key, size, 'aria-hidden': true })

  return function MarketplaceSidebarAction({ wide }) {
    const [open, setOpen] = useState(false)
    const [query, setQuery] = useState('')
    const [entries, setEntries] = useState([])
    const [summary, setSummary] = useState(null)
    const [state, setState] = useState('idle')

    useEffect(() => {
      if (!open) return undefined
      const controller = new AbortController()
      fetch(`${apiUrl.replace(/\/$/u, '')}/summary`, { signal: controller.signal, headers: { accept: 'application/json' } })
        .then((response) => response.ok ? response.json() : Promise.reject(new Error(`Marketplace summary failed with ${response.status}`)))
        .then((payload) => setSummary(payload.summary ?? null))
        .catch(() => {})
      return () => controller.abort()
    }, [open])

    useEffect(() => {
      if (!open) return undefined
      const controller = new AbortController()
      setState('loading')
      const url = new URL(`${apiUrl.replace(/\/$/u, '')}/plugins`)
      if (query.trim()) url.searchParams.set('q', query.trim())
      fetch(url, { signal: controller.signal, headers: { accept: 'application/json' } })
        .then((response) => response.ok ? response.json() : Promise.reject(new Error(`Marketplace request failed with ${response.status}`)))
        .then((payload) => {
          setEntries(Array.isArray(payload.entries) ? payload.entries.map(compactEntry) : [])
          setState('ready')
        })
        .catch((error) => {
          if (error && error.name === 'AbortError') return
          setState('error')
        })
      return () => controller.abort()
    }, [open, query])

    const buttonStyle = {
      width: '100%', minHeight: 36, border: '0', borderRadius: 8, background: open ? 'rgba(38, 99, 235, .1)' : 'transparent', color: 'inherit',
      cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, padding: wide ? '8px 10px' : '8px', justifyContent: wide ? 'flex-start' : 'center', fontWeight: 500,
    }
    const install = (entry) => {
      if (writeMarketplaceInstallPrompt(entry.url)) setOpen(false)
      else setState('input-unavailable')
    }
    const summaryText = summary && typeof summary.total === 'number' ? `${summary.total.toLocaleString()} sources indexed` : 'Live source index'
    const modal = !open ? null : createElement('div', {
      role: 'dialog', 'aria-modal': true, 'aria-label': 'Marketplace',
      style: { position: 'fixed', inset: 0, zIndex: 1000, display: 'grid', placeItems: 'center', background: 'rgba(15, 23, 42, .28)', padding: 16 },
      onClick: (event) => { if (event.target === event.currentTarget) setOpen(false) },
    }, createElement('section', {
      style: { width: 'min(780px, calc(100vw - 32px))', maxHeight: 'min(760px, calc(100vh - 32px))', overflow: 'auto', borderRadius: 12, padding: 22, background: 'var(--dsw-color-bg-elevated, #fff)', color: 'var(--dsw-color-fg, #172033)', boxShadow: '0 18px 55px rgba(15, 23, 42, .22)' },
    }, [
      createElement('div', { key: 'head', style: { display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'start' } }, [
        createElement('div', { key: 'copy' }, [
          createElement('strong', { key: 'title', style: { fontSize: 20, letterSpacing: '-.02em' } }, 'Marketplace'),
          createElement('p', { key: 'body', style: { margin: '5px 0 0', color: 'rgba(71, 85, 105, .84)', fontSize: 13 } }, `${summaryText}. Install adds an editable prompt to the current message box.`),
        ]),
        createElement('button', { key: 'close', type: 'button', onClick: () => setOpen(false), style: { border: 0, background: 'transparent', padding: 4, color: 'inherit', cursor: 'pointer', display: 'inline-flex' }, 'aria-label': 'Close Marketplace' }, icon(CloseIcon, 'close', 18)),
      ]),
      createElement('label', { key: 'search-label', style: { display: 'block', marginTop: 18 } }, [
        createElement('span', { key: 'label', style: { display: 'block', marginBottom: 6, fontSize: 12, fontWeight: 600 } }, 'Search sources'),
        createElement('span', { key: 'input-wrap', style: { display: 'flex', alignItems: 'center', gap: 8, padding: '0 12px', border: '1px solid rgba(100, 116, 139, .42)', borderRadius: 8 } }, [
          icon(SearchIcon, 'search'),
          createElement('input', { key: 'search', type: 'search', value: query, placeholder: 'Name, topic, or description', onChange: (event) => setQuery(event.target.value), style: { width: '100%', boxSizing: 'border-box', padding: '10px 0', border: 0, outline: 0, background: 'transparent', color: 'inherit' } }),
        ]),
      ]),
      createElement('div', { key: 'entries', style: { display: 'grid', gap: 6, marginTop: 14 } }, state === 'loading'
        ? createElement('p', { style: { margin: '8px 0', fontSize: 13, opacity: .72 } }, 'Loading sources…')
        : state === 'error'
          ? createElement('p', { role: 'alert', style: { margin: '8px 0', fontSize: 13, color: '#b42318' } }, 'Marketplace is unavailable. Check the DSH Index API connection and try again.')
          : state === 'input-unavailable'
            ? createElement('p', { role: 'alert', style: { margin: '8px 0', fontSize: 13, color: '#b42318' } }, 'Open an active conversation before creating an install prompt.')
            : entries.length === 0
              ? createElement('p', { style: { margin: '8px 0', fontSize: 13, opacity: .72 } }, 'No sources matched this search.')
              : entries.map((entry) => createElement('article', { key: entry.key, style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 14, alignItems: 'center', padding: '12px 14px', border: '1px solid rgba(100, 116, 139, .24)', borderRadius: 10 } }, [
                createElement('div', { key: 'content', style: { minWidth: 0 } }, [
                  createElement('strong', { key: 'title', style: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 14 } }, entry.title),
                  createElement('p', { key: 'description', style: { margin: '4px 0 0', fontSize: 13, lineHeight: 1.45, color: 'rgba(71, 85, 105, .84)' } }, entry.description),
                ]),
                createElement('div', { key: 'actions', style: { display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 } }, [
                  createElement('a', { key: 'source', href: entry.url, target: '_blank', rel: 'noreferrer', 'aria-label': `Open ${entry.title} source`, style: { padding: 7, color: 'inherit', display: 'inline-flex', borderRadius: 7 } }, icon(OpenIcon, 'open')),
                  createElement('button', { key: 'install', type: 'button', onClick: () => install(entry), style: { display: 'inline-flex', alignItems: 'center', gap: 6, border: 0, borderRadius: 7, padding: '7px 10px', background: '#1d4ed8', color: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' } }, [icon(InstallIcon, 'install'), 'Install']),
                ]),
              ])),
      ),
    ]))

    return createElement(React.Fragment, null, [
      createElement('button', { key: 'trigger', type: 'button', onClick: () => setOpen(true), style: buttonStyle, 'aria-haspopup': 'dialog', 'aria-expanded': open, 'aria-label': 'Marketplace' }, [
        icon(PluginIcon, 'marketplace', wide ? 14 : 16),
        wide ? createElement('span', { key: 'label' }, 'Marketplace') : null,
      ]),
      modal,
    ])
  }
}

export function apply(ctx, config = {}) {
  if (!ctx?.slots) return
  const apiUrl = typeof config.apiUrl === 'string' && config.apiUrl ? config.apiUrl : DEFAULT_API_URL
  const registerSettingsTab = () => ctx.slots.register({
    name: 'settings.plugins.tab', id: 'marketplace', order: 80, label: 'Marketplace',
  }, MarketplaceInstalledNotice)
  const registerSidebarAction = () => ctx.slots.register({
    name: 'sidebar.footer.action', id: 'marketplace', order: 10,
  }, createMarketplaceSidebarAction(apiUrl))
  const registerInputBridge = () => ctx.slots.register({
    name: 'conversation.input.dock', id: 'marketplace-input-bridge', order: -100,
  }, createMarketplaceInputBridge())
  if (typeof ctx.slots.inject === 'function') {
    ctx.slots.inject('settings.plugins.tab', registerSettingsTab)
    ctx.slots.inject('sidebar.footer.action', registerSidebarAction)
    ctx.slots.inject('conversation.input.dock', registerInputBridge)
    return
  }
  registerSettingsTab()
  registerSidebarAction()
  registerInputBridge()
}
