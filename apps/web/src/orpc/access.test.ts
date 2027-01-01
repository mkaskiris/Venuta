import { type AnyProcedure, call, type InferRouterInputs, isProcedure } from '@orpc/server'
import { beforeAll, expect, it } from 'vitest'
import {
  authPost,
  contextOf,
  emailOf,
  newSignUp,
  newSlug,
  ownedOrg,
  signedInMember,
  signedInPerson,
} from '#/testing/auth'
import {
  addFreeTicketType,
  addPromoCode,
  addQuestion,
  addSession,
  alwaysOnSale,
  buy,
  markCheckedIn,
  orderForOthers,
  orgWithPaidTicketType,
  orgWithPublishedEvent,
  type PublishedOrg,
  register,
  showAgenda,
  summit,
  wholeEvent,
} from '#/testing/event'
import { connectStripe, invite } from '#/testing/organization'
import { buyInvoiced } from '#/testing/payments'
import type { ORPCContext } from './procedures'
import router from './router'

const { event, invitation, member, org, password, paymentAccount, profile } = router
const callers = ['owner', 'admin', 'staff', 'other Org', 'non-Member', 'signed out'] as const
type Caller = (typeof callers)[number]
type Audience =
  | 'public'
  | 'signed in'
  | 'Member'
  | 'owner or admin'
  | 'owner'
  | 'own invitations'
  | 'own tickets'
  | 'Buyer or holder'
  | 'holder'
  | 'Buyer'
  | 'recipient'

function refusal(audience: Audience, caller: Caller) {
  if (audience === 'public' || audience === 'recipient') return null
  if (caller === 'signed out') return 'UNAUTHORIZED'
  if (audience === 'signed in' || audience === 'own tickets' || audience === 'own invitations')
    return null
  if (audience === 'holder' || audience === 'Buyer' || audience === 'Buyer or holder')
    return 'NOT_FOUND'
  if (caller === 'other Org' || caller === 'non-Member') return 'NOT_FOUND'
  if (audience === 'owner' && caller !== 'owner') return 'FORBIDDEN'
  if (audience === 'owner or admin' && caller === 'staff') return 'FORBIDDEN'
  return null
}

const names = new Map<AnyProcedure, string>()
function visit(group: object, prefix = '') {
  for (const [key, value] of Object.entries(group)) {
    const name = prefix + key
    if (isProcedure(value)) {
      if (names.has(value)) throw new Error(`Duplicate procedure at ${name}`)
      names.set(value, name)
    } else visit(value, `${name}.`)
  }
}
visit(router)
const audiences = new Map<AnyProcedure, Audience>()
function allow(audience: Audience, ...procedures: AnyProcedure[]) {
  for (const procedure of procedures) {
    if (audiences.has(procedure)) throw new Error(`Duplicate rule for ${names.get(procedure)}`)
    audiences.set(procedure, audience)
  }
}

allow('public', router.health, event.getPublished, event.getPublishedPerformer)
allow(
  'signed in',
  router.me,
  profile.get,
  profile.update,
  profile.setPhoto,
  password.set,
  org.list,
  event.upcomingOfOrgs,
  event.register,
)
allow(
  'Member',
  org.get,
  paymentAccount.status,
  event.listOfOrg,
  event.get,
  event.preview,
  event.ticketTypes,
  event.promoCodes,
  event.questions,
  event.answerCounts,
  event.performers,
  event.sessions,
  event.listRegistrations,
  event.attendance,
  event.ticketDetails,
  event.attendeeSessions,
  event.checkIn,
  event.checkInByCode,
  event.undoCheckIn,
)
allow(
  'owner or admin',
  org.setLogo,
  member.listOfOrg,
  invitation.listOfOrg,
  event.create,
  event.update,
  event.setImage,
  event.changeStatus,
  event.cancel,
  event.setAgendaShown,
  event.setDetailsClose,
  event.addTicketType,
  event.updateTicketType,
  event.deleteTicketType,
  event.addPromoCode,
  event.updatePromoCode,
  event.turnPromoCode,
  event.deletePromoCode,
  event.addPresetQuestion,
  event.addQuestion,
  event.updateQuestion,
  event.reorderQuestions,
  event.removeQuestion,
  event.addPerformer,
  event.performerMatches,
  event.copyPerformer,
  event.updatePerformer,
  event.setPerformerPhoto,
  event.reorderPerformers,
  event.removePerformer,
  event.addSession,
  event.updateSession,
  event.deleteSession,
  event.correctTicket,
  event.changeAttendeeSessions,
  event.cancelAttendeeRegistration,
)
allow('recipient', invitation.get)
allow('owner', paymentAccount.connect, paymentAccount.connectNew, paymentAccount.disconnect)
allow('own tickets', event.listPersonal, event.getTickets, event.ticketCodes)
allow('own invitations', invitation.listMine)
allow('holder', event.ticketCalendar, event.editTicket, event.sessionChoices, event.changeSessions)
allow('Buyer or holder', event.cancelRegistration)
allow('Buyer', event.invoiceUrl, event.startCheckoutAgain)

