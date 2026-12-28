import { useState } from 'react'
import { FileUp } from 'lucide-react'
import { emptySecret, messageFor, Problem } from './controls.tsx'
import { parseImport } from './importer.ts'
import { identity, Notice, type Entry, type Secret } from './vault.ts'
import { maxBackupSize, restoreBackup } from './backup.ts'

export function draft(secret: Secret): Entry {
  return { ...secret, id: '', rev: 0, favorite: false, updated: 0 }
}

export function ImportForm({ entries, save, busy }: {
  entries: Entry[], save: (entries: Entry[]) => Promise<void>, busy: boolean
}) {
  const [mode, setMode] = useState<'env' | 'file' | 'backup'>('env')
  const [rows, setRows] = useState<Entry[]>([])
  const [selected, setSelected] = useState<number[]>([])
  const [error, setError] = useState('')
  const known = new Set(entries.map(identity))
  const available = rows.map((entry, index) => {
    const key = identity(entry)
    const duplicate = known.has(key)
    known.add(key)
    return { entry, index, duplicate }
  })
  async function preview(form: HTMLFormElement) {
    const data = new FormData(form)
    const file = data.get('file') as File
    if (!file || file.size > (mode === 'backup' ? maxBackupSize : 262144)) {
      return setError(mode === 'backup' ? 'Choose a backup under 50 MB.' : 'Choose a file of 256 KiB or less.')
    }
    setError('')
    try {
      const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer())
      if (mode === 'backup') {
        const records = restoreBackup(text, String(data.get('passphrase')))
        setRows(records)
        return
      }
      const service = String(data.get('service')).trim()
      const environment = String(data.get('environment')).trim()
      if (!service || !environment) throw new Notice('Enter a service and environment.')
      let parsed
      try { parsed = parseImport(text, mode, file.name) }
      catch (err) { throw new Notice((err as Error).message) }
      setRows(parsed.map(row => draft({ ...emptySecret, ...row, service, environment, kind: 'Other' })))
    } catch (err) { setError(messageFor(err, 'Could not open this file. Check its format and try again.')) }
  }

  if (!rows.length) return <form className="stack" autoComplete="off" onSubmit={event => {
    event.preventDefault()
    void preview(event.currentTarget)
  }}>
    <p>Files are read in this browser. Verify each value against its provider before importing.</p>
    <label>Format<select value={mode} onChange={event => { setMode(event.target.value as typeof mode); setError('') }}>
      <option value="env">Environment file (.env)</option>
      <option value="file">Whole text file (PEM, JSON, TXT)</option>
      <option value="backup">Encrypted backup (.locksmith, .ttvault)</option>
    </select></label>
    <label>Local file<input name="file" type="file" required /></label>
    {mode === 'env' && <p className="hint">On Mac, press ⌘ ⇧ . in the file picker to show hidden .env files.</p>}
    {mode === 'backup'
      ? <label>Backup passphrase<input name="passphrase" type="password" required /></label>
      : <div className="pair">
        <label>Service<input name="service" required maxLength={256} /></label>
        <label>Environment<input name="environment" required maxLength={256} /></label>
      </div>}
    <Problem message={error} />
    <button className="primary"><FileUp />Preview entries</button>
  </form>
  return <div className="stack">
    <p>Choose verified recovery copies. Existing matches are skipped. Leave restricted and provider-only credentials with their providers.</p>
    <div className="preview">
      {available.map(({ entry, index, duplicate }) => <label className="check-row" key={index}>
        <input type="checkbox" disabled={duplicate} checked={!duplicate && selected.includes(index)}
          onChange={event => setSelected(event.target.checked ? [...selected, index] : selected.filter(i => i !== index))} />
        <span>{entry.name}<small>{entry.service} · {entry.environment}{duplicate ? ' · Already present' : ''}</small></span>
      </label>)}
    </div>
    <button className="primary" disabled={busy || !selected.length} onClick={() => save(selected.map(i => rows[i]))}>
      Import selected ({selected.length})
    </button>
  </div>
}
