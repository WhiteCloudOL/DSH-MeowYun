import { realpathSync, statSync } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'

export const workspaceRoot = '/workspace'

function inside(path) {
  const child = relative(workspaceRoot, path)
  return child !== '..' && !child.startsWith('../') && !isAbsolute(child)
}

export function workspacePath(path, cwd = workspaceRoot) {
  const absolute = resolve(cwd, path)
  if (!inside(absolute)) throw new Error('Directory must be inside /workspace')
  return absolute
}

export function workspaceDirectory(path, cwd = workspaceRoot) {
  const canonical = realpathSync(workspacePath(path, cwd))
  if (!inside(canonical) || !statSync(canonical).isDirectory()) {
    throw new Error('Directory must resolve to a directory inside /workspace')
  }
  return canonical
}
