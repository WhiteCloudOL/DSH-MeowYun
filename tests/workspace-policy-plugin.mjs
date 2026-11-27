import assert from 'node:assert/strict'
import { mkdtemp, symlink, writeFile } from 'node:fs/promises'

export const name = 'dsh-meowyun-policy-smoke'
export const inject = [
  'workspaceController', 'workspaceRegistry', 'directoryPickerController',
  'sessionController', 'agents', 'workingDirectory', 'schedule',
]

export function apply(ctx) {
  const verify = async () => {
    const workspace = '/workspace'
    const testPath = await mkdtemp(workspace + '/policy-test-')
    const escape = testPath + '/outside'
    const signal = AbortSignal.timeout(10_000)
    await symlink('/etc', escape, 'dir')
    await ctx.workspaceController.initializeDefault(signal)
    const registered = ctx.workspaceRegistry.list().find((item) => item.path === workspace)
    assert(registered, 'default workspace must have /workspace as its canonical path')
    await assert.rejects(() => ctx.workspaceRegistry.create('/etc'), /inside \/workspace/)
    await assert.rejects(() => ctx.workspaceRegistry.create(escape), /inside \/workspace/)

    const picked = await ctx.directoryPickerController.list(undefined, signal)
    assert.equal(picked.path, workspace)
    assert.equal(picked.home, workspace)
    await assert.rejects(() => ctx.directoryPickerController.list('/etc', signal))

    const { sessionId } = await ctx.sessionController.create({ workspaceId: registered.id })
    const agent = ctx.agents.get(sessionId)
    assert(agent, 'session agent is available')
    assert.equal(agent.session.header.cwd, workspace)
    await assert.rejects(() => ctx.sessionController.create({ cwd: '/etc' }), /inside \/workspace/)
    await assert.rejects(() => ctx.sessionController.create({ cwd: escape }), /inside \/workspace/)
    assert.equal(await ctx.workingDirectory.set(agent, testPath, signal), testPath)
    await assert.rejects(() => ctx.workingDirectory.set(agent, escape, signal), /inside \/workspace/)

    const schedule = {
      title: 'workspace quota smoke',
      prompt: 'No model is used by this smoke test',
      timing: { kind: 'after', after_seconds: 86_400 },
    }
    await assert.rejects(() => ctx.schedule.create({
      ...schedule, target: { kind: 'new', create: { cwd: escape } },
    }), /inside \/workspace/)
    const task = await ctx.schedule.create({ ...schedule, target: { kind: 'new' } })
    assert.equal(task.target.create.cwd, workspace)
    return { workspace: true, session: true, working_directory: true, schedule: true }
  }
  const report = (result) => writeFile(
    '/workspace/.runtime/policy-smoke.json', JSON.stringify(result) + '\n', { mode: 0o600 },
  )
  setTimeout(() => {
    verify().then(report, (error) => report({ error: String(error) })).catch(console.error)
  }, 200)
}