const covered = new Set<AnyProcedure>()
it('has an access rule for every oRPC procedure', () => {
  expect([...names].filter(([proc]) => !covered.has(proc)).map(([, name]) => name)).toEqual([])
})

let outsider: ORPCContext
let stranger: ORPCContext
beforeAll(async () => {
  outsider = (await ownedOrg()).owner
  stranger = await signedInPerson('Stranger')
})
async function actor(caller: Caller, target: Pick<PublishedOrg, 'owner' | 'orgId'>) {
  if (caller === 'other Org' || caller === 'non-Member')
    return { ...(caller === 'other Org' ? outsider : stranger), payments: target.owner.payments }
  return contextOf(caller, target)
}

function checkAccess<P extends AnyProcedure, O extends PublishedOrg = PublishedOrg>(
  procedure: P,
  prepare: (target: O, person: ORPCContext) => InferRouterInputs<P> | Promise<InferRouterInputs<P>>,
  arrange: () => Promise<O>,
) {
  const proc: AnyProcedure = procedure
  const audience = audiences.get(proc)
  if (!audience) throw new Error(`Missing rule for ${names.get(proc)}`)
  covered.add(proc)
  const personal =
    audience === 'own invitations' ||
    audience === 'own tickets' ||
    audience === 'Buyer or holder' ||
    audience === 'holder' ||
    audience === 'Buyer' ||
    audience === 'recipient'
  const roles = personal ? [...callers, 'matching person' as const] : callers
  it.each(roles)(`${names.get(proc)} · %s`, async (caller) => {
    const target = await arrange()
    const person = personal
      ? { ...(await signedInPerson('Recipient')), payments: target.payments }
      : target.owner
    const input = await prepare(target, person)
    const context = caller === 'matching person' ? person : await actor(caller, target)
    const denied = caller === 'matching person' ? null : refusal(audience, caller)
    const result = call(proc, input, { context })
    if (denied) {
      await expect(result).rejects.toMatchObject({
        code: proc === event.preview ? 'NOT_FOUND' : denied,
      })
      return
    }
    const value = await result
    if (proc === router.me) expect(value).toMatchObject({ email: await emailOf(context) })
    if (proc === profile.get || proc === profile.update) {
      const session = await context.getAuth().api.getSession({ headers: context.headers })
      expect(value).toMatchObject({ personId: session?.user.id })
    }
    if (proc === invitation.listMine)
      expect(value).toMatchObject({
        items: caller === 'matching person' ? [{ orgSlug: target.slug }] : [],
      })
    if (proc === event.listPersonal) {
      const entry = expect.objectContaining({ shortCode: target.code })
      if (caller === 'matching person') expect(value).toMatchObject({ items: [entry] })
      else expect(value).toMatchObject({ items: expect.not.arrayContaining([entry]) })
    }
    if (proc === event.upcomingOfOrgs) {
      const belongs = caller === 'owner' || caller === 'admin' || caller === 'staff'
      expect(value).toMatchObject(belongs ? [{ slug: target.eventSlug, status: 'draft' }] : [])
    }
    if (proc === org.list) {
      const belongs = caller === 'owner' || caller === 'admin' || caller === 'staff'
      const includesOrg = expect.arrayContaining([expect.objectContaining({ slug: target.slug })])
      if (belongs) expect(value).toEqual(includesOrg)
      else expect(value).not.toEqual(includesOrg)
    }
    if (proc === event.ticketCodes) expect(value).toHaveLength(caller === 'matching person' ? 1 : 0)
    if (proc === event.getTickets)
      expect(value).toMatchObject({
        tickets: caller === 'matching person' ? [expect.objectContaining({ own: true })] : [],
      })
    if (proc === invitation.get)
      expect(value).toMatchObject({
        state:
          caller === 'matching person'
            ? 'open'
            : caller === 'signed out'
              ? 'signedOut'
              : 'someoneElse',
      })
  })
}

