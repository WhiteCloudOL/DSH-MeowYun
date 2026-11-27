import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import semver from 'semver'

const workspace = new URL('./workspace-path.mjs', import.meta.url).href
const minimumVersion = '0.2.2-rc.5'
const upstream = new URL('../node_modules/@deepseek-ai/dsh/package.json', import.meta.url)
const dshVersion = JSON.parse(readFileSync(upstream, 'utf8')).version
if (!semver.valid(dshVersion) || semver.lt(dshVersion, minimumVersion)) {
  throw new Error(`DSH ${minimumVersion} or later is required`)
}

function patchPlugin(name, replacements, asset = 'index.js') {
  const plugin = new URL(`../node_modules/@deepseek-ai/${name}/`, import.meta.url)
  const { version } = JSON.parse(readFileSync(new URL('package.json', plugin), 'utf8'))
  if (version !== dshVersion) throw new Error(`Recheck workspace patch for ${name}@${version}`)
  const file = new URL(`lib/${asset}`, plugin)
  let source = readFileSync(file, 'utf8')
  for (const [before, after] of replacements) {
    if (source.split(before).length !== 2) {
      throw new Error(`Workspace patch anchor changed for ${name}: ${before}`)
    }
    source = source.replace(before, after)
  }
  const helpers = `import { workspaceRoot as meowRoot, workspacePath as meowPath, workspaceDirectory as meowDirectory } from ${JSON.stringify(workspace)};\n`
  writeFileSync(file, asset === 'index.js' ? helpers + source : source)
}

patchPlugin('dsh-client-ui-settings-general', [
  ['controller.open()},children:t(`openDocument`)', 'window.open("/api/meowyun-config/editor","_blank","noopener")},children:t(`openDocument`)'],
], 'client.js')

// Commit a document on DSH's origin before navigating to the clean URL.
// A direct HTTP redirect can withhold a Strict cookie on cross-site launches.
const loginScript = 'location.replace("./")'
const loginPage = '<!doctype html><meta charset="utf-8"><title>正在登录 DSH</title>' +
  `<script>${loginScript}</script><a href="./">打开 DSH</a>`
const loginCsp = `default-src 'none'; script-src 'sha256-${createHash('sha256').update(loginScript).digest('base64')}'`
const sessionCookieHeader = '"set-cookie": sessionCookie(cookieName(authority), value, expiresAt, Math.floor(this.maxAgeMilliseconds / 1e3), secure)'
patchPlugin('dsh-client-connection', [[
  `res.writeHead(303, {
					"cache-control": "no-store",
					"location": "./",
					"referrer-policy": "no-referrer",
					${sessionCookieHeader}
				});
				res.end();`,
  `res.writeHead(200, {
					"cache-control": "no-store",
					"content-type": "text/html; charset=utf-8",
					"content-security-policy": ${JSON.stringify(loginCsp)},
					"referrer-policy": "no-referrer",
					${sessionCookieHeader}
				});
				res.end(${JSON.stringify(loginPage)});`,
]])

patchPlugin('dsh-session', [
  ['...meta?.cwd === void 0 ? {} : { cwd: meta.cwd },', 'cwd: meowDirectory(meta?.cwd ?? meowRoot),'],
  [
    'if (!isAbsolute(record.cwd)) throw new Error(`session header cwd must be an absolute path, got "${record.cwd}"`);',
    'if (!isAbsolute(record.cwd)) throw new Error("Session directory must be absolute");\n\t\tmeowPath(record.cwd);',
  ],
])

patchPlugin('dsh-api-session-controller', [
  [
    'const cwd = workspace?.path ?? request.cwd ?? this.defaultCwd;',
    `let cwd;
    try {
      cwd = meowDirectory(workspace?.path ?? request.cwd ?? meowRoot);
    } catch {
      throw new RemoteError("gateway/bad-request", "Session directory must be inside /workspace", {});
    }`,
  ],
])

patchPlugin('dsh-workspace', [
  ['return await realpath(path);', 'return meowDirectory(path);'],
])

patchPlugin('dsh-api-workspace-controller', [
  [
    'return await defaultWorkspaceDirectory(this.config.documentsDirectory, AbortSignal.any([signal, timeout]));',
    'AbortSignal.any([signal, timeout]).throwIfAborted();\n\t\t\t\treturn meowRoot;',
  ],
  [
    'return await capability.pick(signal);',
    'const selected = await capability.pick(signal);\n\t\t\t\treturn selected == null ? selected : meowDirectory(selected);',
  ],
  [
    'return await capability.list(path, signal);',
    `const listing = await capability.list(meowDirectory(path ?? meowRoot), signal);
    return {
      ...listing,
      home: meowRoot,
      crumbs: listing.crumbs.filter((entry) => entry.path === meowRoot || entry.path.startsWith(meowRoot + "/")),
      entries: listing.entries.filter((entry) => {
        try { return entry.name !== ".runtime" && !!meowDirectory(entry.path); }
        catch { return false; }
      })
    };`,
  ],
  [
    'return await capability.createDirectory(request.data.path, request.data.name);',
    'return await capability.createDirectory(meowDirectory(request.data.path), request.data.name);',
  ],
])

patchPlugin('dsh-working-directory', [
  ['this.defaultDirectory = directory;', 'this.defaultDirectory = meowDirectory(directory);'],
  [
    'return this.workingDirectoryProjectionHandle.stateOf(session) ?? this.defaultDirectory;',
    'return meowPath(this.workingDirectoryProjectionHandle.stateOf(session) ?? this.defaultDirectory);',
  ],
  ['return current;', 'return meowDirectory(current);'],
  ['return this.ctx.fs.processPath(target);', 'return meowDirectory(this.ctx.fs.processPath(target));'],
])

patchPlugin('dsh-schedule', [
  [
    '...spec?.cwd === void 0 ? {} : { cwd: spec.cwd },',
    'cwd: meowDirectory(spec?.cwd ?? meowRoot),',
  ],
])

patchPlugin('dsh-api-terminal-controller', [
  [
    'const cwd = request.cwd ?? await workingDirectory.ensure(agent, signal);',
    'const cwd = meowDirectory(request.cwd ?? await workingDirectory.ensure(agent, signal));',
  ],
  ['cwd: "/",', 'cwd: meowRoot,'],
])
