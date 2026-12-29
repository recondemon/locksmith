import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

export async function checkOrganization({ alice, bob, button, label, capture, fillSecret, mobile, desktop }) {
  const name = 'Example Studio'
  const vault = 'Engineering'
  const build = { name: 'Studio build', value: 'demo-org-token' }
  const edited = 'demo-org-edited'
  const deposit = { name: 'Studio deposit', value: 'demo-org-deposit' }
  const role = alice.getByRole('combobox', { name: vault, exact: true })
  const closed = page => page.getByRole('dialog').waitFor({ state: 'hidden' })
  const title = page => page.getByRole('heading', { name: vault, exact: true })
  const unavailable = page => page.getByRole('heading', { name: 'Workspace unavailable' })
  const item = (page, entry) => page.getByRole('button', { name: new RegExp(entry.name) })

  async function finish(page, action) {
    await button(page, action).click()
    await button(page, action).waitFor({ state: 'hidden' })
    await closed(page)
  }
  async function refresh(page) {
    const name = 'Refresh organization'
    await button(page, name).click()
    await page.getByRole('button', { name, exact: true, disabled: false }).or(unavailable(page)).first().waitFor()
  }
  async function openVault(page) {
    if (await button(page, vault).isVisible()) await button(page, vault).click()
    await title(page).waitFor()
  }
  async function changeRole(value) {
    await button(alice, 'Members').click()
    await button(alice, 'Manage bob@example.test').click()
    if (value === 'owner') {
      await alice.getByRole('checkbox', { name: 'Organization owner' }).check()
      assert(await button(alice, 'Save access').isDisabled())
      await alice.getByRole('checkbox', { name: /I confirm this owner change/ }).check()
    } else await role.selectOption(value)
    await finish(alice, 'Save access')
    await refresh(bob)
  }

  await button(bob, 'Switch workspace').click()
  await button(bob, 'My member code').click()
  const address = await bob.getByRole('textbox', { name: 'Member code', exact: true }).inputValue()
  assert.match(address, /^ls1\.[\w-]+$/)
  await button(bob, 'Close').click()

  await button(alice, 'Switch workspace').click()
  await button(alice, 'New organization').click()
  await label(alice, 'Organization name').fill(name)
  await button(alice, 'Create organization').click()
  await button(alice, 'New vault').click()
  await label(alice, 'Vault name').fill(vault)
  await button(alice, 'Create work vault').click()
  await title(alice).waitFor()
  await button(alice, 'Add secret').click()
  await fillSecret(alice, build)
  await finish(alice, 'Save work secret')
  await item(alice, build).waitFor()
  assert.equal(await alice.getByText(build.value, { exact: true }).count(), 0)
  assert.equal(await alice.getByRole('button', { name: /PREVIEW_API_TOKEN/ }).count(), 0)
  await alice.locator('.toast').first().waitFor({ state: 'hidden' })
  await capture(alice, 'organization')
  await alice.setViewportSize(mobile)
  await capture(alice, 'organization-mobile')
  await alice.setViewportSize(desktop)

  await button(alice, 'Members').click()
  await button(alice, 'Add member').click()
  await label(alice, 'Member code').fill(address)
  assert.equal(await role.inputValue(), '')
  await role.selectOption('viewer')
  assert(await button(alice, 'Grant access').isDisabled())
  await alice.getByRole('checkbox', { name: /I verified/ }).check()
  await finish(alice, 'Grant access')
  await button(bob, 'Switch workspace').click()
  await bob.getByRole('button', { name: new RegExp(name) }).click()
  await button(bob, vault).click()
  await item(bob, build).waitFor()
  for (const action of ['Edit', 'Delete secret', 'Add secret']) {
    assert.equal(await button(bob, action).count(), 0)
  }
  await changeRole('editor')
  await openVault(bob)
  await button(alice, 'Add secret').click()
  await fillSecret(alice, { name: 'Another service', value: 'synthetic unrelated edit' })
  await button(bob, 'Edit').click()
  await label(bob, 'Secret value').fill(edited)
  await finish(bob, 'Save work secret')
  await finish(alice, 'Save work secret')
  await item(alice, { name: 'Another service' }).waitFor()
  await refresh(alice)
  await openVault(alice)
  await item(alice, build).click()
  await button(alice, 'Show value').click()
  await alice.getByText(edited, { exact: true }).waitFor()
  await button(alice, 'Hide value').click()

  // A restricted role must stop seeing the prior vault contents after refresh.
  await changeRole('use')
  await openVault(bob)
  await button(bob, 'Request check').waitFor()
  assert.equal(await item(bob, build).count(), 0)
  assert.equal(await button(bob, 'Show value').count(), 0)
  await button(bob, 'Request check').click()
  await label(bob, 'Repository').fill('studio/demo')
  await finish(bob, 'Send request')
  await button(alice, 'Inbox').click()
  await button(alice, 'Review').click()
  await label(alice, 'Broker result').fill(JSON.stringify({ operation: 'github-ci', state: 'success' }))
  await finish(alice, 'Share result')
  await button(bob, 'Results').click()
  await bob.getByText(/success/i).first().waitFor()
  await bob.getByText('studio/demo', { exact: true }).waitFor()
  if (await button(bob, 'Close').isVisible()) await button(bob, 'Close').click()
  await closed(bob)

  await changeRole('deposit')
  await openVault(bob)
  await button(bob, 'Submit secret').click()
  await fillSecret(bob, deposit)
  await finish(bob, 'Send deposit')
  assert.equal(await item(bob, build).count(), 0)
  await button(alice, 'Inbox').click()
  await button(alice, 'Review').click()
  await finish(alice, 'Accept deposit')

  // A second owner can offboard the founding owner and keep the vault.
  await changeRole('owner')
  await button(bob, 'Members').click()
  await button(bob, 'Manage alice@example.test').click()
  const all = bob.getByRole('checkbox', { name: 'Organization owner' })
  await all.uncheck()
  await bob.getByRole('combobox', { name: vault, exact: true }).selectOption('viewer')
  await all.check()
  assert(await button(bob, 'Save access').isDisabled())
  await button(bob, 'Remove access').click()
  await finish(bob, 'Confirm removal')
  await refresh(alice)
  await unavailable(alice).waitFor()
  assert.equal(await item(alice, build).count(), 0)
  await refresh(bob)
  await openVault(bob)
  await item(bob, build).waitFor()
  await item(bob, deposit).waitFor()

  // Use a separate work recovery phrase, restore a deleted entry and check the activity trail.
  const phrase = 'example independent work phrase'
  await button(bob, 'Work backup').click()
  await label(bob, 'Recovery passphrase').fill(phrase)
  await label(bob, 'Confirm recovery passphrase').fill(phrase)
  const downloaded = bob.waitForEvent('download')
  await finish(bob, 'Download work backup')
  const file = await downloaded
  const bytes = await readFile(await file.path())
  assert(file.suggestedFilename().endsWith('.locksmith-work'))
  for (const text of [phrase, vault, name, edited, deposit.value]) assert(!bytes.includes(text))
  await item(bob, deposit).click()
  await button(bob, 'Delete secret').click()
  await finish(bob, 'Delete for everyone')
  await button(bob, 'Work backup').click()
  await button(bob, 'Restore work backup').click()
  await label(bob, 'Work backup file').setInputFiles({ name: file.suggestedFilename(), mimeType: 'application/octet-stream', buffer: bytes })
  await label(bob, 'Recovery passphrase').fill(phrase)
  await button(bob, 'Preview entries').click()
  assert(await bob.getByRole('checkbox', { name: /Studio build/ }).isDisabled())
  await bob.getByRole('checkbox', { name: /Studio deposit/ }).check()
  await finish(bob, 'Restore selected (1)')
  await item(bob, deposit).waitFor()
  await button(bob, 'Activity').click()
  await bob.getByText(/Submission accepted/).waitFor()
  await bob.getByText(/Status shared/).waitFor()
  await bob.getByText(/Backup requested/).waitFor()
  assert.equal(await bob.getByText(deposit.name).count(), 0)
  for (const page of [alice, bob]) {
    await button(page, 'Switch workspace').click()
    await button(page, 'Personal').click()
    await page.getByRole('heading', { name: 'All secrets', exact: true }).waitFor()
    assert.equal(await item(page, build).count(), 0)
    assert.equal(await item(page, deposit).count(), 0)
  }
}
