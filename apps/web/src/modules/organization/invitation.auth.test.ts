import { call } from '@orpc/server'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { org } from '#/modules/organization/org.router'
import type { ORPCContext } from '#/orpc/procedures'
import {
  authPost,
  createBurstAuth,
  createTestAuth,
  emailOf,
  lastLinkSentTo,
  newClientIp,
  newSignUp,
  ownedOrg,
  sentTo,
  signedInMember,
  signedInPerson,
  testBaseUrl,
} from '#/testing/auth'

/** Invites `email` to the Org as the context's Person, through Better Auth's endpoint. */
function invite(
  context: ORPCContext,
  organizationId: string,
  email: string,
  role: string | string[],
) {
  return context.getAuth().api.createInvitation({
    // The plugin's types only know its default roles (admin, member, owner).
    body: { email, role: role as 'admin', organizationId },
    headers: context.headers,
  })
}

function accept(context: ORPCContext, invitationId: string) {
  return context
    .getAuth()
    .api.acceptInvitation({ body: { invitationId }, headers: context.headers })
}

function decline(context: ORPCContext, invitationId: string) {
  return context
    .getAuth()
    .api.rejectInvitation({ body: { invitationId }, headers: context.headers })
}

function revoke(context: ORPCContext, invitationId: string) {
  return context
    .getAuth()
    .api.cancelInvitation({ body: { invitationId }, headers: context.headers })
}

async function invitationsOf(context: ORPCContext, orgId: string) {
  return context
    .getDb()
    .select()
    .from(schema.invitation)
    .where(eq(schema.invitation.organizationId, orgId))
}

/** The invitation id in the link of the last invitation email sent to `email`. */
function emailedInvitationId(mailer: Parameters<typeof sentTo>[0], email: string) {
  const link = lastLinkSentTo(mailer, email)
  expect(link).toMatch(new RegExp(`^${testBaseUrl}/invitations/[^/]+$`))
  return link.split('/').at(-1) as string
}

describe('inviting a Member', () => {
  it.each([
    ['admin', 'as an admin.'],
    ['staff', 'as staff.'],
  ] as const)('emails someone invited as %s a link, the role and the 48 hours, but no Org or inviter', async (role, asRole) => {
    const { owner, mailer, orgId } = await ownedOrg()
    const email = newSignUp().email

    const invitation = await invite(owner, orgId, email, role)

    const [sent, ...others] = sentTo(mailer, email)
    expect(others).toEqual([])
    expect(sent?.subject).toBe("You're invited to join an organization on Venuta")
    expect(emailedInvitationId(mailer, email)).toBe(invitation.id)
    expect(sent?.text).toContain(asRole)
    expect(sent?.text).toContain('The invitation works for 48 hours.')
    expect(sent?.html).toContain(`<b>${role}</b>`)
    expect(JSON.stringify(sent)).not.toMatch(/Acme|Owner/)
  })

  it('lets an admin invite', async () => {
    const { orgId } = await ownedOrg()
    const admin = await signedInMember(orgId, 'admin')
    const email = newSignUp().email

    await expect(invite(admin, orgId, email, 'staff')).resolves.toMatchObject({
      email,
      role: 'staff',
      status: 'pending',
    })
  })

  it('expires the invitation after 48 hours', async () => {
    const { owner, orgId } = await ownedOrg()
    const before = Date.now()

    const invitation = await invite(owner, orgId, newSignUp().email, 'admin')

    const hours = (new Date(invitation.expiresAt).getTime() - before) / 3_600_000
    expect(hours).toBeCloseTo(48, 1)
  })

  it('refuses staff and creates no invitation', async () => {
    const { orgId } = await ownedOrg()
    const staff = await signedInMember(orgId, 'staff')

    await expect(invite(staff, orgId, newSignUp().email, 'staff')).rejects.toMatchObject({
      status: 'FORBIDDEN',
    })
    expect(await invitationsOf(staff, orgId)).toEqual([])
  })

  it.each([
    ['owner', 'owner'],
    ['owner among other roles', ['admin', 'owner']],
    ['two roles', ['admin', 'staff']],
  ])('refuses the role %s, even from the owner, and sends nothing', async (_, role) => {
    const { owner, mailer, orgId } = await ownedOrg()

    await expect(invite(owner, orgId, newSignUp().email, role)).rejects.toMatchObject({
      status: 'BAD_REQUEST',
      body: { code: 'INVITATION_ROLE_NOT_ALLOWED' },
    })
    expect(await invitationsOf(owner, orgId)).toEqual([])
    expect(mailer.sent).toEqual([])
  })

  it('emails an address at most 3 times an hour across all Orgs, and still creates the 4th invitation', async () => {
    const first = await ownedOrg()
    const second = await ownedOrg()
    const third = await ownedOrg()
    const fourth = await ownedOrg()
    const email = newSignUp().email

    await invite(first.owner, first.orgId, email, 'staff')
    await invite(second.owner, second.orgId, email.toUpperCase(), 'staff')
    await invite(third.owner, third.orgId, email, 'admin')
    await invite(fourth.owner, fourth.orgId, email, 'staff')

    const orgs = [first, second, third, fourth]
    expect(orgs.map(({ mailer }) => sentTo(mailer, email).length)).toEqual([1, 1, 1, 0])
    expect(await invitationsOf(fourth.owner, fourth.orgId)).toEqual([
      expect.objectContaining({ email, status: 'pending' }),
    ])
  })

  it('emails an address at most 3 times when many invitations from different Orgs arrive at once', async () => {
    const orgs = [await ownedOrg(), await ownedOrg()]
    const { auth, mailer } = createBurstAuth()
    const email = newSignUp().email

    const responses = await mailer.burst(
      Array.from({ length: 10 }, () => orgs)
        .flat()
        .map(({ owner, orgId }) => () => {
          const body = { email, role: 'staff', organizationId: orgId }
          const path = '/organization/invite-member'
          return authPost(auth, path, body, newClientIp(), owner.headers)
        }),
    )

    expect(new Set(responses.map(({ status }) => status))).toEqual(new Set([200]))
    expect(sentTo(mailer, email)).toHaveLength(3)
  })

  it('does not count an email that fails', async () => {
    const { owner, mailer, orgId } = await ownedOrg()
    const email = newSignUp().email
    const failing = createTestAuth()
    failing.mailer.failFor(email)
    await invite(owner, orgId, email, 'staff')
    await invite(owner, orgId, email, 'staff')
    await invite({ ...owner, getAuth: () => failing.auth }, orgId, email, 'staff')

    await invite(owner, orgId, email, 'staff')

    expect(sentTo(mailer, email)).toHaveLength(3)
  })

  it('replaces the pending invitation when the address is invited again, so the old one can no longer be accepted', async () => {
    const { owner, orgId, slug } = await ownedOrg()
    const invitee = await signedInPerson('Invitee')
    const email = await emailOf(invitee)
    const old = await invite(owner, orgId, email, 'staff')

    const replacement = await invite(owner, orgId, email, 'admin')

    expect(await invitationsOf(owner, orgId)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: old.id, status: 'canceled' }),
        expect.objectContaining({ id: replacement.id, status: 'pending' }),
      ]),
    )
    await expect(accept(invitee, old.id)).rejects.toMatchObject({
      status: 'BAD_REQUEST',
      body: { code: 'INVITATION_NOT_FOUND' },
    })
    await accept(invitee, replacement.id)
    expect(await call(org.get, { orgSlug: slug }, { context: invitee })).toMatchObject({
      role: 'admin',
    })
  })
})

