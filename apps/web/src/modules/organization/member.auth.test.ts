import { call } from '@orpc/server'
import { schema } from '@venuta/db'
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { member as memberRouter } from '#/modules/organization/member.router'
import { org } from '#/modules/organization/org.router'
import type { ORPCContext } from '#/orpc/procedures'
import { ownedOrg, signedInMember } from '#/testing/auth'

// The organization plugin holds these rules (its update-member-role, remove-member
// and leave endpoints); these tests pin them down for Venuta's roles.

/** The id of the context's Person's Member row in the Org. */
async function memberIdOf(context: ORPCContext, organizationId: string) {
  const session = await context.getAuth().api.getSession({ headers: context.headers })
  if (!session) throw new Error('Not signed in')
  const [row] = await context
    .getDb()
    .select({ id: schema.member.id })
    .from(schema.member)
    .where(
      and(
        eq(schema.member.personId, session.user.id),
        eq(schema.member.organizationId, organizationId),
      ),
    )
  if (!row) throw new Error('Not a Member')
  return row.id
}

async function roleOf(context: ORPCContext, organizationId: string, memberId: string) {
  const [row] = await context
    .getDb()
    .select({ role: schema.member.role })
    .from(schema.member)
    .where(and(eq(schema.member.id, memberId), eq(schema.member.organizationId, organizationId)))
  return row?.role
}

function changeRole(context: ORPCContext, organizationId: string, memberId: string, role: string) {
  return context.getAuth().api.updateMemberRole({
    // The plugin's types only know its default roles (admin, member, owner).
    body: { memberId, role: role as 'admin', organizationId },
    headers: context.headers,
  })
}

function remove(context: ORPCContext, organizationId: string, memberId: string) {
  return context.getAuth().api.removeMember({
    body: { memberIdOrEmail: memberId, organizationId },
    headers: context.headers,
  })
}

function leave(context: ORPCContext, organizationId: string) {
  return context
    .getAuth()
    .api.leaveOrganization({ body: { organizationId }, headers: context.headers })
}

/** An Org with an owner, plus a Member with `role` the actor may act on. */
async function orgWith(role: 'admin' | 'staff') {
  const acme = await ownedOrg()
  const target = await signedInMember(acme.orgId, role)
  return { ...acme, targetId: await memberIdOf(target, acme.orgId) }
}

/** Makes `context`'s Person a second owner of the Org, as its owner. */
async function promoteToOwner(owner: ORPCContext, organizationId: string, context: ORPCContext) {
  await changeRole(owner, organizationId, await memberIdOf(context, organizationId), 'owner')
}

const notAllowedToUpdate = { body: { code: 'YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_MEMBER' } }
const notAllowedToRemove = { body: { code: 'YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_MEMBER' } }

describe("changing a Member's role", () => {
  it.each([
    ['staff', 'admin'],
    ['admin', 'staff'],
    ['admin', 'owner'],
  ] as const)('lets an owner change %s to %s', async (from, to) => {
    const { owner, orgId, targetId } = await orgWith(from)

    await changeRole(owner, orgId, targetId, to)

    expect(await roleOf(owner, orgId, targetId)).toBe(to)
  })

  it.each([
    ['staff', 'admin'],
    ['admin', 'staff'],
  ] as const)('lets an admin change %s to %s', async (from, to) => {
    const { owner, orgId, targetId } = await orgWith(from)
    const admin = await signedInMember(orgId, 'admin')

    await changeRole(admin, orgId, targetId, to)

    expect(await roleOf(owner, orgId, targetId)).toBe(to)
  })

  it('refuses an admin promoting anyone to owner', async () => {
    const { owner, orgId, targetId } = await orgWith('staff')
    const admin = await signedInMember(orgId, 'admin')

    await expect(changeRole(admin, orgId, targetId, 'owner')).rejects.toMatchObject(
      notAllowedToUpdate,
    )
    expect(await roleOf(owner, orgId, targetId)).toBe('staff')
  })

  it("refuses an admin changing an owner's role", async () => {
    const { owner, orgId } = await ownedOrg()
    const admin = await signedInMember(orgId, 'admin')
    const ownerId = await memberIdOf(owner, orgId)

    await expect(changeRole(admin, orgId, ownerId, 'staff')).rejects.toMatchObject(
      notAllowedToUpdate,
    )
    expect(await roleOf(owner, orgId, ownerId)).toBe('owner')
  })

  it('refuses staff', async () => {
    const { owner, orgId, targetId } = await orgWith('staff')
    const staff = await signedInMember(orgId, 'staff')

    await expect(changeRole(staff, orgId, targetId, 'admin')).rejects.toMatchObject(
      notAllowedToUpdate,
    )
    expect(await roleOf(owner, orgId, targetId)).toBe('staff')
  })
})

