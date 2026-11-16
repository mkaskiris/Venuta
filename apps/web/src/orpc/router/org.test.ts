import { randomUUID } from 'node:crypto'
import { call } from '@orpc/server'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { createTestAuth, signedInPerson, testBaseUrl, testContext } from '#/testing/auth'
import { org } from './org'

/** A valid slug no other test uses. */
function newSlug(prefix = 'org') {
  return `${prefix}-${randomUUID().slice(0, 8)}`
}

/** Creates an Org as the signed-in Person, through Better Auth's endpoint. */
function createOrg(context: ORPCContext, body: { name: string; slug: string }) {
  return context.getAuth().api.createOrganization({ body, headers: context.headers })
}

async function orgsWithSlug(context: ORPCContext, slug: string) {
  return context
    .getDb()
    .select()
    .from(schema.organization)
    .where(eq(schema.organization.slug, slug))
}

describe('creating an Org', () => {
  it('makes the creator its owner Member', async () => {
    const context = await signedInPerson('Ada Lovelace')
    const slug = newSlug('acme')

    await createOrg(context, { name: 'Acme Events', slug })

    expect(await call(org.get, { orgSlug: slug }, { context })).toEqual({
      name: 'Acme Events',
      slug,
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
    expect(await orgsWithSlug(second, slug)).toEqual([
      expect.objectContaining({ name: 'First Org' }),
    ])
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
    expect(await orgsWithSlug(context, slug)).toEqual([])
  })

  it('stores the name trimmed', async () => {
    const context = await signedInPerson('Trim')
    const slug = newSlug()

    await createOrg(context, { name: '  Acme Events  ', slug })

    expect(await orgsWithSlug(context, slug)).toEqual([
      expect.objectContaining({ name: 'Acme Events' }),
    ])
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
    expect(await orgsWithSlug(context, slug)).toEqual([])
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
    expect(await orgsWithSlug(context, slug)).toEqual([])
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

describe('an Org slug', () => {
  it("can't be changed, even by the owner", async () => {
    const context = await signedInPerson('Owner')
    const slug = newSlug()
    const created = await createOrg(context, { name: 'Acme', slug })

    const response = await context.getAuth().handler(
      new Request(`${testBaseUrl}/api/auth/organization/update`, {
        method: 'POST',
        headers: {
          ...Object.fromEntries(context.headers),
          'content-type': 'application/json',
          origin: testBaseUrl,
        },
        body: JSON.stringify({ organizationId: created?.id, data: { slug: newSlug() } }),
      }),
    )

    expect(response.status).toBe(404)
    expect(await call(org.get, { orgSlug: slug }, { context })).toMatchObject({ slug })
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
