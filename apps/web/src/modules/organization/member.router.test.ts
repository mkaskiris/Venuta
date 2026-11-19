import { call } from '@orpc/server'
import { schema } from '@venuta/db'
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { profile } from '#/modules/identity/profile.router'
import type { ORPCContext } from '#/orpc/procedures'
import { emailOf, ownedOrg, personByEmail, signedInMember, signedInPerson } from '#/testing/auth'
import { member } from './member.router'

/** Sets when the Person became a Member, so the oldest-first order doesn't depend on timing. */
async function joinedMinutesAgo(context: ORPCContext, organizationId: string, minutes: number) {
  const session = await context.getAuth().api.getSession({ headers: context.headers })
  if (!session) throw new Error('Not signed in')
  await context
    .getDb()
    .update(schema.member)
    .set({ createdAt: new Date(Date.now() - minutes * 60_000) })
    .where(
      and(
        eq(schema.member.personId, session.user.id),
        eq(schema.member.organizationId, organizationId),
      ),
    )
  return session.user.email
}

describe("member.listOfOrg: an Org's Members", () => {
  it("lists each Member's name, email and role", async () => {
    const { owner, orgId, slug } = await ownedOrg()
    const staff = await signedInMember(orgId, 'staff')

    const page = await call(member.listOfOrg, { orgSlug: slug }, { context: owner })

    expect(page.nextCursor).toBeNull()
    expect(page.items).toEqual([
      {
        id: expect.any(String),
        personId: expect.any(String),
        name: 'Owner',
        email: await emailOf(owner),
        role: 'owner',
      },
      {
        id: expect.any(String),
        personId: expect.any(String),
        name: 'An staff',
        email: await emailOf(staff),
        role: 'staff',
      },
    ])
  })

  it("shows a Member's Profile name, not the name they signed up with", async () => {
    const { owner, slug } = await ownedOrg()
    await call(profile.update, { name: 'Ada King' }, { context: owner })

    const page = await call(member.listOfOrg, { orgSlug: slug }, { context: owner })

    expect(page.items.map((item) => item.name)).toEqual(['Ada King'])
  })

  it('shows a Member without a Profile by the name their Profile would start with', async () => {
    const { owner, orgId, slug } = await ownedOrg()
    const staff = await signedInMember(orgId, 'staff')
    const staffEmail = await emailOf(staff)
    const db = owner.getDb()
    await db.update(schema.person).set({ name: ' ' }).where(eq(schema.person.email, staffEmail))
    const person = await personByEmail(db, staffEmail)
    await db.delete(schema.profile).where(eq(schema.profile.personId, person?.id ?? ''))

    const page = await call(member.listOfOrg, { orgSlug: slug }, { context: owner })

    expect(page.items.map((item) => item.name)).toEqual(['Owner', staffEmail.split('@')[0]])
  })

  it('pages through them, oldest first, without repeats', async () => {
    const { owner, orgId, slug } = await ownedOrg()
    const joined = [await joinedMinutesAgo(owner, orgId, 10)]
    for (let i = 0; i < 4; i++) {
      const staff = await signedInMember(orgId, 'staff')
      joined.push(await joinedMinutesAgo(staff, orgId, 9 - i))
    }

    const pages = []
    let cursor: string | undefined
    do {
      const page = await call(
        member.listOfOrg,
        { orgSlug: slug, limit: 2, cursor },
        { context: owner },
      )
      pages.push(page.items.map((item) => item.email))
      cursor = page.nextCursor ?? undefined
    } while (cursor)

    expect(pages).toEqual([joined.slice(0, 2), joined.slice(2, 4), joined.slice(4)])
  })

  it("never lists another Org's Members, even with their cursor", async () => {
    const acme = await ownedOrg()
    const other = await ownedOrg()
    const theirs = await call(member.listOfOrg, { orgSlug: other.slug }, { context: other.owner })

    const page = await call(member.listOfOrg, { orgSlug: acme.slug }, { context: acme.owner })
    const withTheirCursor = await call(
      member.listOfOrg,
      { orgSlug: acme.slug, cursor: theirs.items[0]?.id },
      { context: acme.owner },
    )

    expect(page.items.map((item) => item.email)).toEqual([await emailOf(acme.owner)])
    expect(withTheirCursor.items).toEqual([])
  })

  it('lets an admin list them', async () => {
    const { orgId, slug } = await ownedOrg()
    const admin = await signedInMember(orgId, 'admin')

    const page = await call(member.listOfOrg, { orgSlug: slug }, { context: admin })

    expect(page.items.map((item) => item.role)).toEqual(['owner', 'admin'])
  })

  it('refuses staff', async () => {
    const { orgId, slug } = await ownedOrg()
    const staff = await signedInMember(orgId, 'staff')

    await expect(
      call(member.listOfOrg, { orgSlug: slug }, { context: staff }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

  it('refuses a Person who is not a Member, as for an unknown Org', async () => {
    const { slug } = await ownedOrg()
    const stranger = await signedInPerson('Stranger')

    await expect(
      call(member.listOfOrg, { orgSlug: slug }, { context: stranger }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})
