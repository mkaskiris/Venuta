import { call } from '@orpc/server'
import { gif, InMemoryImageStore, images } from '@venuta/core/testing'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import {
  authPost,
  contextOf,
  createOrg,
  createTestAuth,
  newSlug,
  onOwnConnection,
  ownedOrg,
  refusals,
  signedInMember,
  signedInPerson,
  testContext,
} from '#/testing/auth'
import { join } from '#/testing/organization'
import { org } from './org.router'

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

    const created = await createOrg(context, {
      name: 'Acme Events',
      slug,
      supportEmail: 'help@acme.example',
    })

    expect(await call(org.get, { orgSlug: slug }, { context })).toEqual({
      id: created?.id,
      name: 'Acme Events',
      slug,
      supportEmail: 'help@acme.example',
      termsUrl: null,
      logoUrl: null,
      role: 'owner',
    })
  })

  it('stores the support email and terms URL trimmed', async () => {
    const context = await signedInPerson('Grace')
    const slug = newSlug()

    await createOrg(context, {
      name: 'Acme',
      slug,
      supportEmail: '  help@acme.example  ',
      termsUrl: '  https://acme.example/terms  ',
    })

    expect(await orgWithSlug(context, slug)).toMatchObject({
      supportEmail: 'help@acme.example',
      termsUrl: 'https://acme.example/terms',
    })
  })

  // Better Auth's own body schema already rejects a missing support email, without our code.
  it.each([
    ['a missing support email', { supportEmail: undefined }, undefined],
    [
      'an invalid support email',
      { supportEmail: 'help.acme.example' },
      'INVALID_ORG_SUPPORT_EMAIL',
    ],
    ['an http terms URL', { termsUrl: 'http://acme.example/terms' }, 'INVALID_ORG_TERMS_URL'],
  ])('rejects %s and creates nothing', async (_, contact, code) => {
    const context = await signedInPerson('Grace')
    const slug = newSlug()

    const response = await authPost(
      context.getAuth(),
      '/organization/create',
      { name: 'Acme', slug, supportEmail: 'help@acme.example', ...contact },
      undefined,
      context.headers,
    )

    expect(response.status).toBe(400)
    if (code) expect(await response.json()).toMatchObject({ code })
    expect(await orgWithSlug(context, slug)).toBeUndefined()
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
        body: { name: 'Acme', slug, supportEmail: 'help@acme.example', metadata: { plan: 'pro' } },
        headers: context.headers,
      }),
    ).rejects.toMatchObject({
      status: 'BAD_REQUEST',
      body: { code: 'ORG_METADATA_NOT_SUPPORTED' },
    })
    expect(await orgWithSlug(context, slug)).toBeUndefined()
  })

  it.each([
    ['a URL', 'https://example.com/acme.png'],
    ['an object key', 'org/acme.png'],
    ['null', null],
  ])('rejects a logo that is %s and creates nothing', async (_, logo) => {
    const context = await signedInPerson('Grace')
    const slug = newSlug()

    await expect(
      context.getAuth().api.createOrganization({
        body: { name: 'Acme', slug, supportEmail: 'help@acme.example', logo },
        headers: context.headers,
      }),
    ).rejects.toMatchObject({ status: 'BAD_REQUEST', body: { code: 'INVALID_ORG_LOGO' } })
    expect(await orgWithSlug(context, slug)).toBeUndefined()
  })

  it('refuses anonymous calls', async () => {
    const { auth } = createTestAuth()

    await expect(
      auth.api.createOrganization({
        body: { name: 'Acme', slug: newSlug(), supportEmail: 'help@acme.example' },
        headers: new Headers(),
      }),
    ).rejects.toMatchObject({ status: 'UNAUTHORIZED' })
  })
})

/** Edits the Org as the context's Person, through Better Auth's endpoint. */
function updateOrg(context: ORPCContext, organizationId: string, data: Record<string, unknown>) {
  return context
    .getAuth()
    .api.updateOrganization({ body: { organizationId, data }, headers: context.headers })
}

