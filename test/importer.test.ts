import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseImport } from '../src/importer.ts'

function env(input: string) {
  return parseImport(input, 'env', '.env')
}

test('whole files keep the byte-equivalent UTF-8 text, including final newlines and BOM', () => {
  const samples = [
    ['fixture.pem', '-----BEGIN FIXTURE-----\r\ntest==\r\n-----END FIXTURE-----\r\n'],
    ['fixture.json', '\uFEFF{\n  "sample": "🗝️"\n}\n'],
    ['fixture.txt', '  first\n\nlast  '],
  ]
  for (const [name, value] of samples) {
    assert.deepEqual(parseImport(value, 'file', name), [{ name, value }])
  }
})

test('dotenv handles export, whitespace, quoted comments, equals and literal references', () => {
  const input = [
    '\uFEFF  # header',
    '\t export A = fixture==  # comment',
    '',
    'B="  # valid =  " # another comment',
    "C='a\\nb'",
    'D=$(example) $A',
    'E=$' + '{A}',
  ]
  assert.deepEqual(env(input.join('\n')), [
    { name: 'A', value: 'fixture==' },
    { name: 'B', value: '  # valid =  ' },
    { name: 'C', value: 'a\\nb' },
    { name: 'D', value: '$(example) $A' },
    { name: 'E', value: '$' + '{A}' },
  ])
})

test('quoted multiline values preserve original line endings and double-quote escapes', () => {
  const input = 'A="first\r\n# part\r\nB=inner\r\nlast"\r\nB="x\\n\\"test\\"\\\\\\t"\r\n'
  assert.deepEqual(env(input), [
    { name: 'A', value: 'first\r\n# part\r\nB=inner\r\nlast' },
    { name: 'B', value: 'x\n"test"\\\t' },
  ])
})

test('ambiguous input stops the import and reports only the line, never names or values', () => {
  for (const bad of [
    'MISSING ASSIGNMENT',
    '2INVALID=example',
    'X="no close',
    "X='valid' extra",
    'X=example#ambiguous',
    'X="\\unsupported"',
    'X=continued\\',
    "X=''",
    'X= # empty',
  ]) {
    assert.throws(() => env('START="first\nsecond"\n' + bad), {
      message: 'Check the assignment on line 3.',
    })
  }
  assert.throws(() => env('EXAMPLE=one\nexport EXAMPLE=two'), {
    message: 'Duplicate variable on line 2.',
  })
  assert.throws(() => env('# no entries'), /No assignments/)
})

test('limits apply to UTF-8 bytes and item counts, and reject binary or empty input', () => {
  const text = 'ñ'.repeat(128 * 1024)
  assert.equal(parseImport(text, 'file', 'sample')[0].value.length, text.length)
  assert.throws(() => parseImport(text + 'x', 'file', 'sample'), /256 KiB/)
  const lines = Array.from({ length: 200 }, (_, i) => 'NAME_' + i + '=sample').join('\n')
  assert.equal(env(lines).length, 200)
  assert.throws(() => env(lines + '\nTOO_MANY=sample'), /200 entries/)
  for (const bad of ['\0data', '\uD800', ' \n']) {
    assert.throws(() => parseImport(bad, 'file', 'sample'), /UTF-8/)
  }
})
