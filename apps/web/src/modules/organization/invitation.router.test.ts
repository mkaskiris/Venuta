import { call } from '@orpc/server'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import {
  createTestAuth,
  emailOf,
  newSignUp,
  ownedOrg,
  signedInMember,
  signedInPerson,
  testContext,
} from '#/testing/auth'
import { invitation } from './invitation.router'

/** Invites `email` to the Org as the context's Person, through Better Auth's endpoint. */
function invite(context: ORPCContext, organizationId: string, email: string, role = 'staff') {
  return context.getAuth().api.createInvitation({
    // The plugin's types only know its default roles (admin, member, owner).
    body: { email, role: role as 'admin', organizationId },
    headers: context.headers,
  })
}

/** Moves an invitation out of the open state, as answering, revoking or time would. */
function setInvitation(
  context: ORPCContext,
  id: string,
  fields: { status?: string; expiresAt?: Date; createdAt?: Date },
) {
  return context.getDb().update(schema.invitation).set(fields).where(eq(schema.invitation.id, id))
}

/** Distinct creation times, so the newest-first order doesn't depend on timing. */
function minutesAgo(minutes: number) {
  return new Date(Date.now() - minutes * 60_000)
}

const closedStates = [
  ['accepted', { status: 'accepted' }],
  ['canceled', { status: 'canceled' }],
  ['rejected', { status: 'rejected' }],
  ['expired', { expiresAt: new Date(Date.now() - 1000) }],
] as const

describe("invitation.listOfOrg: an Org's open invitations", () => {
  it('lists only pending, unexpired invitations', async () => {
    const { owner, orgId, slug } = await ownedOrg()
    const open = await invite(owner, orgId, newSignUp().email, 'admin')
    for (const [, fields] of closedStates) {
      const closed = await invite(owner, orgId, newSignUp().email)
      await setInvitation(owner, closed.id, fields)
    }

    const page = await call(invitation.listOfOrg, { orgSlug: slug }, { context: owner })

    expect(page).toEqual({
      items: [{ id: open.id, email: open.email, role: 'admin', expiresAt: open.expiresAt }],
      nextCursor: null,
    })
  })

  it('pages through them, newest first, without repeats', async () => {
    const { owner, orgId, slug } = await ownedOrg()
    const sent = []
    for (let i = 0; i < 5; i++) {
      const created = await invite(owner, orgId, newSignUp().email)
      await setInvitation(owner, created.id, { createdAt: minutesAgo(10 - i) })
      sent.push(created)
    }

    const first = await call(invitation.listOfOrg, { orgSlug: slug, limit: 2 }, { context: owner })
    const second = await call(
      invitation.listOfOrg,
      { orgSlug: slug, limit: 2, cursor: first.nextCursor ?? undefined },
      { context: owner },
    )
    const third = await call(
      invitation.listOfOrg,
      { orgSlug: slug, limit: 2, cursor: second.nextCursor ?? undefined },
      { context: owner },
    )

    expect([first, second, third].map((page) => page.items.map((item) => item.id))).toEqual([
      [sent[4]?.id, sent[3]?.id],
      [sent[2]?.id, sent[1]?.id],
      [sent[0]?.id],
    ])
    expect(third.nextCursor).toBeNull()
  })

  it("never lists another Org's invitations, even with its cursor", async () => {
    const acme = await ownedOrg()
    const other = await ownedOrg()
    const mine = await invite(acme.owner, acme.orgId, newSignUp().email)
    const theirs = await invite(other.owner, other.orgId, newSignUp().email)

    const page = await call(invitation.listOfOrg, { orgSlug: acme.slug }, { context: acme.owner })
    const withTheirCursor = await call(
      invitation.listOfOrg,
      { orgSlug: acme.slug, cursor: theirs.id },
      { context: acme.owner },
    )

    expect(page.items.map((item) => item.id)).toEqual([mine.id])
    expect(withTheirCursor.items).toEqual([])
  })

  it('lets an admin list them', async () => {
    const { owner, orgId, slug } = await ownedOrg()
    const sent = await invite(owner, orgId, newSignUp().email)
    const admin = await signedInMember(orgId, 'admin')

    const page = await call(invitation.listOfOrg, { orgSlug: slug }, { context: admin })

    expect(page.items.map((item) => item.id)).toEqual([sent.id])
  })

  it('refuses staff', async () => {
    const { owner, orgId, slug } = await ownedOrg()
    await invite(owner, orgId, newSignUp().email)
    const staff = await signedInMember(orgId, 'staff')

    await expect(
      call(invitation.listOfOrg, { orgSlug: slug }, { context: staff }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

  it('refuses a Person who is not a Member, as for an unknown Org', async () => {
    const { slug } = await ownedOrg()
    const stranger = await signedInPerson('Stranger')

    await expect(
      call(invitation.listOfOrg, { orgSlug: slug }, { context: stranger }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})

describe("invitation.listMine: the signed-in Person's open invitations", () => {
  it('lists only open invitations to their own address, with the Org', async () => {
    const acme = await ownedOrg()
    const other = await ownedOrg()
    const invitee = await signedInPerson('Invitee')
    const email = await emailOf(invitee)
    const open = await invite(acme.owner, acme.orgId, email.toUpperCase(), 'admin')
    await invite(acme.owner, acme.orgId, newSignUp().email)
    for (const [, fields] of closedStates) {
      const closed = await invite(other.owner, other.orgId, email)
      await setInvitation(other.owner, closed.id, fields)
    }

    const page = await call(invitation.listMine, {}, { context: invitee })

    expect(page).toEqual({
      items: [{ id: open.id, role: 'admin', orgName: 'Acme', orgSlug: acme.slug }],
      nextCursor: null,
    })
  })

  it('pages through them, newest first', async () => {
    const invitee = await signedInPerson('Invitee')
    const email = await emailOf(invitee)
    const sent = []
    for (let i = 0; i < 3; i++) {
      const { owner, orgId } = await ownedOrg()
      const created = await invite(owner, orgId, email)
      await setInvitation(owner, created.id, { createdAt: minutesAgo(10 - i) })
      sent.push(created)
    }

    const first = await call(invitation.listMine, { limit: 2 }, { context: invitee })
    const second = await call(
      invitation.listMine,
      { limit: 2, cursor: first.nextCursor ?? undefined },
      { context: invitee },
    )

    expect([first, second].map((page) => page.items.map((item) => item.id))).toEqual([
      [sent[2]?.id, sent[1]?.id],
      [sent[0]?.id],
    ])
    expect(second.nextCursor).toBeNull()
  })

  it('refuses anonymous calls', async () => {
    await expect(
      call(invitation.listMine, {}, { context: testContext(createTestAuth()) }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
  })
})
