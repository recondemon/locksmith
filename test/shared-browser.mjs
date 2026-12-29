import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { restoreBackup } from '../src/backup.ts'
import { ready } from '../src/vault.ts'

export async function checkShared({ alice, bob, sample, button, label, capture, fillSecret, password, mobile, desktop }) {
  const vault = 'Product team'
  const entry = { name: 'Staging build', value: 'demo-shared-credential' }
  const edited = 'demo-edited-credential'
  const title = page => page.getByRole('heading', { name: vault, exact: true, level: 1 })
  const team = bob.getByRole('button', { name: /Product team/ })
  const role = alice.getByRole('combobox', { name: 'Role', exact: true })
  async function refresh(page) {
    await button(page, 'Refresh shared vaults').click()
    await page.getByRole('button', { name: 'Refresh shared vaults', exact: true, disabled: false }).waitFor()
  }
  const closed = page => page.getByRole('dialog').waitFor({ state: 'hidden' })
  async function finishAccessChange(command) {
    await button(alice, command).click()
    await button(alice, command).waitFor({ state: 'hidden' })
    if (await button(alice, 'Close').isVisible()) await button(alice, 'Close').click()
    await closed(alice)
  }
  async function manageBob() {
    await button(alice, 'Members').click()
    await button(alice, 'Manage bob@example.test').click()
  }

  await button(alice, 'Shared').click()
  await button(alice, 'New vault').click()
  await label(alice, 'Vault name').fill(vault)
  await button(alice, 'Create shared vault').click()
  await title(alice).waitFor()
  await button(alice, 'Add secret').click()
  await fillSecret(alice, entry)
  await button(alice, 'Save shared secret').click()
  await closed(alice)

  await button(bob, 'Shared').click()
  await button(bob, 'My member code').click()
  await bob.getByRole('dialog', { name: 'My member code' }).waitFor()
  const address = await bob.getByRole('textbox', { name: 'Member code', exact: true }).inputValue()
  assert.match(address, /^ls1\.[\w-]+$/)
  await button(bob, 'Close').click()
  assert.equal(await team.count(), 0)

  await button(alice, 'Members').click()
  await button(alice, 'Add member').click()
  await label(alice, 'Member code').fill(address)
  assert.equal(await role.inputValue(), 'viewer')
  assert(await button(alice, 'Grant access').isDisabled())
  await alice.getByRole('checkbox', { name: /I verified/ }).check()
  await finishAccessChange('Grant access')
  await alice.getByText('Member added', { exact: true }).waitFor({ state: 'hidden' })
  await capture(alice, 'shared')
  await alice.setViewportSize(mobile)
  await capture(alice, 'shared-owner-mobile')
  await alice.setViewportSize(desktop)

  await refresh(bob)
  await team.click()
  await title(bob).waitFor()
  await button(bob, 'Show value').click()
  await bob.getByText(entry.value, { exact: true }).waitFor()
  await button(bob, 'Hide value').click()
  for (const name of ['Edit', 'Add secret', 'Delete secret']) {
    assert.equal(await button(bob, name).count(), 0)
  }
  await bob.setViewportSize(mobile)
  await capture(bob, 'shared-mobile')
  await bob.setViewportSize(desktop)

  await manageBob()
  await role.selectOption('editor')
  await finishAccessChange('Save role')
  await refresh(bob)
  await button(alice, 'Add secret').click()
  await fillSecret(alice, { name: 'Pending entry', value: 'synthetic draft' })
  await button(bob, 'Edit').click()
  await label(bob, 'Secret value').fill(edited)
  await button(bob, 'Save shared secret').click()
  await closed(bob)

  await alice.evaluate(() => window.dispatchEvent(new Event('focus')))
  await alice.getByText(/Your draft is still open/).waitFor()
  assert.equal(await label(alice, 'Secret value').inputValue(), 'synthetic draft')
  await button(alice, 'Close').click()
  await closed(alice)

  // Restore the downloaded snapshot locally, without importing into either personal vault.
  await button(bob, 'Vault actions').click()
  const download = bob.waitForEvent('download')
  await button(bob, 'Download encrypted backup').click()
  const file = await download
  assert.match(file.suggestedFilename(), /^Locksmith-shared-\d{4}-\d{2}-\d{2}\.locksmith$/)
  const text = await readFile(await file.path(), 'utf8')
  for (const field of [vault, entry.name, edited, 'bob@example.test', 'alice@example.test', password]) {
    assert(!text.includes(field))
  }
  await ready
  const restored = restoreBackup(text, password)
  assert.equal(restored.length, 1)
  assert.equal(restored[0].name, entry.name)
  assert.equal(restored[0].value, edited)
  if (await button(bob, 'Close').isVisible()) await button(bob, 'Close').click()
  await closed(bob)

  // Recover the shared entry in the browser with the exporting member's passphrase.
  await button(bob, 'Delete secret').click()
  await button(bob, 'Delete for everyone').click()
  await closed(bob)
  await bob.getByText('No shared secrets yet').waitFor()
  await button(bob, 'Vault actions').click()
  await button(bob, 'Import shared entries').click()
  await bob.getByRole('combobox', { name: 'Format' }).selectOption('backup')
  await label(bob, 'Local file').setInputFiles({
    name: file.suggestedFilename(), mimeType: 'application/octet-stream', buffer: Buffer.from(text)
  })
  await label(bob, 'Backup passphrase').fill(password)
  await button(bob, 'Preview entries').click()
  await bob.getByRole('checkbox', { name: /Staging build/ }).check()
  await button(bob, 'Import selected (1)').click()
  await closed(bob)
  assert.equal(await button(bob, 'Grant agent access').count(), 0)

  await refresh(alice)
  await button(alice, 'Show value').click()
  await alice.getByText(edited, { exact: true }).waitFor()
  await button(alice, 'Hide value').click()
  await button(bob, 'Edit').click()
  await manageBob()
  await button(alice, 'Remove access').click()
  await finishAccessChange('Confirm removal')
  await bob.evaluate(() => window.dispatchEvent(new Event('focus')))
  await closed(bob)
  await title(bob).waitFor({ state: 'hidden' })
  await button(bob, 'New vault').waitFor()
  assert.equal(await team.count(), 0)
  assert.equal(await bob.getByText(entry.name, { exact: true }).count(), 0)
  // Review a personal entry before copying it. Cancelling leaves both vaults intact.
  const copy = async () => {
    await button(alice, 'Copy personal entry').click()
    await alice.getByRole('dialog').getByRole('button', { name: new RegExp(sample.name) }).click()
    assert.equal(await label(alice, 'Secret value').inputValue(), sample.value)
  }
  await copy()
  await button(alice, 'Close').click()
  await closed(alice)
  assert.equal(await alice.getByText(sample.name, { exact: true }).count(), 0)
  await copy()
  await button(alice, 'Save shared secret').click()
  await closed(alice)
  await alice.getByRole('heading', { name: sample.name, exact: true }).waitFor()
  await button(alice, 'Delete secret').click()
  await button(alice, 'Delete for everyone').click()
  await closed(alice)
  assert.equal(await alice.getByText(sample.name, { exact: true }).count(), 0)

  const renamed = 'Archived team'
  await button(alice, 'Vault actions').click()
  await button(alice, 'Rename vault').click()
  await label(alice, 'Vault name').fill(renamed)
  await button(alice, 'Save name').click()
  await alice.getByRole('heading', { name: renamed, exact: true }).waitFor()
  await button(alice, 'Vault actions').click()
  await button(alice, 'Delete shared vault').click()
  const confirm = alice.getByRole('dialog').getByRole('textbox')
  await confirm.fill(vault)
  await button(alice, 'Delete permanently').click()
  await alice.getByRole('alert').waitFor()
  await confirm.fill(renamed)
  await button(alice, 'Delete permanently').click()
  await closed(alice)
  await refresh(alice)
  assert.equal(await alice.getByRole('button', { name: /Archived team/ }).count(), 0)
  for (const page of [alice, bob]) {
    await button(page, 'All secrets').click()
    await page.getByRole('heading', { name: 'All secrets', exact: true }).waitFor()
    assert.equal(await page.getByRole('button', { name: /Staging build/ }).count(), 0)
  }
}
