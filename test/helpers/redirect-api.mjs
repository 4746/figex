// Preloaded into the CLI process: sends requests for api.figma.com to the local fake server.
import http from 'node:http'
import https from 'node:https'

// Terminal output is tested without a real terminal
if (process.env.FIGEX_TEST_TTY) {
  Object.assign(process.stdout, {columns: 100, getWindowSize: () => [100, 40], isTTY: true, rows: 40})
}

const target = new URL(process.env.FIGEX_TEST_API)

https.request = (url, options, callback) => {
  if (url.hostname !== 'api.figma.com') throw new Error(`Unexpected request in tests: ${url}`)
  const redirected = new URL(url.pathname + url.search, target)
  return http.request(redirected, {...options, agent: undefined}, callback)
}
