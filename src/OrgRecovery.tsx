import { useState } from 'react'
import { Download, FileUp } from 'lucide-react'
import { maxBackupSize } from './backup.ts'
import { messageFor, Problem } from './controls.tsx'
import { openRecovery, recoveryFile } from './orgRecovery.ts'
import type { Space } from './space.ts'
import { identity, Notice, type Entry } from './vault.ts'

type Props = {
  space: Space
  busy: boolean
  read: () => Promise<Space>
  restore: (rows: Entry[]) => Promise<void>
  done: () => void
}

export function OrgRecovery({ space, busy, read, restore, done }: Props) {
  const [importing, setImporting] = useState(false)
  const [preview, setPreview] = useState<Entry[]>([])
  const [selected, setSelected] = useState<number[]>([])
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const disabled = busy || pending

  function changeMode() {
    setImporting(!importing)
    setPreview([])
    setSelected([])
    setError('')
  }
  async function run(work: () => Promise<void>) {
    if (disabled) return
    setPending(true)
    setError('')
    try { await work() }
    catch (err) { setError(messageFor(err, 'Could not complete recovery. Check your file and connection.')) }
    finally { setPending(false) }
  }

  async function submit(form: HTMLFormElement) {
    const fields = new FormData(form)
    const phrase = String(fields.get('phrase'))
    if (importing) {
      const file = fields.get('file')
      if (!(file instanceof File) || !file.name.toLowerCase().endsWith('.locksmith-work') || file.size > maxBackupSize) {
        throw new Notice('Choose a .locksmith-work backup up to 50 MB.')
      }
      const buffer = await file.arrayBuffer()
      if (!form.isConnected) return
      const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer)
      setPreview(openRecovery(text, phrase))
      return
    }
    if (phrase.trim().length < 16) throw new Notice('Use a recovery passphrase of at least 16 characters.')
    if (phrase !== fields.get('confirm')) throw new Notice('The recovery passphrases do not match.')
    const current = await read()
    if (!form.isConnected) return
    if (current.id !== space.id || current.rev !== space.rev) {
      throw new Notice('The vault changed. Refresh and review the latest entries before backing up.')
    }
    const contents = recoveryFile(current.entries, phrase)
    const url = URL.createObjectURL(new Blob([contents], { type: 'application/octet-stream' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'Locksmith-work-' + new Date().toISOString().slice(0, 10) + '.locksmith-work'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    done()
  }

  const known = new Set(space.entries.map(identity))
  const available = preview.map((entry, index) => {
    const key = identity(entry)
    const duplicate = known.has(key)
    known.add(key)
    return { entry, index, duplicate }
  })
  const chosen = available.filter(({ duplicate, index }) => !duplicate && selected.includes(index))

  return <div className="stack">
    <p><strong><bdi>{space.name}</bdi></strong> · Entries only. Membership and access rules stay separate.</p>
    {preview.length ? <>
      <p className="warn">Everyone with read access to <bdi>{space.name}</bdi> can see the restored entries, including notes. Existing matches are skipped.</p>
      <div className="preview">
        {available.map(({ entry, index, duplicate }) => <label key={index} className="check-row">
          <input type="checkbox" disabled={disabled || duplicate} checked={!duplicate && selected.includes(index)}
            onChange={e => setSelected(e.target.checked ? [...selected, index] : selected.filter(i => i !== index))} />
          <span><bdi>{entry.name}</bdi><small>{entry.service} · {entry.environment}
            {entry.account && ' · ' + entry.account}{duplicate && ' · Already present'}</small></span>
        </label>)}
      </div>
      <button type="button" className="primary" disabled={disabled || !chosen.length}
        onClick={() => void run(() => restore(chosen.map(item => item.entry)))}>
        Restore selected ({chosen.length})
      </button>
    </> : <form key={String(importing)} className="stack" autoComplete="off" onSubmit={event => {
      event.preventDefault()
      const form = event.currentTarget
      void run(() => submit(form))
    }}>
      {importing
        ? <label>Work backup file<input type="file" name="file" accept=".locksmith-work" required /></label>
        : <p className="hint">Choose a separate passphrase of at least 16 characters. Keep it apart from the file with your organization's recovery contacts. Any holder of both can read every entry in this backup.</p>}
      <label>Recovery passphrase<input type="password" name="phrase" required minLength={importing ? 1 : 16}
        maxLength={1024} autoComplete={importing ? 'off' : 'new-password'} /></label>
      {!importing && <label>Confirm recovery passphrase<input type="password" name="confirm" required
        maxLength={1024} autoComplete="new-password" /></label>}
      {importing
        ? <button className="primary" disabled={disabled}><FileUp />Preview entries</button>
        : <button className="primary" disabled={disabled || !space.entries.length}><Download />Download work backup</button>}
      {!importing && !space.entries.length && <p className="hint">This vault is empty. Add an entry or restore a work backup.</p>}
    </form>}
    <Problem message={error} />
    <button type="button" className="link" disabled={disabled} onClick={changeMode}>
      {importing ? 'Back to export' : 'Restore work backup'}
    </button>
  </div>
}
