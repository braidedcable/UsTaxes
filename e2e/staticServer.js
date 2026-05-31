/* eslint-disable */
/**
 * Minimal static file server with SPA fallback, used by the Playwright visual
 * harness (ustaxes-1.4) to serve the production build. Deep links that don't
 * map to a file (e.g. /taxpayer/info) fall back to index.html so BrowserRouter
 * can route them client-side. No external dependency required.
 */
const http = require('http')
const fs = require('fs')
const path = require('path')

const root = path.resolve(__dirname, '..', 'build')
const port = Number(process.env.PORT || 3000)

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.pdf': 'application/pdf',
  '.map': 'application/json; charset=utf-8'
}

const send = (res, status, body, contentType) => {
  res.writeHead(status, { 'Content-Type': contentType })
  res.end(body)
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0])
  let filePath = path.join(root, urlPath)

  // Prevent path traversal outside the build root.
  if (!filePath.startsWith(root)) {
    return send(res, 403, 'Forbidden', 'text/plain')
  }

  fs.stat(filePath, (err, stat) => {
    if (!err && stat.isFile()) {
      const ext = path.extname(filePath)
      return send(
        res,
        200,
        fs.readFileSync(filePath),
        types[ext] || 'application/octet-stream'
      )
    }
    // SPA fallback: serve index.html for unknown routes.
    const indexPath = path.join(root, 'index.html')
    fs.readFile(indexPath, (e, body) => {
      if (e) return send(res, 404, 'Not found', 'text/plain')
      return send(res, 200, body, types['.html'])
    })
  })
})

server.listen(port, () => {
  console.log(`static server serving ${root} on http://localhost:${port}`)
})
