import {expect} from 'chai'

import {SVG, sync} from './helpers/figma.mjs'

const svgFiles = (files) => Object.keys(files).filter((name) => name.startsWith('svg/')).sort()

describe('sync', () => {
  it('replaces old icons with the downloaded ones', async () => {
    const old = Object.fromEntries(Array.from({length: 200}, (_, i) => [`svg/old${i}.svg`, 'old']))
    const {code, files, output} = await sync({files: old, icons: [{name: 'Icon=a'}, {name: 'Icon=b'}]})
    expect(code, output).to.equal(0)
    expect(svgFiles(files)).to.deep.equal(['svg/a.svg', 'svg/b.svg'])
    expect(files['out/sprite.svg']).to.include("id='p.a'").and.include("id='p.b'")
  })

  it('handles project folders nested in each other', async () => {
    const projects = {Frame: {path: 'svg/inner', prefix: 'p'}, 'Frame/': {path: 'svg', prefix: 'q'}}
    const {code, files, output} = await sync({conf: {designSystem: {projects}}, icons: [{name: 'a'}]})
    expect(code, output).to.equal(0)
    expect(svgFiles(files)).to.deep.equal(['svg/a.svg', 'svg/inner/a.svg'])
  })

  it('keeps old icons and names the broken one when a download fails', async () => {
    const {code, files, output} = await sync({
      files: {'svg/old.svg': 'old'},
      icons: [{name: 'good'}, {name: 'broken', status: 403, svg: '<Error>AccessDenied</Error>'}],
    })
    expect(code).to.not.equal(0)
    expect(svgFiles(files)).to.deep.equal(['svg/old.svg'])
    expect(output).to.include('broken').and.include('403')
  })

  it('keeps old icons when the response is not an svg', async () => {
    const {code, files, output} = await sync({
      files: {'svg/old.svg': 'old'},
      icons: [{name: 'broken', svg: '<html></html>'}],
    })
    expect(code).to.not.equal(0)
    expect(svgFiles(files)).to.deep.equal(['svg/old.svg'])
    expect(output).to.include('broken')
  })

  it('keeps old icons and names the one Figma could not render', async () => {
    const {code, files, output} = await sync({
      files: {'svg/old.svg': 'old'},
      icons: [{name: 'good'}, {name: 'unrendered', url: null}],
    })
    expect(code).to.not.equal(0)
    expect(svgFiles(files)).to.deep.equal(['svg/old.svg'])
    expect(output).to.include('unrendered')
  })

  it('skips icons hidden in Figma', async () => {
    const {code, files, output} = await sync({
      icons: [{name: 'a', url: null, visible: false}, {name: 'a'}, {name: 'hidden', url: null, visible: false}],
    })
    expect(code, output).to.equal(0)
    expect(svgFiles(files)).to.deep.equal(['svg/a.svg'])
    expect(output).to.not.include('Duplicate')
  })

  it('saves "/raw" icons to the project folder but not to the sprite and types', async () => {
    const {code, files, output} = await sync({
      conf: {pathFileTypeTS: 'out/icons.ts'},
      icons: [{name: 'Icon=logo/raw'}, {name: 'flag / RAW'}, {name: 'a'}, {name: 'draw'}],
    })
    expect(code, output).to.equal(0)
    expect(svgFiles(files)).to.deep.equal(['svg/a.svg', 'svg/draw.svg', 'svg/flag.svg', 'svg/logo.svg'])
    expect(files['svg/logo.svg']).to.equal(SVG)
    expect(files['out/sprite.svg'].match(/id='[^']+'/g)).to.deep.equal(["id='p.a'", "id='p.draw'"])
    expect(files['out/icons.ts']).to.include("export type TIcon = 'p.a'\n  | 'p.draw';")
    expect(output).to.not.include('Incorrect icon name')
  })

  it('keeps names unique between "/raw" and regular icons', async () => {
    const {code, files, output} = await sync({icons: [{name: 'logo'}, {name: 'logo/raw'}]})
    expect(code, output).to.equal(0)
    expect(svgFiles(files)).to.deep.equal(['svg/logo-duplicate-name1.svg', 'svg/logo.svg'])
    expect(files['out/sprite.svg'].match(/id='[^']+'/g)).to.deep.equal(["id='p.logo'"])
    expect(output).to.include('Duplicate icon name: logo')
  })

  it('gives the same files when Figma changes generated ids', async () => {
    const svg = (n) => SVG.replace(/<path.*\/>/, `<g clip-path="url(#clip0_0_${n})"><path d="M1 1h9v9H1z" fill="url(#paint0_linear_0_${n})"/><use xlink:href="#clip0_0_${n}5"/></g><defs><clipPath id="clip0_0_${n}"><path d="M0 0h16v16H0z"/></clipPath><linearGradient id="paint0_linear_0_${n}"><stop stop-color="red"/></linearGradient><path id="clip0_0_${n}5" d="M2 2h3v3H2z"/></defs>`)
      .replace('<svg', '<svg xmlns:xlink="http://www.w3.org/1999/xlink"')
    const run = (n) => sync({icons: [{name: 'a', svg: svg(n)}, {name: 'b', svg: svg(n)}, {name: 'c/raw', svg: svg(n)}]})
    const [first, second] = await Promise.all([run(53), run(57)])
    expect(first.code, first.output).to.equal(0)
    expect(second.files).to.deep.equal(first.files)

    const sprite = first.files['out/sprite.svg']
    const ids = [...sprite.matchAll(/ id=["']([^"']+)["']/g)].map((match) => match[1])
    // Gradients are replaced with currentColor in the sprite, so only two ids per icon are left
    expect(ids).to.have.length(6)
    expect(new Set(ids).size).to.equal(ids.length)
    for (const [, ref] of sprite.matchAll(/(?:url\(|href=")#([^")]+)/g)) expect(ids).to.include(ref)
    expect(first.files['svg/c.svg']).to.include('url(#p.c__1)').and.include('id="p.c__1"').and.include('href="#p.c__3"')
  })

  it('works with only pathFileTypeTS set', async () => {
    const {code, files, output} = await sync({conf: {pathFileTypeTS: 'out/icons.ts'}, icons: [{name: 'a'}]})
    expect(code, output).to.equal(0)
    expect(files['out/icons.ts']).to.include("export type TIcon = 'p.a'")
  })

  it('prints the result table', async () => {
    const {code, output} = await sync({args: ['--showResultTable'], icons: [{name: 'a'}, {name: 'long-name'}]})
    expect(code, output).to.equal(0)
    expect(output).to.match(/Id +Type name +Name +Size/)
    expect(output).to.match(/1 +p\.a +a +0\.\d+ KiB/)
    expect(output).to.match(/2 +p\.long-name +long-name +0\.\d+ KiB/)
  })

  it('reports what was done', async () => {
    const {code, output} = await sync({conf: {pathFileTypeTS: 'out/icons.ts'}, icons: [{name: 'a'}, {name: 'b/raw'}]})
    expect(code, output).to.equal(0)
    expect(output).to.include('Found 2 icons in Figma')
    expect(output).to.include('Downloaded 2 icons')
    expect(output).to.include('Saved types to out/icons.ts')
    expect(output).to.match(/Saved sprite to out\/sprite\.svg \(1 icon, \d+\.\d KiB\)/)
    expect(output, 'progress is only for terminals').to.not.include('1/2')
  })

  it('explains skipped steps', async () => {
    const {code, output} = await sync({conf: {pathFileSprite: null}, icons: [{name: 'a'}]})
    expect(code, output).to.equal(0)
    expect(output).to.include('Types are not saved').and.include('Sprite is not saved')
  })

  it('shows the download progress in a terminal', async () => {
    const icons = Array.from({length: 40}, (_, i) => ({name: `i${i}`}))
    const {code, output} = await sync({delay: 150, icons, tty: true})
    expect(code, output).to.equal(0)
    expect(output).to.match(/Downloading icons [█░]+ \d+\/40/)
    expect(output).to.include('Downloaded 40 icons')
  })

  it('prints no progress with --silent', async () => {
    const {code, output} = await sync({args: ['--silent'], icons: [{name: 'a'}], tty: true})
    expect(code, output).to.equal(0)
    expect(output).to.not.include('icon')
  })

  it('does not send the Figma token to the image host', async () => {
    const {imageRequests} = await sync({icons: [{name: 'a'}]})
    expect(imageRequests).to.have.length(1)
    expect(imageRequests[0]).to.not.have.property('x-figma-token')
  })

  it('limits parallel downloads', async () => {
    const icons = Array.from({length: 60}, (_, i) => ({name: `i${i}`}))
    const {code, files, maxActive, output} = await sync({delay: 30, icons})
    expect(code, output).to.equal(0)
    expect(svgFiles(files)).to.have.length(60)
    expect(maxActive).to.be.within(2, 10)
  })

  it('flattens slashes in icon names and keeps the results unique', async () => {
    const {code, files, output} = await sync({icons: [{name: 'arrow/left'}, {name: 'arrow-left'}]})
    expect(code, output).to.equal(0)
    expect(svgFiles(files)).to.deep.equal(['svg/arrow-left-duplicate-name1.svg', 'svg/arrow-left.svg'])
  })

  it('generates unique PHP enum cases', async () => {
    const {code, files, output} = await sync({
      conf: {pathFileTypePHP: 'out/icons.php'},
      icons: [{name: 'a-b'}, {name: 'a_b'}],
    })
    expect(code, output).to.equal(0)
    expect(files['out/icons.php']).to.include("case PAB = 'p.a-b';").and.include("case PAB_2 = 'p.a_b';")
  })

  for (const type of ['alpha', 'luminance']) {
    it(`preserves ${type} masks and still recolors the icon`, async () => {
      const svg = SVG.replace(/<path.*\/>/, `<mask id="m" style="mask-type:${type}" maskUnits="userSpaceOnUse" x="0" y="0" width="16" height="16"><path d="M0 0h16v16H0z" fill="white"/></mask><g mask="url(#m)" style="opacity:1"><path d="M1 1h9v9H1z" fill="black"/></g>`)
      const {code, files, output} = await sync({icons: [{name: 'a', svg}]})
      expect(code, output).to.equal(0)
      const [, mask, rest] = files['out/sprite.svg'].match(/(<mask.*<\/mask>)(.*)/)
      expect(mask).to.include(`mask-type:${type}`).and.not.include('currentColor')
      expect(rest).to.include('fill="currentColor"').and.not.include('style=')
    })
  }
})
