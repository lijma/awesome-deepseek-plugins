import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'

const packageId = '@dshindex/dsh-plugin-marketplace'

await rm('dist', { recursive: true, force: true })
await mkdir('dist', { recursive: true })
await cp('src', 'dist', { recursive: true })

const clientSource = await readFile('src/client/index.js', 'utf8')
const classicClient = clientSource
  .replace('export const inject', 'const inject')
  .replaceAll('export function ', 'function ')

await writeFile('dist/client/index.js', `globalThis.__ModuleLoader__.load({\n  id: ${JSON.stringify(packageId)},\n  factory: (require) => {\n${classicClient}\n    init(require)\n    return { inject, apply }\n  },\n})\n`)
