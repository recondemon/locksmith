// Retain attribution with the assets in a self-hosted build.
import { readFile, writeFile } from 'node:fs/promises'
const notices = [ 'Locksmith and the Firebase JavaScript SDK use the Apache License 2.0.',
  'The Firebase JavaScript SDK is copyright Google LLC and contributors.',
  await readFile('LICENSE', 'utf8') ]
for (const [name, file] of [
  ['@fontsource-variable/dm-sans', 'LICENSE'], ['idb', 'LICENSE'], ['libsodium-sumo', 'LICENSE'],
  ['libsodium-wrappers-sumo', 'LICENSE'], ['lucide-react', 'LICENSE'], ['react', 'LICENSE'],
  ['react-dom', 'LICENSE'], ['scheduler', 'LICENSE'], ['tslib', 'LICENSE.txt']
]) {
  notices.push(name, await readFile('node_modules/' + name + '/' + file, 'utf8'))
}
await writeFile('dist/licenses.txt', notices.join('\n\n'))
