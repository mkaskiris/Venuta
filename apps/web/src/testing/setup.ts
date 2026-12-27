import { afterAll, beforeEach } from 'vitest'
import { closeTestDb } from './db'
import { renewGuestEmails } from './guests'

beforeEach(renewGuestEmails)
afterAll(closeTestDb)
