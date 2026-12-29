// Prints the date and the message of the last session as JSON. The Telegram message of Virtualyst uses it.
import { readFileSync } from 'node:fs'
import { parseCsv } from '../src/engine/bars.ts'
import { openBook, writeEntry } from '../src/engine/journal.ts'
import { messageOf } from '../src/engine/message.ts'

const read = (name: string) => parseCsv(readFileSync(new URL(`../public/data/${name}.csv`, import.meta.url), 'utf8'))
const data = { daily: read('daily'), vix: read('vix') }
const entry = writeEntry(openBook(data), data.daily.length - 1)
process.stdout.write(JSON.stringify({ date: entry.date, text: messageOf(entry) }))
