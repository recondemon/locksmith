import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const { buildExtension } = await import(new URL('../scripts/extension.mjs', import.meta.url).href)
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))

test('extension build accepts only a bare HTTPS deployment or the explicit local demo', async t => {
  const root = await mkdtemp(join(tmpdir(), 'locksmith-build-'))
  t.after(() => rm(root, { recursive: true }))
  for (const input of [
    '', '*', '<all_urls>', 'http://vault.example.test', 'http://127.0.0.1:5173',
    'https://*.example.test', 'https://vault.example.test:443', 'https://vault.example.test:8443',
    'https://person@vault.example.test', 'https://vault.example.test/?test', 'https://vault.example.test/#',
    'https://vault.example.test/other', 'https://vault.example.test/..', 'https://vault.example.test.',
    'https://vault.example.test\\', 'https://vault..example.test', 'https://127.1'
  ]) await assert.rejects(buildExtension(input, root), /bare HTTPS/)
  assert.deepEqual(await readdir(root), [])
})

test('both builds pin one vault host and ship only the popup and its assets', async t => {
  const root = await mkdtemp(join(tmpdir(), 'locksmith-build-'))
  t.after(() => rm(root, { recursive: true }))
  for (const demo of [false, true]) {
    const output = join(root, demo ? 'demo' : 'hosted')
    const arg = demo ? '--demo' : 'https://Vault.example.test/'
    const origin = demo ? 'http://127.0.0.1:5173' : 'https://vault.example.test'
    assert.equal(await buildExtension(arg, output), output)
    const manifest = JSON.parse(await readFile(join(output, 'manifest.json'), 'utf8'))
    assert.equal(manifest.version, version)
    assert.equal(manifest.manifest_version, 3)
    assert.equal(manifest.name, demo ? 'Locksmith Local Demo' : 'Locksmith')
    assert.equal(manifest.action.default_popup, 'popup.html')
    assert.equal(manifest.incognito, 'not_allowed')
    assert.deepEqual(manifest.permissions, ['activeTab', 'scripting'])
    assert.deepEqual(manifest.host_permissions, [demo ? 'http://127.0.0.1/*' : origin + '/*'])
    assert.match(manifest.content_security_policy.extension_pages, /connect-src 'none'/)
    for (const key of ['content_scripts', 'background', 'externally_connectable', 'optional_host_permissions']) {
      assert(!Object.hasOwn(manifest, key))
    }
    assert.equal(await readFile(join(output, 'config.js'), 'utf8'),
      'export const vaultOrigin = "' + origin + '"\nexport const demo = ' + demo + '\n')
    assert.deepEqual((await readdir(output)).sort(), [
      'manifest.json', 'config.js', 'popup.js', 'popup.css', 'popup.html', 'fill.js', 'vault.svg',
      ...Object.values(manifest.icons)
    ].sort())
    for (const [size, file] of Object.entries<string>(manifest.icons)) {
      const bytes = await readFile(join(output, file))
      assert.equal(bytes.readUInt32BE(16), Number(size))
      assert.equal(bytes.readUInt32BE(20), Number(size))
    }
    await buildExtension(arg, output)
    await writeFile(join(output, 'unrelated.txt'), '')
    await assert.rejects(buildExtension(arg, output), /Unexpected files/)
  }
})
