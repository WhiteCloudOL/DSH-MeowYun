import { spawn } from 'node:child_process'
import { lstatSync, mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { createInterface } from 'node:readline'
import { workspacePath } from './workspace-path.mjs'

const runtime = '/workspace/.runtime'
const profileModules = `${process.env.DSH_HOME}/profiles/web/node_modules`
const dirs = [
  runtime, process.env.HOME, process.env.DSH_HOME, process.env.TMPDIR,
  process.env.XDG_RUNTIME_DIR, process.env.XDG_CACHE_HOME, process.env.XDG_CONFIG_HOME,
  process.env.XDG_DATA_HOME, process.env.XDG_STATE_HOME,
  process.env.PNPM_HOME, process.env.npm_config_prefix, profileModules,
]
for (const directory of dirs) {
  const path = workspacePath(directory)
  mkdirSync(path, { recursive: true, mode: 0o700 })
  if (!lstatSync(path).isDirectory()) throw new Error('Invalid runtime directory')
}

// The web profile resolves its plugins from its own node_modules directory.
const market = `${profileModules}/dshmarket`
if (!lstatSync(market, { throwIfNoEntry: false })) {
  symlinkSync('/opt/dsh-meowyun/market/node_modules/dshmarket', market)
}

const interfaces = Object.values(networkInterfaces()).flat()
const addresses = interfaces.filter((entry) => entry.family === 'IPv4' && !entry.internal)
const host = addresses[0]?.address
const port = process.env.DSH_PORT ?? '3080'
if (addresses.length !== 1 || !/^\d{1,5}$/.test(port) || +port < 1 || +port > 65535) {
  throw new Error('Expected one private Docker IPv4 interface and a valid DSH_PORT')
}
const publicUrl = new URL(process.env.DSH_PUBLIC_URL || `http://127.0.0.1:${port}/`)
if (!['http:', 'https:'].includes(publicUrl.protocol) || publicUrl.username ||
    publicUrl.password || publicUrl.href !== `${publicUrl.origin}/`) {
  throw new Error('DSH_PUBLIC_URL must be an HTTP(S) origin without credentials, path, query, or fragment')
}

const launchFile = `${process.env.DSH_HOME}/launch-url`
rmSync(launchFile, { force: true })
const processHandle = spawn('/opt/dsh-meowyun/node_modules/.bin/dsh', [
  'web', '--patch', '/opt/dsh-meowyun/runtime/market.patch.yml',
  '--host', host, '--port', '3080', '--no-open',
  '--trusted-host', publicUrl.host, '--public-url', publicUrl.href,
], { cwd: '/workspace', stdio: ['ignore', 'pipe', 'inherit'] })

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => processHandle.kill(signal))
}
processHandle.on('error', (error) => {
  console.error('Could not start DSH:', error.message)
  process.exitCode = 1
})
processHandle.on('exit', (code, signal) => {
  process.exitCode = code ?? (signal === 'SIGTERM' ? 0 : 1)
})

for await (const line of createInterface({ input: processHandle.stdout })) {
  const match = line.match(/dsh web:\s*(https?:\/\/\S+)/)
  if (!match) continue
  try {
    const url = new URL(match[1])
    if (url.origin !== publicUrl.origin) throw new Error('Unexpected DSH launch origin')
    const stage = `${launchFile}.${process.pid}`
    writeFileSync(stage, url.href + '\n', { flag: 'wx', mode: 0o600 })
    renameSync(stage, launchFile)
  } catch {
    console.error('Could not save the local DSH launch URL inside the workspace')
    processHandle.kill('SIGTERM')
    process.exitCode = 1
  }
}
