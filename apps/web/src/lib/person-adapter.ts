import { AsyncLocalStorage } from 'node:async_hooks'
import { startingProfile } from '@venuta/core'
import { type Db, schema } from '@venuta/db'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'

type AdapterFactory = ReturnType<typeof drizzleAdapter>
type Adapter = ReturnType<AdapterFactory>
type TransactionAdapter = Parameters<Parameters<Adapter['transaction']>[0]>[0]
type Transaction = Parameters<Parameters<Db['transaction']>[0]>[0]

/**
 * Better Auth's Drizzle adapter, extended so that creating a Person also
 * creates their Profile, seeded with the Person's name and photo cleaned to the
 * Profile's rules, in the same database transaction: if the Profile can't be
 * written, no Person remains.
 *
 * Better Auth's `databaseHooks.user.create.after` runs after the commit, so it
 * can't give that guarantee. Instead we wrap the adapter's `create`, and find
 * the open Drizzle transaction through an AsyncLocalStorage that
 * `db.transaction` fills in.
 */
export function personAdapter(db: Db): AdapterFactory {
  const transactions = new AsyncLocalStorage<Transaction>()
  const trackedDb = new Proxy(db, {
    get(target, property, receiver) {
      if (property !== 'transaction') return Reflect.get(target, property, receiver)
      const transaction: Db['transaction'] = (run, config) =>
        target.transaction((tx) => transactions.run(tx, () => run(tx)), config)
      return transaction
    },
  })

  const factory = drizzleAdapter(trackedDb, {
    provider: 'pg',
    transaction: true,
    schema: {
      person: schema.person,
      authSession: schema.authSession,
      account: schema.account,
      verification: schema.verification,
      rateLimit: schema.rateLimit,
    },
  })

  return (options) => {
    const adapter = factory(options)

    const withProfiles = (trx: TransactionAdapter): TransactionAdapter => {
      // biome-ignore lint/suspicious/noExplicitAny: mirrors Better Auth's adapter signature
      async function create<T extends Record<string, any>, R = T>(args: {
        model: string
        data: Omit<T, 'id'>
        select?: string[]
        forceAllowId?: boolean
      }): Promise<R> {
        const created = await trx.create<T, R>(args)
        if (args.model === 'user') {
          const tx = transactions.getStore()
          if (!tx) throw new Error('Person created outside a transaction')
          // The Profile is what the app shows. It starts from the name and
          // photo person was given at sign-up, cleaned to the Profile's rules.
          const person = created as unknown as {
            id: string
            name: string
            email: string
            image: string | null
          }
          await tx
            .insert(schema.profile)
            .values({ personId: person.id, ...startingProfile(person) })
        }
        return created
      }
      return { ...trx, create }
    }

    // Override in place: Better Auth registers its runtime schema check against
    // this adapter object, so a copy would lose it.
    const { transaction, create } = adapter
    return Object.assign(adapter, {
      transaction: ((run) =>
        transaction((trx) => run(withProfiles(trx)))) satisfies Adapter['transaction'],
      // Outside a transaction, still create a Person and Profile together.
      create: ((args) =>
        args.model === 'user'
          ? transaction((trx) => withProfiles(trx).create(args))
          : create(args)) satisfies Adapter['create'],
    })
  }
}