function access<P extends AnyProcedure>(proc: P, prepare: Parameters<typeof checkAccess<P>>[1]) {
  checkAccess(proc, prepare, () =>
    orgWithPublishedEvent(
      {},
      { draft: Object.is(proc, event.preview) || Object.is(proc, event.upcomingOfOrgs) },
    ),
  )
}
const scope = ({ slug }: Org) => ({ orgSlug: slug })
const target = ({ slug, code }: PublishedOrg) => ({ orgSlug: slug, code })
const versioned = (o: PublishedOrg) => ({ ...target(o), version: o.current.version })
const byCode = ({ code }: PublishedOrg) => ({ code })
const country = (o: PublishedOrg) => ({ ...scope(o), country: 'NL' as const })
const none = () => undefined

access(router.health, none)
access(router.me, none)
access(profile.get, none)
access(profile.update, () => ({ name: 'Ada', company: 'Acme', headline: 'Engineer' }))
access(profile.setPhoto, () => ({ file: null }))
access(password.set, () => ({ password: newSignUp().password }))
access(org.get, scope)
access(org.list, none)
access(org.setLogo, (o) => ({ ...scope(o), file: null }))
access(member.listOfOrg, scope)
access(invitation.listOfOrg, scope)
access(invitation.listMine, async (o, person) => {
  await invite(o.owner, o.orgId, await emailOf(person))
  return {}
})
access(invitation.get, async (o, person) => invite(o.owner, o.orgId, await emailOf(person)))
access(paymentAccount.status, scope)
access(paymentAccount.connect, country)
access(paymentAccount.connectNew, country)
access(paymentAccount.disconnect, async (o) => {
  await connectStripe(o)
  return scope(o)
})

access(event.listOfOrg, scope)
access(event.upcomingOfOrgs, none)
access(event.listPersonal, async (o, person) => {
  await register(person, o.code)
  return { section: 'upcoming' as const }
})
access(event.get, target)
access(event.preview, target)
access(event.getPublished, byCode)
access(event.create, (o) => ({ ...scope(o), event: summit }))
access(event.update, (o) => ({
  ...versioned(o),
  event: { ...summit, title: 'New title' },
}))
access(event.setImage, (o) => ({ ...versioned(o), slot: 'cover' as const, file: null }))
access(event.changeStatus, (o) => ({ ...versioned(o), status: 'draft' as const }))
access(event.cancel, versioned)
access(event.setAgendaShown, (o) => ({ ...versioned(o), shown: true }))
access(event.setDetailsClose, (o) => ({ ...versioned(o), daysBefore: 2 }))

const ticketType = { ...alwaysOnSale, name: 'Guest', priceCents: 0, vatRateBp: 0, capacity: null }
access(event.ticketTypes, target)
access(event.addTicketType, (o) => ({ ...target(o), ticketType }))
access(event.updateTicketType, (o) => ({
  ...target(o),
  ticketTypeId: o.ticketTypeId,
  version: 0,
  ticketType,
}))
access(event.deleteTicketType, async (o) => ({
  ...target(o),
  ticketTypeId: (await addFreeTicketType(o)).id,
}))

const promoCode = {
  code: 'EARLY',
  discount: null,
  ticketTypeIds: null,
  maxTickets: null,
  startsAt: null,
  endsAt: null,
  timeZone: summit.timeZone,
}
async function promo(o: PublishedOrg) {
  const { id, version } = await addPromoCode(o.owner, o, { code: 'SPRING' })
  return { ...target(o), promoCodeId: id, version }
}
access(event.promoCodes, target)
access(event.addPromoCode, (o) => ({ ...target(o), promoCode }))
access(event.updatePromoCode, async (o) => ({ ...(await promo(o)), promoCode }))
access(event.turnPromoCode, async (o) => ({ ...(await promo(o)), on: false }))
access(event.deletePromoCode, promo)

