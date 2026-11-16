import { randomUUID } from 'node:crypto'
import { call } from '@orpc/server'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import {
  authPost,
  createTestAuth,
  signedInMember,
  signedInPerson,
  testContext,
} from '#/testing/auth'
import { org } from './org'

/** A valid slug no other test uses. */
function newSlug(prefix = 'org') {
  return `${prefix}-${randomUUID().slice(0, 8)}`
}

/** Creates an Org as the signed-in Person, through Better Auth's endpoint. */
function createOrg(context: ORPCContext, body: { name: string; slug: string }) {
  return context.getAuth().api.createOrganization({ body, headers: context.headers })
}

async function orgWithSlug(context: ORPCContext, slug: string) {
  const [row] = await context
    .getDb()
    .select()
    .from(schema.organization)
    .where(eq(schema.organization.slug, slug))
  return row
}

describe('creating an Org', () => {
  it('makes the creator its owner Member', async () => {
    const context = await signedInPerson('Ada Lovelace')
    const slug = newSlug('acme')

    const created = await createOrg(context, { name: 'Acme Events', slug })

    expect(await call(org.get, { orgSlug: slug }, { context })).toEqual({
      id: created?.id,
      name: 'Acme Events',
      slug,
      logo: null,
      role: 'owner',
    })
  })

  it('rejects a slug another Org has', async () => {
    const first = await signedInPerson('First')
    const second = await signedInPerson('Second')
    const slug = newSlug()
    await createOrg(first, { name: 'First Org', slug })

    await expect(createOrg(second, { name: 'Second Org', slug })).rejects.toMatchObject({
      status: 'BAD_REQUEST',
    })
    expect(await orgWithSlug(second, slug)).toMatchObject({ name: 'First Org' })
  })

  it.each([
    ['uppercase letters', 'Acme-Events'],
    ['a space', 'acme events'],
    ['fewer than 3 characters', 'ab'],
    ['the reserved word new', 'new'],
    ['an app route', 'sign-in'],
  ])('rejects a slug with %s and creates nothing', async (_, slug) => {
    const context = await signedInPerson('Grace')

    await expect(createOrg(context, { name: 'Acme', slug })).rejects.toMatchObject({
      status: 'BAD_REQUEST',
      body: { code: 'INVALID_ORG_SLUG' },
    })
    expect(await orgWithSlug(context, slug)).toBeUndefined()
  })

  it('stores the name trimmed', async () => {
    const context = await signedInPerson('Trim')
    const slug = newSlug()

    await createOrg(context, { name: '  Acme Events  ', slug })

    expect(await orgWithSlug(context, slug)).toMatchObject({ name: 'Acme Events' })
  })

  // Better Auth's own body schema already rejects an empty name, as a plain 400.
  it.each([
    ['empty', '', { status: 400 }],
    ['only whitespace', '   ', { status: 'BAD_REQUEST', body: { code: 'INVALID_ORG_NAME' } }],
    [
      'over 100 characters',
      'a'.repeat(101),
      { status: 'BAD_REQUEST', body: { code: 'INVALID_ORG_NAME' } },
    ],
  ])('rejects a name that is %s and creates nothing', async (_, name, error) => {
    const context = await signedInPerson('Grace')
    const slug = newSlug()

    await expect(createOrg(context, { name, slug })).rejects.toMatchObject(error)
    expect(await orgWithSlug(context, slug)).toBeUndefined()
  })

  it('rejects metadata and creates nothing', async () => {
    const context = await signedInPerson('Grace')
    const slug = newSlug()

    await expect(
      context.getAuth().api.createOrganization({
        body: { name: 'Acme', slug, metadata: { plan: 'pro' } },
        headers: context.headers,
      }),
    ).rejects.toMatchObject({
      status: 'BAD_REQUEST',
      body: { code: 'ORG_METADATA_NOT_SUPPORTED' },
    })
    expect(await orgWithSlug(context, slug)).toBeUndefined()
  })

  it.each([
    ['not a URL', 'acme.png'],
    ['a javascript: URL', 'javascript:alert(1)'],
  ])('rejects a logo that is %s and creates nothing', async (_, logo) => {
    const context = await signedInPerson('Grace')
    const slug = newSlug()

    await expect(
      context.getAuth().api.createOrganization({
        body: { name: 'Acme', slug, logo },
        headers: context.headers,
      }),
    ).rejects.toMatchObject({ status: 'BAD_REQUEST', body: { code: 'INVALID_ORG_LOGO' } })
    expect(await orgWithSlug(context, slug)).toBeUndefined()
  })

  it('stores a valid logo, trimmed', async () => {
    const context = await signedInPerson('Grace')
    const slug = newSlug()

    await context.getAuth().api.createOrganization({
      body: { name: 'Acme', slug, logo: '  https://example.com/acme.png  ' },
      headers: context.headers,
    })

    expect(await orgWithSlug(context, slug)).toMatchObject({
      logo: 'https://example.com/acme.png',
    })
  })

  it('refuses anonymous calls', async () => {
    const { auth } = createTestAuth()

    await expect(
      auth.api.createOrganization({
        body: { name: 'Acme', slug: newSlug() },
        headers: new Headers(),
      }),
    ).rejects.toMatchObject({ status: 'UNAUTHORIZED' })
  })
})