describe('editing an Org', () => {
  it('lets the owner change the name over HTTP', async () => {
    const { owner, orgId, slug } = await ownedOrg()

    const response = await authPost(
      owner.getAuth(),
      '/organization/update',
      {
        organizationId: orgId,
        data: { name: 'Acme Events' },
      },
      undefined,
      owner.headers,
    )

    expect(response.status).toBe(200)
    expect(await orgWithSlug(owner, slug)).toMatchObject({
      name: 'Acme Events',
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

  // `/orgs/<slug>` links must keep working. A slug another Org has fails earlier, in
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
    ['a URL', 'https://example.com/acme.png'],
    ['an object key', 'org/acme.png'],
    ['null', null],
  ])('rejects a logo that is %s and changes nothing', async (_, logo) => {
    const { owner, orgId, slug } = await ownedOrg()

    await expect(updateOrg(owner, orgId, { logo })).rejects.toMatchObject({
      status: 'BAD_REQUEST',
      body: { code: 'INVALID_ORG_LOGO' },
    })
    expect(await orgWithSlug(owner, slug)).toMatchObject({ logo: null })
  })
})

describe("editing an Org's support contact", () => {
  it('lets the owner change the support email and terms URL, over HTTP', async () => {
    const { owner, orgId, slug } = await ownedOrg()

    const response = await authPost(
      owner.getAuth(),
      '/organization/update',
      {
        organizationId: orgId,
        data: { supportEmail: ' tickets@acme.example ', termsUrl: 'https://acme.example/terms' },
      },
      undefined,
      owner.headers,
    )

    expect(response.status).toBe(200)
    expect(await orgWithSlug(owner, slug)).toMatchObject({
      supportEmail: 'tickets@acme.example',
      termsUrl: 'https://acme.example/terms',
    })
  })

  it.each([
    ['null', null],
    ['blank', '  '],
  ])('clears the terms URL when it is %s', async (_, termsUrl) => {
    const { owner, orgId, slug } = await ownedOrg()
    await updateOrg(owner, orgId, { termsUrl: 'https://acme.example/terms' })

    await updateOrg(owner, orgId, { termsUrl })

    expect(await orgWithSlug(owner, slug)).toMatchObject({ termsUrl: null })
  })

  it.each([
    ['support email', { supportEmail: 'admin@acme.example' }],
    ['terms URL', { termsUrl: 'https://acme.example/terms' }],
  ])('refuses an admin changing the %s, and changes nothing', async (_, data) => {
    const { orgId, slug } = await ownedOrg()
    const admin = await signedInMember(orgId, 'admin')

    await expect(updateOrg(admin, orgId, { name: 'Renamed', ...data })).rejects.toMatchObject({
      status: 'FORBIDDEN',
      body: { code: 'ORG_CONTACT_OWNER_ONLY' },
    })
    expect(await orgWithSlug(admin, slug)).toMatchObject({
      name: 'Acme',
      supportEmail: 'help@acme.example',
      termsUrl: null,
    })
  })

  it('refuses staff and changes nothing', async () => {
    const { orgId, slug } = await ownedOrg()
    const staff = await signedInMember(orgId, 'staff')

    await expect(
      updateOrg(staff, orgId, { supportEmail: 'staff@acme.example' }),
    ).rejects.toMatchObject({ status: 'FORBIDDEN' })
    expect(await orgWithSlug(staff, slug)).toMatchObject({ supportEmail: 'help@acme.example' })
  })

  it("refuses another Org's owner and changes nothing", async () => {
    const { orgId, slug } = await ownedOrg()
    const other = await ownedOrg()

    await expect(
      updateOrg(other.owner, orgId, { supportEmail: 'thief@example.com' }),
    ).rejects.toMatchObject({ status: 'BAD_REQUEST' })
    expect(await orgWithSlug(other.owner, slug)).toMatchObject({
      supportEmail: 'help@acme.example',
    })
  })

  it.each([
    ['an empty support email', { supportEmail: '  ' }, 'INVALID_ORG_SUPPORT_EMAIL'],
    ['an invalid support email', { supportEmail: 'help@' }, 'INVALID_ORG_SUPPORT_EMAIL'],
    ['an http terms URL', { termsUrl: 'http://acme.example/terms' }, 'INVALID_ORG_TERMS_URL'],
  ])('rejects %s and changes nothing', async (_, data, code) => {
    const { owner, orgId, slug } = await ownedOrg()

    await expect(updateOrg(owner, orgId, data)).rejects.toMatchObject({
      status: 'BAD_REQUEST',
      body: { code },
    })
    expect(await orgWithSlug(owner, slug)).toMatchObject({
      supportEmail: 'help@acme.example',
      termsUrl: null,
    })
  })
})

describe('org.get', () => {
  it.each([
    'admin',
    'staff',
  ] as const)("shows %s the Org's support email and terms URL", async (role) => {
    const { owner, orgId, slug } = await ownedOrg()
    await updateOrg(owner, orgId, { termsUrl: 'https://acme.example/terms' })
    const member = await signedInMember(orgId, role)

    expect(await call(org.get, { orgSlug: slug }, { context: member })).toMatchObject({
      supportEmail: 'help@acme.example',
      termsUrl: 'https://acme.example/terms',
      role,
    })
  })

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

    // Each call gets its handler before either is awaited, so neither rejection goes unhandled.
    const [otherOrg, unknownOrg] = await Promise.all([
      call(org.get, { orgSlug: slugB }, { context: a }).catch((e) => e),
      call(org.get, { orgSlug: newSlug('none') }, { context: a }).catch((e) => e),
    ])

    expect(otherOrg).toMatchObject({ code: 'NOT_FOUND' })
    expect(otherOrg.toJSON()).toEqual(unknownOrg.toJSON())
  })
})

