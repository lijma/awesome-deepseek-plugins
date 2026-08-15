#!/usr/bin/env node
import { run } from '../dist/cli/index.js'

const code = await run(process.argv.slice(2), {
  env: process.env,
  stdout: value => process.stdout.write(`${value}\n`),
  stderr: value => process.stderr.write(`${value}\n`),
})

process.exitCode = code