/** Creates an Org owned by a new signed-in Person; returns the owner's context and the Org. */
async function ownedOrg() {
  const owner = await signedInPerson('Owner')
  const slug = newSlug()
  const created = await createOrg(owner, { name: 'Acme', slug })
  if (!created) throw new Error('Org not created')
  return { owner, orgId: created.id, slug }
}

/** Edits the Org as the context's Person, through Better Auth's endpoint. */
function updateOrg(context: ORPCContext, organizationId: string, data: Record<string, unknown>) {
  return context
    .getAuth()
    .api.updateOrganization({ body: { organizationId, data }, headers: context.headers })
}

describe('editing an Org', () => {
  it('lets the owner change the name and logo, over HTTP', async () => {
    const { owner, orgId, slug } = await ownedOrg()

    const response = await authPost(
      owner.getAuth(),
      '/organization/update',
      {
        organizationId: orgId,
        data: { name: 'Acme Events', logo: 'https://example.com/acme.png' },
      },
      undefined,
      owner.headers,
    )

    expect(response.status).toBe(200)
    expect(await orgWithSlug(owner, slug)).toMatchObject({
      name: 'Acme Events',
      logo: 'https://example.com/acme.png',
    })
  })

  it('lets an admin change the name', async () => {
    const { orgId, slug } = await ownedOrg()
    const admin = await signedInMember(orgId, 'admin')

    await updateOrg(admin, orgId, { name: 'Renamed by admin' })

    expect(await orgWithSlug(admin, slug)).toMatchObject({ name: 'Renamed by admin' })
  })

  it('refuses staff and changes nothing', async () => {
    const { orgId, slug } = await ownedOrg()
    const staff = await signedInMember(orgId, 'staff')

    await expect(updateOrg(staff, orgId, { name: 'Renamed by staff' })).rejects.toMatchObject({
      status: 'FORBIDDEN',
    })
    expect(await orgWithSlug(staff, slug)).toMatchObject({ name: 'Acme' })
  })

  it('refuses anonymous calls', async () => {
    const { orgId } = await ownedOrg()
    const { auth } = createTestAuth()

    await expect(
      auth.api.updateOrganization({
        body: { organizationId: orgId, data: { name: 'Anonymous' } },
        headers: new Headers(),
      }),
    ).rejects.toMatchObject({ status: 'UNAUTHORIZED' })
  })

  it('stores the name trimmed', async () => {
    const { owner, orgId, slug } = await ownedOrg()

    await updateOrg(owner, orgId, { name: '  Acme Events  ' })

    expect(await orgWithSlug(owner, slug)).toMatchObject({ name: 'Acme Events' })
  })

  // Better Auth's own body schema already rejects an empty name, as a plain 400.
  it.each([
    ['empty', '', { status: 400 }],
    ['only whitespace', '   ', { status: 'BAD_REQUEST', body: { code: 'INVALID_ORG_NAME' } }],
    [
      'over 100 characters',
      'a'.repeat(101),
      { status: 'BAD_REQUEST', body: { code: 'INVALID_ORG_NAME' } },
    ],
  ])('rejects a name that is %s and changes nothing', async (_, name, error) => {
    const { owner, orgId, slug } = await ownedOrg()

    await expect(updateOrg(owner, orgId, { name })).rejects.toMatchObject(error)
    expect(await orgWithSlug(owner, slug)).toMatchObject({ name: 'Acme' })
  })

  // `/<slug>` links must keep working. A slug another Org has fails earlier, in
  // the plugin, with ORGANIZATION_SLUG_ALREADY_TAKEN.
  it.each([
    ['a free slug', () => newSlug('free')],
    ['its own slug', (own: string) => own],
  ])("rejects any slug, even the owner's, even %s", async (_, slugOf) => {
    const { owner, orgId, slug } = await ownedOrg()

    await expect(
      updateOrg(owner, orgId, { name: 'Renamed', slug: slugOf(slug) }),
    ).rejects.toMatchObject({ status: 'BAD_REQUEST', body: { code: 'ORG_SLUG_IMMUTABLE' } })
    expect(await orgWithSlug(owner, slug)).toMatchObject({ name: 'Acme' })
  })

  it('rejects metadata and changes nothing', async () => {
    const { owner, orgId, slug } = await ownedOrg()

    await expect(updateOrg(owner, orgId, { metadata: { plan: 'pro' } })).rejects.toMatchObject({
      status: 'BAD_REQUEST',
      body: { code: 'ORG_METADATA_NOT_SUPPORTED' },
    })
    expect(await orgWithSlug(owner, slug)).toMatchObject({ metadata: null })
  })

  it.each([
    ['not a URL', 'acme.png'],
    ['a javascript: URL', 'javascript:alert(1)'],
    ['over 2048 characters', `https://example.com/${'a'.repeat(2029)}`],
  ])('rejects a logo that is %s and changes nothing', async (_, logo) => {
    const { owner, orgId, slug } = await ownedOrg()

    await expect(updateOrg(owner, orgId, { logo })).rejects.toMatchObject({
      status: 'BAD_REQUEST',
      body: { code: 'INVALID_ORG_LOGO' },
    })
    expect(await orgWithSlug(owner, slug)).toMatchObject({ logo: null })
  })

  it('stores the logo trimmed', async () => {
    const { owner, orgId, slug } = await ownedOrg()

    await updateOrg(owner, orgId, { logo: '  https://example.com/acme.png  ' })

    expect(await orgWithSlug(owner, slug)).toMatchObject({ logo: 'https://example.com/acme.png' })
  })

  it('clears the logo when it is null', async () => {
    const { owner, orgId, slug } = await ownedOrg()
    await updateOrg(owner, orgId, { logo: 'http://localhost:9000/logos/acme.png' })

    await updateOrg(owner, orgId, { logo: null })

    expect(await orgWithSlug(owner, slug)).toMatchObject({ logo: null })
  })
})