const question = { label: 'Nickname', type: 'short_text', required: false } as const
async function asked(o: PublishedOrg) {
  const { id, version } = await addQuestion(o.owner, o, question)
  return { ...target(o), questionId: id, version }
}
access(event.questions, target)
access(event.answerCounts, target)
access(event.addPresetQuestion, (o) => ({ ...target(o), preset: 'company' as const }))
access(event.addQuestion, (o) => ({ ...target(o), question }))
access(event.updateQuestion, async (o) => ({
  ...(await asked(o)),
  question: { ...question, label: 'Name' },
}))
access(event.reorderQuestions, async (o) => ({
  ...target(o),
  questionIds: [(await asked(o)).questionId],
}))
access(event.removeQuestion, asked)

const performer = { name: 'Ada', kind: 'speaker' } as const
async function speaker(o: PublishedOrg) {
  const { id, version } = await call(
    event.addPerformer,
    { ...target(o), performer },
    { context: o.owner },
  )
  return { ...target(o), performerId: id, version }
}
access(event.performers, target)
access(event.getPublishedPerformer, speaker)
access(event.addPerformer, (o) => ({ ...target(o), performer }))
access(event.performerMatches, (o) => ({ ...target(o), search: 'Ada' }))
access(event.copyPerformer, async (o) => {
  const other = await call(event.create, { ...scope(o), event: summit }, { context: o.owner })
  return { ...(await speaker(o)), code: other.shortCode }
})
access(event.updatePerformer, async (o) => ({
  ...(await speaker(o)),
  performer: { ...performer, name: 'Grace' },
}))
access(event.setPerformerPhoto, async (o) => ({ ...(await speaker(o)), file: null }))
access(event.reorderPerformers, async (o) => ({
  ...target(o),
  performerIds: [(await speaker(o)).performerId],
}))
access(event.removePerformer, speaker)

const session = { title: 'Workshop', day: 1, startsAt: '10:00', endsAt: '11:00' }
async function talk(o: PublishedOrg) {
  const { id, version } = await addSession(o, 'Talk')
  return { ...target(o), sessionId: id, version }
}
access(event.sessions, target)
access(event.addSession, (o) => ({ ...target(o), session }))
access(event.updateSession, async (o) => ({ ...(await talk(o)), session }))
access(event.deleteSession, talk)

async function seat(o: PublishedOrg, person: ORPCContext) {
  await register(person, o.code)
  const [ticket] = await call(event.ticketCodes, byCode(o), { context: person })
  if (!ticket) throw new Error('Missing ticket')
  return { ...target(o), registrationId: ticket.id, version: 0, token: ticket.checkInToken }
}
async function attendee(o: PublishedOrg) {
  return seat(o, await signedInPerson('Guest'))
}
async function choices(o: PublishedOrg, person: ORPCContext) {
  await addSession(o, 'Talk')
  await showAgenda(o)
  return { ...(await seat(o, person)), sessionIds: [] }
}
const guestChoices = (o: PublishedOrg) =>
  signedInPerson('Guest').then((person) => choices(o, person))
access(event.listRegistrations, target)
access(event.attendance, target)
access(event.ticketDetails, attendee)
access(event.correctTicket, async (o) => ({
  ...(await attendee(o)),
  name: 'Grace',
  answers: [],
}))
access(event.attendeeSessions, guestChoices)
access(event.changeAttendeeSessions, guestChoices)
access(event.cancelAttendeeRegistration, attendee)
access(event.checkIn, attendee)
access(event.checkInByCode, attendee)
access(event.undoCheckIn, async (o) => {
  const input = await attendee(o)
  await markCheckedIn(o.owner, input.registrationId)
  return input
})

access(event.register, (o) => ({
  code: o.code,
  tickets: [{ ticketTypeId: o.ticketTypeId, admits: wholeEvent, quantity: 1 }],
  times: { startsAt: o.current.startsAt.toISOString(), endsAt: o.current.endsAt.toISOString() },
}))
access(event.getTickets, seat)
access(event.ticketCodes, seat)
access(event.ticketCalendar, seat)
access(event.editTicket, async (o, person) => ({
  ...(await seat(o, person)),
  answers: [],
}))
access(event.sessionChoices, choices)
access(event.changeSessions, choices)
access(event.cancelRegistration, seat)
checkAccess(event.invoiceUrl, async (o, person) => buyInvoiced(person, o), orgWithPaidTicketType)
checkAccess(
  event.startCheckoutAgain,
  async (o, person) => {
    await buy(person, o)
    return byCode(o)
  },
  orgWithPaidTicketType,
)

