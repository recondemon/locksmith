import { vaultOrigin, demo } from './config.js'
import { fillLogin } from './fill.js'

const get = selector => document.querySelector(selector)
const site = get('#site')
const entries = get('#entries')
const form = get('#login')
const account = get('#account')
const password = get('#password')
const error = get('[role=alert]')
const status = get('[role=status]')
const list = get('#list')
const edit = get('#edit')
const retry = get('#retry')
const selector = get('#destination')
const confirmation = get('#confirm-work')
const messages = {
  site: 'Choose an HTTPS sign-in page outside the vault.',
  multiple: 'Keep just one vault tab open, then try again.',
  locked: 'Open your vault, unlock it and select Enable browser extension in Vault settings.',
  stale: 'The login, vault or page changed. Close this popup and reopen it to refresh.',
  busy: 'Finish the current action in your vault, then try again.',
  invalid: 'Check the account and password. Use a single line of up to 4,096 characters.',
  duplicate: 'This account already has a login here. Cancel and choose Update for that login.',
  'no-form': 'Bring a standard sign-in form into view with its username and password fields visible.',
  ambiguous: 'There are several possible login fields. Open a page with one sign-in form.',
  'unsafe-form': 'This form is unsupported. Use a same-origin sign-in form with the POST method.',
  'wrong-site': 'The site changed. Open Locksmith again on the intended sign-in page.',
  error: 'Could not complete this action. Check the site and your unlocked vault, then try again.'
}
let target, vault, session, updating, selected
let destinations = []
let pending = false
get('#demo').hidden = !demo
get('#vault').textContent = vaultOrigin

function fail(reason) { throw new Error(reason) }
function show(message) {
  status.hidden = !message
  status.textContent = message
}
async function run(task) {
  if (pending) return
  pending = true
  selector.disabled = true
  error.hidden = true
  retry.hidden = true
  show('')
  document.querySelectorAll('button').forEach(button => { button.disabled = true })
  try { await task() }
  catch (err) {
    if (['locked', 'stale', 'multiple', 'site', 'wrong-site'].includes(err?.message)) {
      clearForm()
      entries.replaceChildren()
      selector.replaceChildren()
      destinations = []
      list.hidden = true
      session = undefined
      vault = undefined
    }
    error.textContent = Object.hasOwn(messages, err?.message) ? messages[err.message] : messages.error
    error.hidden = false
    retry.hidden = !list.hidden || !edit.hidden || Boolean(selected && !session)
  } finally {
    pending = false
    selector.disabled = false
    document.querySelectorAll('button').forEach(button => { button.disabled = false })
  }
}

async function vaultTabs() {
  const { protocol, hostname } = new URL(vaultOrigin)
  const tabs = await chrome.tabs.query({ url: protocol + '//' + hostname + '/*' })
  return tabs.filter(tab => tab.url === vaultOrigin + '/' && !tab.pendingUrl && !tab.incognito)
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab?.url || tab.pendingUrl || tab.incognito) fail('site')
  const url = new URL(tab.url)
  if (url.protocol !== 'https:' || url.origin === vaultOrigin || url.username || url.password) fail('site')
  return { tabId: tab.id, origin: url.origin }
}

// Pin both browser documents. Same-origin navigations can retain activeTab.
async function inspectTab() {
  const { tabId, origin } = await activeTab()
  if (target && (target.tabId !== tabId || target.origin !== origin)) fail('stale')
  const [result] = await chrome.scripting.executeScript({
    target: { tabId, frameIds: [0] },
    func: expected => window === top && location.origin === expected && document.visibilityState === 'visible',
    args: [origin]
  })
  if (!result?.result || !result.documentId || (target && target.documentId !== result.documentId)) fail('stale')
  return { tabId, origin, documentId: result.documentId }
}

// Runs only on the trusted vault origin. No page message listener or background worker.
async function callVault(expected, request) {
  if (window !== top || location.href !== expected + '/' ||
      typeof window.locksmithExtension !== 'function') return { status: 'locked' }
  return window.locksmithExtension(request)
}

async function request(action, params = {}) {
  const tabs = await vaultTabs()
  if (tabs.length !== 1) fail(tabs.length ? 'multiple' : 'locked')
  const tabId = tabs[0].id
  if (vault && vault.tabId !== tabId) fail('stale')
  const scope = selected ? { destination: selected.id, revision: selected.revision } : { destination: '' }
  const [reply] = await chrome.scripting.executeScript({
    target: vault ? { tabId, documentIds: [vault.documentId] } : { tabId, frameIds: [0] },
    world: 'MAIN', func: callVault,
    args: [vaultOrigin, { action, origin: target.origin, session: session || '', ...scope, ...params }]
  })
  if (!reply?.documentId || reply.frameId !== 0) fail('stale')
  if (reply.result?.status !== 'ok') fail(reply.result?.status || 'locked')
  if (action === 'list' && (reply.result.destination ?? '') !== scope.destination) fail('stale')
  vault = { tabId, documentId: reply.documentId }
  return reply.result
}