describe('org.get', () => {
  it('refuses anonymous calls', async () => {
    await expect(
      call(org.get, { orgSlug: 'acme' }, { context: testContext(createTestAuth()) }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
  })

  it("answers a Person in Org A with NOT_FOUND for Org B, as for an Org that doesn't exist", async () => {
    const a = await signedInPerson('Member of A')
    const b = await signedInPerson('Member of B')
    const slugA = newSlug('a')
    const slugB = newSlug('b')
    await createOrg(a, { name: 'Org A', slug: slugA })
    await createOrg(b, { name: 'Org B', slug: slugB })

    const otherOrg = call(org.get, { orgSlug: slugB }, { context: a })
    const unknownOrg = call(org.get, { orgSlug: newSlug('none') }, { context: a })

    await expect(otherOrg).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(unknownOrg).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await otherOrg.catch((e) => e.toJSON())).toEqual(
      await unknownOrg.catch((e) => e.toJSON()),
    )
  })
})

describe('org.list', () => {
  it("lists only the Person's own Orgs, by name", async () => {
    const context = await signedInPerson('Member of two')
    const stranger = await signedInPerson('Stranger')
    const zeta = newSlug('zeta')
    const alpha = newSlug('alpha')
    await createOrg(context, { name: 'Zeta Summit', slug: zeta })
    await createOrg(context, { name: 'Alpha Meetup', slug: alpha })
    await createOrg(stranger, { name: 'Not mine', slug: newSlug() })

    expect(await call(org.list, undefined, { context })).toEqual([
      { name: 'Alpha Meetup', slug: alpha },
      { name: 'Zeta Summit', slug: zeta },
    ])
  })
})