describe('accepting an invitation', () => {
  it.each([
    'admin',
    'staff',
  ] as const)('makes the invited Person a Member with the role %s', async (role) => {
    const { owner, mailer, orgId, slug } = await ownedOrg()
    const invitee = await signedInPerson('Invitee')
    const email = await emailOf(invitee)
    await invite(owner, orgId, email, role)

    await accept(invitee, emailedInvitationId(mailer, email))

    expect(await call(org.get, { orgSlug: slug }, { context: invitee })).toMatchObject({
      role,
    })
  })

  it('refuses a Person with another email address', async () => {
    const { owner, orgId, slug } = await ownedOrg()
    const invitation = await invite(owner, orgId, newSignUp().email, 'admin')
    const stranger = await signedInPerson('Stranger')

    await expect(accept(stranger, invitation.id)).rejects.toMatchObject({ status: 'FORBIDDEN' })
    await expect(call(org.get, { orgSlug: slug }, { context: stranger })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
  })

  it.each([
    [
      'expired',
      async (context: ORPCContext, invitationId: string) => {
        await context
          .getDb()
          .update(schema.invitation)
          .set({ expiresAt: new Date(Date.now() - 1000) })
          .where(eq(schema.invitation.id, invitationId))
      },
    ],
    ['revoked', (context: ORPCContext, invitationId: string) => revoke(context, invitationId)],
  ])('refuses an %s invitation', async (_, makeUnusable) => {
    const { owner, orgId, slug } = await ownedOrg()
    const invitee = await signedInPerson('Invitee')
    const invitation = await invite(owner, orgId, await emailOf(invitee), 'admin')
    await makeUnusable(owner, invitation.id)

    await expect(accept(invitee, invitation.id)).rejects.toMatchObject({
      status: 'BAD_REQUEST',
      body: { code: 'INVITATION_NOT_FOUND' },
    })
    await expect(call(org.get, { orgSlug: slug }, { context: invitee })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
  })
})

describe('declining an invitation', () => {
  it('marks it rejected, and it can no longer be accepted', async () => {
    const { owner, orgId, slug } = await ownedOrg()
    const invitee = await signedInPerson('Invitee')
    const invitation = await invite(owner, orgId, await emailOf(invitee), 'admin')

    await decline(invitee, invitation.id)

    expect(await invitationsOf(owner, orgId)).toEqual([
      expect.objectContaining({ id: invitation.id, status: 'rejected' }),
    ])
    await expect(accept(invitee, invitation.id)).rejects.toMatchObject({
      status: 'BAD_REQUEST',
      body: { code: 'INVITATION_NOT_FOUND' },
    })
    await expect(call(org.get, { orgSlug: slug }, { context: invitee })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
  })
})

describe('revoking an invitation', () => {
  it('refuses staff and leaves it pending', async () => {
    const { owner, orgId } = await ownedOrg()
    const invitation = await invite(owner, orgId, newSignUp().email, 'admin')
    const staff = await signedInMember(orgId, 'staff')

    await expect(revoke(staff, invitation.id)).rejects.toMatchObject({ status: 'FORBIDDEN' })
    expect(await invitationsOf(owner, orgId)).toEqual([
      expect.objectContaining({ status: 'pending' }),
    ])
  })
})
