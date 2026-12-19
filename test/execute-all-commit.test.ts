import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { x } from 'tinyexec'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { versionBump } from '../src'
import { releaseEditLinks } from '../src/pr'

// `gitCommit` shells out to `git` using the current process cwd (not
// `operation.options.cwd`), so the test has to actually `chdir` into the
// temp repo rather than just passing `cwd` to `versionBump`.
let dir: string
let originalCwd: string

beforeEach(async () => {
  originalCwd = process.cwd()
  dir = await mkdtemp(join(tmpdir(), 'bumpp-execute-all-'))
  process.chdir(dir)
  await x('git', ['init', '-q'])
  await x('git', ['config', 'user.email', 'test@example.com'])
  await x('git', ['config', 'user.name', 'Test'])
  await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'fixture', version: '1.0.0' }, null, 2))
  await x('git', ['add', 'package.json'])
  await x('git', ['commit', '-qm', 'init'])
})

afterEach(async () => {
  process.chdir(originalCwd)
  await rm(dir, { recursive: true, force: true })
})

it('includes new files created by --execute in the release commit when `all` is set', async () => {
  await versionBump({
    release: 'patch',
    confirm: false,
    push: false,
    commit: true,
    all: true,
    execute: `node -e "require('fs').writeFileSync('GENERATED.md', 'hello')"`,
  })

  const { stdout } = await x('git', ['show', '--stat', '--format=', 'HEAD'])
  expect(stdout).toContain('GENERATED.md')

  const content = await readFile(join(dir, 'GENERATED.md'), 'utf8')
  expect(content).toBe('hello')

  const status = await x('git', ['status', '--porcelain'])
  expect(status.stdout.trim()).toBe('')
})

it('links to the changed version on the release branch after checking out the base', async () => {
  const { stdout: base } = await x('git', ['branch', '--show-current'])
  const { stdout: start } = await x('git', ['rev-parse', 'HEAD'])
  await x('git', ['checkout', '-qb', 'release-test'])
  await versionBump({ release: 'patch', confirm: false, push: false, commit: true })
  // A postversion hook can commit generated files after the version bump.
  await writeFile(join(dir, 'GENERATED.md'), 'generated')
  await x('git', ['add', 'GENERATED.md'])
  await x('git', ['commit', '-qm', 'postversion'])
  const { stdout: sha } = await x('git', ['rev-parse', 'HEAD'])
  await x('git', ['checkout', '-q', base.trim()])
  const repo = { owner: 'example', repo: 'demo' }
  const files = [join(dir, 'package.json')]
  expect(await releaseEditLinks('release-test', files, repo, start.trim())).toEqual([
    `- [package.json:3](https://github.com/example/demo/blob/${sha.trim()}/package.json#L3)`,
  ])
  expect(await releaseEditLinks('missing', files, repo, start.trim())).toEqual([])
  expect(await releaseEditLinks('release-test', [], repo, start.trim())).toEqual([])
})

it('links from the repository root with diff.relative in a nested package', async () => {
  await x('git', ['config', 'diff.relative', 'true'])
  await mkdir(join(dir, 'lib'))
  process.chdir(join(dir, 'lib'))
  await writeFile('package.json', '{"version":"1.0.0"}')
  await x('git', ['add', 'package.json'])
  await x('git', ['commit', '-qm', 'base'])
  const { stdout: start } = await x('git', ['rev-parse', 'HEAD'])
  await x('git', ['checkout', '-qb', 'nested-release'])
  await writeFile('package.json', '{"version":"1.0.1"}')
  await x('git', ['commit', '-qam', 'bump'])
  const { stdout: sha } = await x('git', ['rev-parse', 'HEAD'])
  const repo = { owner: 'example', repo: 'demo' }
  expect(await releaseEditLinks('nested-release', [join(dir, 'lib/package.json')], repo, start.trim())).toEqual([
    `- [lib/package.json:1](https://github.com/example/demo/blob/${sha.trim()}/lib/package.json#L1)`,
  ])
})
