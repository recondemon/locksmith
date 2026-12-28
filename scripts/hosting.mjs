import { readFile, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'

const [id, ...extras] = process.argv.slice(2)
if (!id || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(id) || id.startsWith('demo-') || extras.length) {
  console.error('Usage: npm run prepare:hosting -- <firebase-project-id>')
  process.exit(1)
}
const config = JSON.parse(await readFile('firebase.json','utf8'))
const policy = config.hosting.headers[0].headers.find(header => header.key === 'Content-Security-Policy')
const clause = "frame-src 'self'"
if (!policy.value.includes(clause)) throw Error('Expected the default frame policy')
policy.value = policy.value.replace(clause, clause + ' https://' + id + '.firebaseapp.com https://' + id + '.web.app')
execFileSync(process.execPath, [process.env.npm_execpath, 'run', 'build'], {
  env: { ...process.env, VITE_FIREBASE_PROJECT_ID:id }, stdio:'inherit'
})
await writeFile('firebase.hosting.json', JSON.stringify(config, null, 2) + '\n')
console.log('Ready for review. No changes have been deployed.')
console.log('firebase deploy --only hosting,firestore:rules --config firebase.hosting.json --project ' + id)
