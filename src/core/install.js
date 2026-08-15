import { fail } from './errors.js'

const PROFILES = new Set(['web', 'headless'])

export function prepareInstall(record, profile = 'web') {
  const descriptor = record?.installation
  if (descriptor?.state !== 'installable') {
    fail('not-installable', 'This discovery record has no verified DSH install descriptor.')
  }
  if (!PROFILES.has(profile)) fail('unsupported-profile', `Unsupported DSH profile: ${profile}.`)
  if (!Array.isArray(descriptor.profiles) || !descriptor.profiles.includes(profile)) {
    fail('profile-not-supported', `The package does not support the ${profile} profile.`)
  }
  if (typeof descriptor.packageName !== 'string' || descriptor.packageName.trim() === '') {
    fail('invalid-package', 'The install descriptor has no package name.')
  }
  if (typeof descriptor.version !== 'string' || descriptor.version.trim() === '') {
    fail('invalid-version', 'The install descriptor has no package version.')
  }
  const spec = `${descriptor.packageName}@${descriptor.version}`
  return {
    profile,
    repository: record.repository,
    packageName: descriptor.packageName,
    version: descriptor.version,
    command: 'dsh',
    args: ['plugin', '--profile', profile, 'add', spec],
  }
}
