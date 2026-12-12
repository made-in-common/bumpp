import type { NormalizedPullRequestOptions } from '../src/normalize-options'
import type { Operation } from '../src/operation'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as git from '../src/git'
import { checkPrPreconditions } from '../src/pr'

vi.mock('../src/git', () => ({
  getCurrentBranch: vi.fn(),
  getDefaultBranch: vi.fn(),
  gitFetch: vi.fn(),
  isBehindRemote: vi.fn(),
  isWorkingTreeClean: vi.fn(),
}))

function operation(pr: Partial<NormalizedPullRequestOptions>): Operation {
  return { options: { pr: { branch: 'release/v{version}', draft: false, ...pr } } } as unknown as Operation
}

describe('checkPrPreconditions', () => {
  beforeEach(() => {
    vi.mocked(git.isWorkingTreeClean).mockResolvedValue(true)
    vi.mocked(git.getDefaultBranch).mockResolvedValue('main')
    vi.mocked(git.isBehindRemote).mockResolvedValue(false)
    vi.mocked(git.gitFetch).mockClear()
  })

  it('expects the base branch when source is not set', async () => {
    vi.mocked(git.getCurrentBranch).mockResolvedValue('develop')
    await expect(checkPrPreconditions(operation({ base: 'main' }), false))
      .rejects
      .toThrow(/expected source branch is "main"/)
  })

  it('allows releasing from source into a different base', async () => {
    vi.mocked(git.getCurrentBranch).mockResolvedValue('develop')
    const ctx = await checkPrPreconditions(operation({ source: 'develop', base: 'main' }), false)
    expect(ctx).toMatchObject({ originalBranch: 'develop', baseBranch: 'main' })
    expect(git.gitFetch).toHaveBeenCalledWith('develop')
    expect(git.isBehindRemote).toHaveBeenCalledWith('develop')
  })

  it('rejects when not on the configured source branch', async () => {
    vi.mocked(git.getCurrentBranch).mockResolvedValue('feature')
    await expect(checkPrPreconditions(operation({ source: 'develop', base: 'main' }), false))
      .rejects
      .toThrow(/set `pr.source`/)
  })
})
