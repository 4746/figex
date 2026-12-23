import Ajv from 'ajv'
import {expect} from 'chai'
import fs from 'node:fs'

import {DEFAULT_CONF} from '../dist/lib/constants.js'

const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
const PACKAGE = JSON.parse(read('package.json'))

describe('config schema', () => {
  let validate
  const project = {path: 'svg', prefix: 'p'}
  const conf = (extra = {}, projectExtra = {}) => ({designSystem: {projects: {Frame: {...project, ...projectExtra}}}, ...extra})
  const check = (value) => validate(value) ? null : validate.errors.map((e) => `${e.instancePath} ${e.message}`).join('; ')

  before(() => {
    validate = new Ajv({allErrors: true, allowUnionTypes: true}).compile(JSON.parse(read('figex.schema.json')))
  })

  it('accepts the config created by make:config', () => {
    expect(check(DEFAULT_CONF)).to.equal(null)
  })

  it('accepts the README example', () => {
    const [, example] = read('README.md').match(/# Configuration[\S\s]*?```json\r?\n([\S\s]*?)```/)
    expect(check(JSON.parse(example))).to.equal(null)
  })

  it('accepts a config whose token, file and page come from flags or env', () => {
    expect(check(conf())).to.equal(null)
  })

  it('accepts the number of icons per request', () => {
    expect(check(conf({maxIconsPerRequest: 100}))).to.equal(null)
  })

  for (const [name, value] of Object.entries({
    'a config without projects': {designSystem: {}},
    'a misspelled option': conf({pathFileSprit: 'out/sprite.svg'}),
    'a misspelled project option': conf({}, {skipsprite: true}),
    'a project with an empty path': conf({}, {path: ''}),
    'a project without a prefix': {designSystem: {projects: {Frame: {path: 'svg'}}}},
    'a types file with an unsupported extension': conf({pathFileType: 'out/icons.js'}),
    'a request without icons': conf({maxIconsPerRequest: 0}),
    'a wrong value type': conf({}, {skipSprite: 'true'}),
  })) {
    it(`rejects ${name}`, () => {
      expect(check(value)).to.be.a('string')
    })
  }

  it('is published and referenced by new configs', () => {
    expect(PACKAGE.files).to.include('figex.schema.json')
    expect(DEFAULT_CONF.$schema).to.equal(`./node_modules/${PACKAGE.name}/figex.schema.json`)
  })
})
