import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const icons = Object.fromEntries([16, 24, 32, 48, 128].map(size => [size, 'icon-' + size + '.png']))
const assets = ['popup.html', 'popup.css', 'popup.js', 'fill.js', ...Object.values(icons)]
const allowed = new Set([...assets, 'manifest.json', 'config.js', 'vault.svg'])

function deployment(arg) {
  if (arg === '--demo') return new URL('http://127.0.0.1:5173')
  // Check the original text before URL parsing can discard a default port,
  // resolve a path, or normalize an alternate spelling of an IP address.
  const host = /^https:\/\/([a-zA-Z0-9.-]{1,253})\/?$/.exec(arg)?.[1]?.toLowerCase()
  if (host && host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
    const url = URL.parse(arg)
    if (url?.hostname === host) return url
  }
  throw new Error('Use a bare HTTPS vault origin such as https://vault.example.test or --demo.')
}

// An explicit destination is useful for builds in temporary test directories.
export async function buildExtension(arg, outputDir) {
  const vault = deployment(arg)
  const demo = arg === '--demo'
  const out = resolve(outputDir ?? join(root, 'build', demo ? 'extension-demo' : 'extension'))
  const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  const manifest = {
    manifest_version: 3,
    minimum_chrome_version: '106',
    name: demo ? 'Locksmith Local Demo' : 'Locksmith',
    description: 'Save and fill personal logins with your unlocked Locksmith vault.',
    version,
    incognito: 'not_allowed',
    icons,
    action: { default_popup: 'popup.html', default_title: 'Locksmith', default_icon: icons },
    permissions: ['activeTab', 'scripting'],
    // Match patterns omit ports. The popup also checks the exact configured origin.
    host_permissions: [vault.protocol + '//' + vault.hostname + '/*'],
    content_security_policy: {
      extension_pages: "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
    }
  }
  await mkdir(out, { recursive: true })
  const previous = await readdir(out, { withFileTypes: true })
  if (previous.some(file => !file.isFile() || !allowed.has(file.name))) {
    throw new Error('Unexpected files in the extension output directory. Use a clean directory.')
  }
  for (const file of assets) await copyFile(join(root, 'extension', file), join(out, file))
  await copyFile(join(root, 'public', 'vault.svg'), join(out, 'vault.svg'))
  await writeFile(join(out, 'config.js'),
    'export const vaultOrigin = ' + JSON.stringify(vault.origin) + '\nexport const demo = ' + demo + '\n')
  await writeFile(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
  return out
}

if (import.meta.main) {
  try {
    if (process.argv.length !== 3) throw new Error('Usage: npm run build:extension -- <https-origin|--demo>')
    const out = await buildExtension(process.argv[2])
    console.log('Load the unpacked extension from ' + out)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