it.each([
  'Buyer',
  'Attendee',
] as const)('a %s can cancel a free ticket claimed by someone other than its Buyer', async (who) => {
  const target = await orgWithPublishedEvent({ namedTickets: true })
  const { buyer, attendee } = await orderForOthers(target)
  const [ticket] = await call(event.ticketCodes, byCode(target), { context: attendee })
  if (!ticket) throw new Error('Missing claimed ticket')
  await call(
    event.cancelRegistration,
    { code: target.code, registrationId: ticket.id },
    { context: who === 'Buyer' ? buyer : attendee },
  )
})

type Org = Awaited<ReturnType<typeof ownedOrg>>
function orgAction(
  path: string,
  audience: 'signed in' | 'owner or admin' | 'owner' | 'recipient' | 'may leave',
  body: (o: Org, person: ORPCContext) => object,
  label = path,
) {
  const roles = audience === 'recipient' ? [...callers, 'recipient' as const] : callers
  it.each(roles)(`organization/${label} · %s`, async (caller) => {
    const o = await ownedOrg()
    const person = audience === 'recipient' ? await signedInPerson('Invited') : o.owner
    const data = await body(o, person)
    const context =
      caller === 'recipient'
        ? person
        : caller === 'non-Member' && path === 'create'
          ? await signedInPerson('New owner')
          : await actor(caller, o)
    const response = await authPost(
      context.getAuth(),
      `/organization/${path}`,
      data,
      undefined,
      context.headers,
    )
    if (caller === 'signed out') {
      expect(response.status).toBe(401)
      return
    }
    const allowed =
      caller === 'recipient' ||
      (audience === 'may leave'
        ? caller === 'admin' || caller === 'staff'
        : audience !== 'recipient' && !refusal(audience, caller))
    if (allowed) {
      expect(response.status).toBe(200)
      return
    }
    const error = await response.json()
    expect(error).toMatchObject({
      code: expect.stringMatching(
        /^(MEMBER_NOT_FOUND|USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION|YOU_ARE_NOT_ALLOWED_TO_|YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER|YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION|ORG_CONTACT_OWNER_ONLY)/,
      ),
    })
    expect([400, 401, 403]).toContain(response.status)
  })
}
const organization = ({ orgId }: Org) => ({ organizationId: orgId })
async function invitationFor(o: Org, person: ORPCContext) {
  const { id } = await invite(o.owner, o.orgId, await emailOf(person))
  return { invitationId: id }
}
async function staffMember(o: Org) {
  await signedInMember(o.orgId, 'staff')
  const page = await call(member.listOfOrg, scope(o), { context: o.owner })
  const staff = page.items.find((item) => item.role === 'staff')
  if (!staff) throw new Error('No staff Member')
  return staff.id
}
orgAction('create', 'signed in', () => ({
  name: 'New Org',
  slug: newSlug(),
  supportEmail: 'help@example.com',
}))
orgAction(
  'update',
  'owner or admin',
  (o) => ({ ...organization(o), data: { name: 'Renamed' } }),
  'update name',
)
orgAction(
  'update',
  'owner',
  (o) => ({ ...organization(o), data: { supportEmail: 'help@example.com' } }),
  'update contact',
)
orgAction('invite-member', 'owner or admin', (o) => ({
  ...organization(o),
  email: newSignUp().email,
  role: 'staff',
}))
orgAction('cancel-invitation', 'owner or admin', async (o) => ({
  invitationId: (await invite(o.owner, o.orgId, newSignUp().email)).id,
}))
orgAction('accept-invitation', 'recipient', invitationFor)
orgAction('reject-invitation', 'recipient', invitationFor)
orgAction('update-member-role', 'owner or admin', async (o) => ({
  ...organization(o),
  memberId: await staffMember(o),
  role: 'admin',
}))
orgAction(
  'update-member-role',
  'owner',
  async (o) => ({ ...organization(o), memberId: await staffMember(o), role: 'owner' }),
  'promote to owner',
)
orgAction('remove-member', 'owner or admin', async (o) => ({
  ...organization(o),
  memberIdOrEmail: await staffMember(o),
}))
orgAction('leave', 'may leave', organization)
orgAction('delete', 'owner', organization)