async function fill(login) {
  await inspectTab()
  const data = await request('fill', { id: login.id, rev: login.rev })
  if (data.account !== login.account || typeof data.password !== 'string') fail('stale')
  await inspectTab()
  const [reply] = await chrome.scripting.executeScript({
    target: { tabId: target.tabId, documentIds: [target.documentId] },
    world: 'ISOLATED', func: fillLogin, args: [target.origin, data.account, data.password]
  })
  if (reply?.result !== 'filled') fail(reply?.result || 'wrong-site')
  show('Filled. Review the form before signing in.')
}

function destinationLabel(item) {
  const [orgId, vaultId] = item.id.split('/')
  return item.organization + ' · ' + orgId.slice(-6) + ' / ' + item.vault + ' · ' + vaultId.slice(-6)
}

function clearForm() {
  updating = undefined
  form.reset()
  get('#destination-name').textContent = ''
  password.type = 'password'
  get('#reveal').textContent = 'Show'
  edit.hidden = true
}
function editLogin(login) {
  clearForm()
  if (selected && !selected.writable) fail('stale')
  updating = login
  confirmation.required = Boolean(selected)
  get('#audience').hidden = !selected
  get('#personal-hint').hidden = Boolean(selected)
  if (selected) get('#destination-name').textContent = destinationLabel(selected)
  list.hidden = true
  edit.hidden = false
  account.value = login?.account ?? ''
  account.readOnly = Boolean(login)
  account.required = !login
  get('#heading').textContent = login ? 'Update saved password' : 'Save a login'
  get('#save').textContent = login ? 'Update password' : 'Save login'
  if (login) password.focus()
  else account.focus()
}

function card(login) {
  const row = document.createElement('div')
  row.className = 'card'
  const info = document.createElement('div')
  const user = document.createElement('strong')
  user.textContent = login.account || login.name
  const label = document.createElement('small')
  label.textContent = [login.name, login.environment].join(' · ')
  info.append(user, label)
  const actions = document.createElement('div')
  actions.className = 'buttons'
  const update = document.createElement('button')
  update.className = 'link'
  update.textContent = 'Update'
  update.onclick = () => run(() => editLogin(login))
  const button = document.createElement('button')
  button.className = 'secondary'
  button.textContent = 'Fill'
  button.onclick = () => run(() => fill(login))
  if (!selected || selected.writable) actions.append(update)
  actions.append(button)
  row.append(info, actions)
  return row
}

async function refresh() {
  list.hidden = true
  entries.replaceChildren()
  target = await inspectTab()
  site.textContent = target.origin
  const response = await request('list')
  if (!response.session || (session && session !== response.session)) fail('stale')
  session = response.session
  destinations = response.destinations || []
  if (selected) {
    const current = destinations.find(item => item.id === selected.id)
    if (!current || current.revision !== selected.revision || current.writable !== selected.writable) fail('stale')
    selected = current
  }
  selector.replaceChildren(new Option('Personal', ''))
  for (const item of destinations) {
    const option = new Option(destinationLabel(item), item.id)
    option.title = item.id
    selector.add(option)
  }
  selector.value = selected?.id ?? ''
  selector.title = selected ? destinationLabel(selected) + ' · ' + selected.id : 'Personal'
  get('#add').hidden = Boolean(selected && !selected.writable)
  get('#category').textContent = selected
    ? 'Organization logins' + (selected.writable ? '' : ' · Read only')
    : 'Personal logins'
  const logins = response.logins
  entries.replaceChildren(...logins.map(card))
  if (!logins.length) {
    const prompt = document.createElement('p')
    prompt.className = 'card'
    prompt.textContent = selected ? 'No organization logins here for this exact site.' : 'No personal logins saved for this exact site.'
    entries.append(prompt)
  }
  get('#count').textContent = String(logins.length)
  list.hidden = false
}

selector.onchange = () => run(async () => {
  const id = selector.value
  if (id && !destinations.some(item => item.id === id)) fail('stale')
  selected = id ? destinations.find(item => item.id === id) : undefined
  await refresh()
})
get('#open').onclick = () => run(async () => {
  const tabs = await vaultTabs()
  if (tabs.length > 1) fail('multiple')
  if (!tabs.length) await chrome.tabs.create({ url: vaultOrigin + '/' })
  else {
    await chrome.tabs.update(tabs[0].id, { active: true })
    await chrome.windows.update(tabs[0].windowId, { focused: true })
  }
  window.close()
})
get('#add').onclick = () => run(() => editLogin())
get('#cancel').onclick = () => run(() => { clearForm(); list.hidden = false })
get('#generate').onclick = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  password.value = btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_')
}
get('#reveal').onclick = () => {
  const hidden = password.type === 'password'
  password.type = hidden ? 'text' : 'password'
  get('#reveal').textContent = hidden ? 'Hide' : 'Show'
}
form.onsubmit = event => {
  event.preventDefault()
  void run(async () => {
    const fields = { account: account.value, password: password.value }
    if (selected) fields.confirmed = confirmation.checked
    const changed = Boolean(updating)
    if (updating) Object.assign(fields, { id: updating.id, rev: updating.rev })
    await inspectTab()
    await request('save', fields)
    clearForm()
    const label = selected ? 'the organization vault.' : 'your personal vault.'
    show((changed ? 'Password updated in ' : 'Login saved in ') + label)
    await refresh()
  })
}
retry.onclick = () => run(refresh)
window.addEventListener('pagehide', clearForm)
site.textContent = 'No eligible site'
void run(refresh)
