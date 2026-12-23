import { type Column, type SQL, sql } from 'drizzle-orm'

/** Whether `column` contains `text` as typed, ignoring case, including a Greek final sigma. */
export function contains(column: Column, text: string): SQL {
  const fold = (value: Column | string): SQL => sql`replace(lower(${value}), 'ς', 'σ')`
  return sql`strpos(${fold(column)}, ${fold(text)}) > 0`
}