describe('removing a Member', () => {
  it.each([
    ['owner', 'admin'],
    ['owner', 'staff'],
    ['admin', 'admin'],
    ['admin', 'staff'],
  ] as const)('lets an %s remove an %s', async (actorRole, targetRole) => {
    const { owner, orgId, targetId } = await orgWith(targetRole)
    const actor = actorRole === 'owner' ? owner : await signedInMember(orgId, 'admin')

    await remove(actor, orgId, targetId)

    expect(await roleOf(owner, orgId, targetId)).toBeUndefined()
  })

  it('refuses an admin removing an owner', async () => {
    const { owner, orgId } = await ownedOrg()
    const admin = await signedInMember(orgId, 'admin')
    const ownerId = await memberIdOf(owner, orgId)

    await expect(remove(admin, orgId, ownerId)).rejects.toMatchObject({ status: 'BAD_REQUEST' })
    expect(await roleOf(owner, orgId, ownerId)).toBe('owner')
  })

  it('refuses staff', async () => {
    const { owner, orgId, targetId } = await orgWith('staff')
    const staff = await signedInMember(orgId, 'staff')

    await expect(remove(staff, orgId, targetId)).rejects.toMatchObject(notAllowedToRemove)
    expect(await roleOf(owner, orgId, targetId)).toBe('staff')
  })

  it("refuses the removed Person the Org's procedures at once, as if it didn't exist", async () => {
    const { owner, orgId, slug } = await ownedOrg()
    const staff = await signedInMember(orgId, 'staff')

    await remove(owner, orgId, await memberIdOf(staff, orgId))

    await expect(call(org.get, { orgSlug: slug }, { context: staff })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
  })
})

describe('leaving an Org', () => {
  it("refuses the leaver the Org's procedures at once, as if it didn't exist", async () => {
    const { orgId, slug } = await ownedOrg()
    const admin = await signedInMember(orgId, 'admin')

    await leave(admin, orgId)

    await expect(
      call(memberRouter.listOfOrg, { orgSlug: slug }, { context: admin }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})

describe('an Org keeps at least one owner', () => {
  const lastOwnerRefused = { status: 'BAD_REQUEST' }

  it.each([
    [
      'demoting',
      (owner: ORPCContext, orgId: string, id: string) => changeRole(owner, orgId, id, 'admin'),
    ],
    ['removing', (owner: ORPCContext, orgId: string, id: string) => remove(owner, orgId, id)],
    ['leaving as', (owner: ORPCContext, orgId: string) => leave(owner, orgId)],
  ])('refuses %s the last owner', async (_, act) => {
    const { owner, orgId } = await ownedOrg()
    const ownerId = await memberIdOf(owner, orgId)

    await expect(act(owner, orgId, ownerId)).rejects.toMatchObject(lastOwnerRefused)
    expect(await roleOf(owner, orgId, ownerId)).toBe('owner')
  })

  it('lets an owner step down or leave once another owner remains', async () => {
    const { owner, orgId } = await ownedOrg()
    const second = await signedInMember(orgId, 'admin')
    await promoteToOwner(owner, orgId, second)
    const ownerId = await memberIdOf(owner, orgId)

    await changeRole(owner, orgId, ownerId, 'admin')
    await leave(owner, orgId)

    expect(await roleOf(second, orgId, ownerId)).toBeUndefined()
    expect(await roleOf(second, orgId, await memberIdOf(second, orgId))).toBe('owner')
  })
})
