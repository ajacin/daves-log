const fs = require('fs')
const path = require('path')

const root = path.resolve(__dirname, '../..')

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8')
}

describe('security configuration', () => {
  it('sets a strict content security policy and transport headers', () => {
    const headers = read('public/_headers')

    expect(headers).toContain("default-src 'self'")
    expect(headers).toContain("script-src 'self'")
    expect(headers).toContain("frame-ancestors 'none'")
    expect(headers).toContain('Strict-Transport-Security')
    expect(headers).toContain('X-Content-Type-Options: nosniff')
    expect(headers).not.toContain('storage.googleapis.com')
  })

  it('keeps the private app out of search indexes', () => {
    expect(read('public/robots.txt')).toMatch(/Disallow:\s*\//)
  })

  it('does not render a registration route', () => {
    const app = read('src/App.js')

    expect(app).not.toContain('Register')
    expect(app).not.toContain('/register')
  })

  it('authenticates AI calls with a JWT, not a client-supplied user id', () => {
    const client = read('src/lib/api/aiTaskGen.js')
    expect(client).toContain('X-Appwrite-JWT')
    expect(client).not.toMatch(/JSON\.stringify\(\{\s*prompt,\s*userId/)

    const fn = read('netlify/functions/ai-task-gen.js')
    expect(fn).toContain('verifyCaller')
    expect(fn).not.toContain('verifyAdmin')
    expect(fn).toContain('consumeQuota')
  })

  it('requires a verified email and a secure team before sharing', () => {
    const fn = read('netlify/functions/workspace-admin.js')

    expect(fn).toContain('emailVerification !== true')
    expect(fn).toContain('createUniqueTeam')
    expect(fn).toContain('pruneTeamMembers')
  })
})
