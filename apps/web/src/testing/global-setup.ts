import { createTestDatabase } from '@venuta/db/testing'
import type { TestProject } from 'vitest/node'

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string
  }
}

/** One fresh, migrated database per test run; dropped afterwards. */
export default async function setup(project: TestProject) {
  const database = await createTestDatabase()
  project.provide('databaseUrl', database.url)
  return () => database.drop()
}
