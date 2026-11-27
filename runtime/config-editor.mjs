import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { readProfilePatches, reconcileProfilePatches } from '@deepseek-ai/dsh-app-boot'
import { withFileLock, writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { entryListSchema } from '@deepseek-ai/cordis-plugin-include'
import yaml from 'js-yaml'
import { workspaceDirectory } from './workspace-path.mjs'

const prefix = '/api/meowyun-config'
const maxBytes = 256 * 1024
const headers = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
export const inject = ['connection', 'profileContext']

function revision(text) {
  return `"${createHash('sha256').update(text).digest('hex')}"`
}

function message(status, text) {
  return new Response(text, { status, headers })
}

async function readDocument(path) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > maxBytes) throw new Error('Invalid profile document')
    const buffer = Buffer.alloc(maxBytes + 1)
    let length = 0
    while (length < buffer.length) {
      const { bytesRead } = await file.read(buffer, length, buffer.length - length, length)
      if (!bytesRead) break
      length += bytesRead
    }
    if (length > maxBytes) throw new Error('Profile document is too large')
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer.subarray(0, length))
  } finally {
    await file.close()
  }
}

async function readRequest(request) {
  const reader = request.body.getReader()
  const chunks = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks, size))
    size += value.byteLength
    if (size > maxBytes) {
      void reader.cancel().catch(() => {})
      return null
    }
    chunks.push(value)
  }
}

export function apply(ctx) {
  const profile = ctx.profileContext
  const dir = workspaceDirectory(profile.dir)
  const path = join(dir, 'cordis.patch.yml')
  if (path !== profile.patchPath) throw new Error('Unexpected DSH profile configuration path')

  for (const [file, type] of [['editor', 'text/html'], ['editor.js', 'text/javascript']]) {
    ctx.connection.fetch.register({
      path: `${prefix}/${file}`,
      methods: ['GET'],
      requestBody: 'buffered',
      async fetch() {
        const content = await readFile(new URL(`./config-${file}${file === 'editor' ? '.html' : ''}`, import.meta.url))
        return new Response(content, {
          headers: {
            ...headers,
            'content-type': `${type}; charset=utf-8`,
            'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
          },
        })
      },
    })
  }

  ctx.connection.fetch.register({
    path: `${prefix}/document`,
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch() {
      try {
        const current = await readDocument(path)
        return new Response(current, {
          headers: { ...headers, 'content-type': 'text/plain; charset=utf-8', etag: revision(current) },
        })
      } catch {
        return message(500, '无法读取配置文件。')
      }
    },
  })

  ctx.connection.fetch.register({
    path: `${prefix}/save`,
    methods: ['PUT'],
    requestBody: 'streaming',
    async fetch(request) {
      try {
        // DSH's HTTP transport checks that any Origin matches the accepted Host.
        if (!request.headers.has('origin')) return message(403, '请求缺少来源信息。')
        if (!request.body || request.headers.get('content-type') !== 'text/plain; charset=utf-8') return message(415, '需要 UTF-8 文本。')
        if (Number(request.headers.get('content-length')) > maxBytes) return message(413, '配置文件超过 256 KiB。')
        const expected = request.headers.get('if-match')
        if (!expected) return message(428, '请重新读取文件后再保存。')
        let next
        try {
          next = await readRequest(request)
          if (next === null) return message(413, '配置文件超过 256 KiB。')
          const parsed = yaml.load(next, { schema: entryListSchema })
          if (!Array.isArray(parsed) || parsed.some((row) => !row || typeof row !== 'object' || Array.isArray(row))) {
            return message(422, '配置必须是 YAML 列表，每项都是一个配置对象。')
          }
        } catch {
          return message(422, '配置无法解析，请检查 YAML 格式。')
        }
        const save = () => withFileLock(join(dir, 'package.json'), async () => {
          const before = await readDocument(path)
          if (revision(before) !== expected) return message(412, '配置已被其他操作修改，请重新读取再合并改动。')
          if (before !== next) {
            const beforePatches = readProfilePatches('dsh', profile)
            await writeFileAtomic(path, next, { mode: 0o600 })
            try {
              await reconcileProfilePatches(ctx.root, readProfilePatches('dsh', profile), 'dsh')
            } catch {
              await writeFileAtomic(path, before, { mode: 0o600 })
              await reconcileProfilePatches(ctx.root, beforePatches, 'dsh')
              return message(422, '配置应用失败，已恢复原配置。')
            }
          }
          return new Response(null, { status: 204, headers: { ...headers, etag: revision(next) } })
        }, { signal: request.signal })
        const hmr = ctx.get('hmr')
        return await (hmr ? hmr.runExclusive(save) : save())
      } catch (error) {
        return error?.code === 'ENOSPC'
          ? message(507, '工作区空间不足，无法保存配置。')
          : message(500, '无法读取或保存配置文件。')
      }
    },
  })
}
