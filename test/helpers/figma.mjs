import {spawn} from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const RUN = fileURLToPath(new URL('../../bin/run.js', import.meta.url))
const REDIRECT = new URL('redirect-api.mjs', import.meta.url).href

export const SVG = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M1 1h9v9H1z" fill="black"/></svg>'

/**
 * Runs `figex sync` in a temporary project against a fake Figma server.
 * `icons` is a list of {name, svg?, status?, url?, visible?}; `files` are created before the run.
 * `render` gets the ids of a render request and may return {status, err} to make it fail.
 */
export async function sync({args = [], conf = {}, files = {}, icons, delay = 0, render, tty = false}) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'figex-'))
  const imageRequests = []
  const renderRequests = []
  let active = 0
  let maxActive = 0

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost')
    if (url.pathname.startsWith('/v1/files/')) {
      const children = icons.map(({name, visible}, i) => ({id: `1:${i}`, name, visible}))
      res.end(JSON.stringify({document: {children: [{children: [{children, name: 'Frame'}], name: 'icons'}]}}))
    } else if (url.pathname.startsWith('/v1/images/')) {
      const ids = url.searchParams.get('ids').split(',')
      renderRequests.push(ids.length)
      const failure = render?.(ids)
      if (failure) {
        res.statusCode = failure.status
        res.end(JSON.stringify(failure))
        return
      }

      const images = Object.fromEntries(ids.map((id) => {
        const i = id.split(':')[1]
        return [id, icons[i].url === null ? null : `${base}/img/${i}`]
      }))
      res.end(JSON.stringify({images}))
    } else if (!/^\/img\/\d+$/.test(url.pathname)) {
      res.statusCode = 404
      res.end()
    } else {
      const icon = icons[url.pathname.split('/').pop()]
      imageRequests.push(req.headers)
      active++
      maxActive = Math.max(maxActive, active)
      setTimeout(() => {
        active--
        res.statusCode = icon.status ?? 200
        res.end(icon.svg ?? SVG)
      }, delay)
    }
  })
  await new Promise((resolve) => {server.listen(0, '127.0.0.1', resolve)})
  const base = `http://127.0.0.1:${server.address().port}`

  try {
    const config = {
      designSystem: {projects: {Frame: {path: 'svg', prefix: 'p'}}},
      fileId: 'file',
      nameExportType: 'TIcon',
      page: 'icons',
      pathFileSprite: 'out/sprite.svg',
      personalToken: 'secret',
      removeFromName: 'Icon=',
      ...conf,
    }
    for (const [name, content] of Object.entries({...files, '.figex.config.json': JSON.stringify(config)})) {
      fs.mkdirSync(path.dirname(path.join(cwd, name)), {recursive: true})
      fs.writeFileSync(path.join(cwd, name), content)
    }

    const env = {...process.env, FIGEX_TEST_API: base}
    if (tty) {
      env.FIGEX_TEST_TTY = '1'
      for (const key of ['CI', 'NO_COLOR', 'TERM']) delete env[key]
    }
    for (const key of ['FIGMA_FILE_ID', 'FIGMA_PAGE', 'FIGMA_PERSONAL_TOKEN']) delete env[key]
    const child = spawn(process.execPath, ['--import', REDIRECT, RUN, 'sync', ...args], {cwd, env})
    let output = ''
    child.stdout.on('data', (data) => {output += data})
    child.stderr.on('data', (data) => {output += data})
    const code = await new Promise((resolve) => {child.on('close', resolve)})

    const result = {}
    for (const entry of fs.readdirSync(cwd, {recursive: true, withFileTypes: true})) {
      if (!entry.isFile()) continue
      const file = path.join(entry.parentPath, entry.name)
      result[path.relative(cwd, file).replaceAll('\\', '/')] = fs.readFileSync(file, 'utf8')
    }

    return {code, files: result, imageRequests, maxActive, output, renderRequests}
  } finally {
    server.close()
    fs.rmSync(cwd, {force: true, recursive: true})
  }
}