describe('org.list', () => {
  it("lists only the Person's own Orgs, by name, with their role", async () => {
    const context = await signedInPerson('Member of two')
    const stranger = await signedInPerson('Stranger')
    const zeta = newSlug('zeta')
    const alpha = newSlug('alpha')
    await createOrg(context, { name: 'Zeta Summit', slug: zeta })
    const { id: orgId } = await createOrg(stranger, { name: 'Alpha Meetup', slug: alpha })
    await createOrg(stranger, { name: 'Not mine', slug: newSlug() })
    await join(context, { owner: stranger, orgId }, 'staff')

    expect(await call(org.list, undefined, { context })).toEqual([
      { name: 'Alpha Meetup', slug: alpha, role: 'staff' },
      { name: 'Zeta Summit', slug: zeta, role: 'owner' },
    ])
  })
})

describe('org.setLogo', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  /** An Org and the image store its owner's calls reach. */
  async function brandedOrg() {
    const owned = await ownedOrg()
    const imageStore = new InMemoryImageStore()
    const owner = { ...owned.owner, imageStore }
    const setLogo = (file: File | null, as: ORPCContext = owner) =>
      call(org.setLogo, { orgSlug: owned.slug, file }, { context: { ...as, imageStore } })
    const storedKey = async () => (await orgWithSlug(owner, owned.slug))?.logo
    return { ...owned, owner, imageStore, setLogo, storedKey }
  }

  const urlOf = (key: string | undefined) =>
    `https://images.venuta.test/cdn-cgi/image/width=256,format=auto/${key}`

  it('stores the file under the Org and shows it to its Members', async () => {
    const { imageStore, orgId, setLogo, slug, storedKey } = await brandedOrg()

    const { logoUrl } = await setLogo(new File([images.png], 'logo'))

    const [[key, stored] = [], ...others] = imageStore.objects
    expect(others).toEqual([])
    expect(key).toMatch(new RegExp(`^orgs/${orgId}/logo/[0-9a-f-]{36}$`))
    expect(stored).toEqual({ contentType: 'image/png', bytes: images.png })
    expect(await storedKey()).toBe(key)
    expect(logoUrl).toBe(urlOf(key))
    const staff = await signedInMember(orgId, 'staff')
    expect(await call(org.get, { orgSlug: slug }, { context: staff })).toMatchObject({
      logoUrl,
    })
  })

  it('deletes the replaced image, and the last one on removal', async () => {
    const { imageStore, setLogo, storedKey } = await brandedOrg()
    await setLogo(new File([images.png], 'first'))
    const [first] = imageStore.objects.keys()

    const { logoUrl } = await setLogo(new File([images.jpeg], 'second'))

    const [second, ...others] = imageStore.objects.keys()
    expect(others).toEqual([])
    expect(second).not.toBe(first)
    expect(logoUrl).toBe(urlOf(second))

    expect(await setLogo(null)).toEqual({ logoUrl: null })

    expect(imageStore.objects.size).toBe(0)
    expect(await storedKey()).toBeNull()
  })

  it('leaves one image, the one shown, when two are set at once', async () => {
    const { imageStore, owner, setLogo, storedKey } = await brandedOrg()

    await Promise.all([
      setLogo(new File([images.png], 'a')),
      setLogo(new File([images.jpeg], 'b'), onOwnConnection(owner)),
    ])

    expect([...imageStore.objects.keys()]).toEqual([await storedKey()])
  })

  it.each([
    ...refusals('FORBIDDEN'),
    ["another Org's owner", 'NOT_FOUND'] as const,
  ])('as %s: refused with %s', async (caller, refusal) => {
    const branded = await brandedOrg()
    await branded.setLogo(new File([images.png], 'logo'))
    const before = [...branded.imageStore.objects.keys()]
    const context =
      caller === "another Org's owner" ? (await ownedOrg()).owner : await contextOf(caller, branded)

    if (!refusal) {
      await branded.setLogo(new File([images.jpeg], 'new'), context)
      expect(await branded.storedKey()).not.toBe(before[0])
      return
    }
    for (const file of [new File([images.jpeg], 'new'), null]) {
      await expect(branded.setLogo(file, context)).rejects.toMatchObject({ code: refusal })
    }
    expect([...branded.imageStore.objects.keys()]).toEqual(before)
    expect(await branded.storedKey()).toBe(before[0])
  })

  it("never touches another Org's logo", async () => {
    const a = await brandedOrg()
    const b = await brandedOrg()
    await a.setLogo(new File([images.png], 'a'))
    const key = await a.storedKey()

    await b.setLogo(new File([images.jpeg], 'b'))
    await b.setLogo(null)

    expect(await a.storedKey()).toBe(key)
  })

  it('refuses a disguised file with a message for the picker, storing nothing', async () => {
    const { imageStore, setLogo, storedKey } = await brandedOrg()

    await expect(setLogo(new File([gif], 'logo.png', { type: 'image/png' }))).rejects.toMatchObject(
      {
        code: 'IMAGE_UNSUPPORTED',
        message: 'Choose a JPEG, PNG or WebP image.',
      },
    )

    expect(imageStore.objects.size).toBe(0)
    expect(await storedKey()).toBeNull()
  })

  it('deletes the new image when the Org is gone before the logo is saved', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { imageStore, orgId, owner, setLogo } = await brandedOrg()
    const put = imageStore.put.bind(imageStore)
    imageStore.put = async (key, image) => {
      await put(key, image)
      await owner.getDb().delete(schema.organization).where(eq(schema.organization.id, orgId))
    }

    await expect(setLogo(new File([images.png], 'logo'))).rejects.toThrow(`No Org ${orgId}`)

    expect(imageStore.objects.size).toBe(0)
  })
})
