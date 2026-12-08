const fs = require('fs')
const path = require('path')

const root = path.resolve(__dirname, '../..')

describe('PWA deployment config', () => {
  it('redirects the old Netlify domain to the custom domain', () => {
    const redirects = fs.readFileSync(path.join(root, 'public/_redirects'), 'utf8')

    expect(redirects).toMatch(
      /^https:\/\/daveslog\.netlify\.app\/\*\s+https:\/\/tasks\.arunjacob\.dev\/:splat\s+301!/m
    )
    expect(redirects).toMatch(/^\/\*\s+\/index\.html\s+200/m)
  })

  it('keeps the manifest origin-relative for custom-domain installs', () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(root, 'public/manifest.json'), 'utf8')
    )

    expect(manifest.id).toBe('/')
    expect(manifest.scope).toBe('/')
    expect(manifest.start_url).toBe('/dashboard')
    expect(JSON.stringify(manifest)).not.toContain('daveslog.netlify.app')
  })
})
