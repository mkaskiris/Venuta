import type { Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core/rules'
import {
  addMember,
  addPresetQuestion,
  createEvent,
  createOrg,
  publishEvent,
  register,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { fitsViewport, refusalIsInView } from './layout'
import { gotoHydrated, refocus, reloadHydrated } from './session'
import { screenshots } from './shots'

const main = (page: Page) => page.getByRole('main')
const questions = (page: Page) => main(page).getByRole('listitem')
const readyMade = (page: Page) => page.getByRole('group', { name: 'Ready-made questions' })
const writeOwn = (page: Page) => page.getByRole('button', { name: 'Write your own' })

test('an owner adds ready-made questions in one click and writes their own', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog', { name: 'Write a question' })
  const save = dialog.getByRole('button', { name: 'Save question' })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/questions`)
  await expect(page.getByText('No questions yet.')).toBeVisible()
  await expect(readyMade(page).getByRole('button')).toHaveText([
    'Company',
    'Job title',
    'Dietary needs',
    'Accessibility needs',
  ])
  await shot('empty')

  await readyMade(page).getByRole('button', { name: 'Dietary needs' }).click()
  await expect(questions(page)).toHaveText([
    /^Dietary needsPick several · OptionalNo dietary needs · Vegetarian · Vegan · Halal · Gluten-free/,
  ])
  await expect(
    page.getByText('No question is required, so a Buyer can skip them all.'),
  ).toBeVisible()
  await readyMade(page).getByRole('button', { name: 'Company' }).click()
  await expect(questions(page)).toHaveText([/^Dietary needs/, /^CompanyShort text · Required/])
  await expect(readyMade(page).getByRole('button')).toHaveText(['Job title', 'Accessibility needs'])
  await expect(
    page.getByText('With 1 required question, a Buyer of 10 tickets fills in 10 fields.'),
  ).toBeVisible()
  await shot('ready-made')

  await writeOwn(page).click()
  await dialog.getByLabel('Answer').selectOption('Pick one')
  await dialog.getByLabel('Choice 1').fill('Design')
  await save.click()
  await expect(dialog.getByText('Add a question')).toBeVisible()
  await expect(dialog.getByText('Add at least 2 choices')).toBeVisible()
  await shot('refused')
  await dialog.getByLabel('Question').fill('Which track will you follow?')
  await dialog.getByLabel('Choice 2').fill('Typo')
  await dialog.getByRole('button', { name: 'Add choice' }).click()
  await expect(dialog.getByLabel('Choice 3', { exact: true })).toBeFocused()
  await page.keyboard.type('Code')
  await dialog.getByRole('button', { name: 'Remove choice 2' }).click()
  await dialog.getByLabel('Required to register').check()
  await shot('writing')
  await save.click()
  await expect(dialog).toHaveCount(0)
  await expect(questions(page).last()).toHaveText(
    /^Which track will you follow\?Pick one · RequiredDesign · Code/,
  )
  await expect(
    page.getByText('With 2 required questions, a Buyer of 10 tickets fills in 20 fields.'),
  ).toBeVisible()

  await reloadHydrated(page)
  await expect(questions(page)).toHaveText([/^Dietary needs/, /^Company/, /^Which track/])
  await page.setViewportSize({ width: 390, height: 844 })
  await fitsViewport(page)
  await shot('phone')
  await writeOwn(page).click()
  await dialog.getByLabel('Answer').selectOption('Pick several')
  await fitsViewport(page)
})

test('an owner edits a question and moves it up, and both stay after a reload', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addPresetQuestion(owner, org, slug, 'company')
  await addPresetQuestion(owner, org, slug, 'dietary')
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog', { name: 'Edit Dietary needs' })
  const move = (label: string, to: 'up' | 'down') =>
    page.getByRole('button', { name: `Move ${label} ${to}` })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/questions`)
  await page.getByRole('button', { name: 'Edit Dietary needs' }).click()
  await expect(dialog.getByLabel('Choice 5', { exact: true })).toHaveValue('Gluten-free')
  await dialog.getByLabel('Question').fill('What do you eat?')
  await dialog.getByLabel('Choice 5', { exact: true }).fill('No gluten')
  await dialog.getByRole('button', { name: 'Remove choice 4' }).click()
  await dialog.getByRole('button', { name: 'Add choice' }).click()
  await page.keyboard.type('Kosher')
  await dialog.getByLabel('Required to register').check()
  await shot('editing')
  await dialog.getByRole('button', { name: 'Save question' }).click()
  await expect(dialog).toHaveCount(0)
  const edited =
    /^What do you eat\?Pick several · RequiredNo dietary needs · Vegetarian · Vegan · No gluten · Kosher/
  await expect(questions(page)).toHaveText([/^Company/, edited])

  await expect(move('Company', 'up')).toBeDisabled()
  await expect(move('What do you eat?', 'down')).toBeDisabled()
  await move('What do you eat?', 'up').click()
  await expect(questions(page)).toHaveText([edited, /^Company/])
  await expect(move('What do you eat?', 'up')).toBeFocused()
  await move('What do you eat?', 'down').click()
  await expect(questions(page)).toHaveText([/^Company/, edited])
  await move('What do you eat?', 'up').click()
  await expect(questions(page)).toHaveText([edited, /^Company/])
  await reloadHydrated(page)
  await expect(questions(page)).toHaveText([edited, /^Company/])
  await shot('moved')
  await page.setViewportSize({ width: 390, height: 844 })
  await fitsViewport(page)
  await questions(page).last().scrollIntoViewIfNeeded()
  await shot('moved-on-a-phone')
})

test('an owner editing an answered question keeps its type and the choices tickets picked', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  const dietary = await addPresetQuestion(owner, org, slug, 'dietary')
  const vegan = dietary.choices.find(({ label }) => label === 'Vegan')
  if (!vegan) throw new Error('No Vegan choice')
  const attendee = await signedInPerson(request, 'Ada Attendee')
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog', { name: 'Edit Dietary needs' })
  const type = dialog.getByLabel('Answer')
  const save = dialog.getByRole('button', { name: 'Save question' })
  const fixed = "A ticket has answered this question, so the kind of answer can't change."

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/questions`)
  await page.getByRole('button', { name: 'Edit Dietary needs' }).click()
  await type.selectOption('Short text')
  // Answered while the form is open, so only the server can refuse it.
  await register(attendee, slug, 1, [{ questionId: dietary.id, choiceIds: [vegan.id] }])
  await save.click()
  await expect(dialog.getByRole('alert')).toHaveText(fixed)
  await expect(type).toHaveValue('pick_several')
  await expect(type).toBeDisabled()
  await expect(type).toHaveAccessibleDescription(fixed)
  await shot('type-fixed')

  await dialog.getByLabel('Question').fill('What do you eat?')
  await dialog.getByRole('button', { name: 'Remove choice 3' }).click()
  await save.click()
  await expect(dialog.getByRole('alert')).toHaveText(
    "“Vegan” can't be removed because a ticket picked it. It's back in the list, and you can rename it.",
  )
  await expect(dialog.getByLabel('Choice 3', { exact: true })).toHaveValue('Vegan')
  await expect(dialog.getByLabel('Question')).toHaveValue('What do you eat?')
  await shot('choice-picked')

  await dialog.getByLabel('Choice 3', { exact: true }).fill('Plant-based')
  await save.click()
  await expect(dialog).toHaveCount(0)
  await expect(questions(page)).toHaveText([
    /^What do you eat\?Pick several · OptionalNo dietary needs · Vegetarian · Plant-based · Halal/,
  ])
})

test('an owner whose question or list another organizer changed loses nothing of theirs', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const { id: questionId } = await addPresetQuestion(owner, org, slug, 'dietary')
  await addPresetQuestion(owner, org, slug, 'job_title')
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/questions`)
  await page.getByRole('button', { name: 'Edit Dietary needs' }).click()
  await dialog.getByLabel('Question').fill('Second save')
  await owner.rpc('event/updateQuestion', {
    orgSlug: org.slug,
    code: shortCodeOf(slug),
    questionId,
    version: 0,
    question: { label: 'First save', type: 'short_text', required: false },
  })
  const save = dialog.getByRole('button', { name: 'Save question' })
  await refusalIsInView(page, save, shot, 'edit-refused')
  await expect(dialog.getByRole('alert')).toContainText(
    'This question changed since you opened it.',
  )
  await expect(dialog.getByLabel('Question')).toHaveValue('Second save')
  await dialog.getByRole('button', { name: 'Reload' }).click()
  await expect(dialog.getByLabel('Question')).toHaveValue('First save')
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Close' }).click()

  await addPresetQuestion(owner, org, slug, 'company')
  await page.getByRole('button', { name: 'Move Job title up' }).click()
  await expect(main(page).getByRole('alert')).toContainText('This is the current list.')
  await expect(questions(page)).toHaveText([/^First save/, /^Job title/, /^Company/])
  await shot('order-refused')
})

test('a refetch under an open edit that removes its question keeps what is typed', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const { id: questionId } = await addPresetQuestion(owner, org, slug, 'company')
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')

  await page.clock.install()
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/questions`)
  await page.getByRole('button', { name: 'Edit Company' }).click()
  await dialog.getByLabel('Question').fill('A long draft')
  await addPresetQuestion(owner, org, slug, 'job_title')
  await owner.rpc('event/removeQuestion', {
    orgSlug: org.slug,
    code: shortCodeOf(slug),
    questionId,
    version: 0,
  })
  await refocus(page, 'event/questions')
  await expect(
    page.getByRole('button', { name: 'Edit Job title', includeHidden: true }),
  ).toBeAttached()
  await expect(dialog.getByLabel('Question')).toHaveValue('A long draft')
  await dialog.getByRole('button', { name: 'Save question' }).click()
  await expect(dialog.getByRole('alert')).toContainText(
    'This question changed since you opened it.',
  )
  await expect(dialog.getByLabel('Question')).toHaveValue('A long draft')
  await shot('draft-kept')
  await dialog.getByRole('button', { name: 'Reload' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(questions(page)).toHaveText([/^Job title/])
})

test('an owner removes a question once told how many tickets lose their answer', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  const company = await addPresetQuestion(owner, org, slug, 'company')
  await addPresetQuestion(owner, org, slug, 'dietary')
  const attendee = await signedInPerson(request, 'Ada Attendee')
  const shot = screenshots(page)
  const confirm = page.getByRole('alertdialog', { name: 'Remove Company?' })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/questions`)
  // Answered once the page has its list, so the confirm has to ask again.
  await register(attendee, slug, 2, [{ questionId: company.id, text: 'Acme' }])
  await page.getByRole('button', { name: 'Remove Company' }).click()
  await expect(confirm).toContainText('2 tickets answered it. Their answers are deleted too.')
  await expect(confirm).toContainText("This can't be undone.")
  await shot('confirm')
  await confirm.getByRole('button', { name: 'Keep it' }).click()
  await expect(questions(page)).toHaveCount(2)

  await page.getByRole('button', { name: 'Remove Company' }).click()
  await confirm.getByRole('button', { name: 'Remove' }).click()
  await expect(questions(page)).toHaveText([/^Dietary needs/])
  await expect(readyMade(page).getByRole('button', { name: 'Company' })).toBeVisible()
  await shot('removed')
})

test('an owner whose list changed elsewhere sees why a change is refused, then the current list', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const event = { orgSlug: org.slug, code: shortCodeOf(slug) }
  const { id: questionId } = await addPresetQuestion(owner, org, slug, 'dietary')
  const shot = screenshots(page)
  const confirm = page.getByRole('alertdialog')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/questions`)
  await addPresetQuestion(owner, org, slug, 'company')
  await readyMade(page).getByRole('button', { name: 'Company' }).click()
  await expect(main(page).getByRole('alert')).toHaveText('This question is already on the Event.')
  await expect(questions(page)).toHaveText([/^Dietary needs/, /^Company/])
  await shot('already-added')

  await page.getByRole('button', { name: 'Remove Dietary needs' }).click()
  await expect(confirm).toContainText('No ticket has answered it.')
  await owner.rpc('event/removeQuestion', { ...event, questionId, version: 0 })
  await confirm.getByRole('button', { name: 'Remove' }).click()
  await expect(confirm.getByRole('alert')).toContainText(
    'This question changed since you opened it.',
  )
  await shot('outdated')
  await confirm.getByRole('button', { name: 'Reload' }).click()
  await expect(confirm).toHaveCount(0)
  await expect(questions(page)).toHaveText([/^Company/])
})

test('an owner with 20 questions is told to remove one before adding another', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const event = { orgSlug: org.slug, code: shortCodeOf(slug) }
  for (let number = 1; number <= 20; number++) {
    const question = { label: `Question ${number}`, type: 'short_text', required: false }
    await owner.rpc('event/addQuestion', { ...event, question })
  }
  const shot = screenshots(page)
  const full = page.getByText('An Event can have up to 20 questions. Remove one to add another.')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/questions`)
  await expect(full).toBeVisible()
  await expect(writeOwn(page)).toHaveCount(0)
  await expect(readyMade(page)).toHaveCount(0)
  await shot('full')
  await page.getByRole('button', { name: 'Remove Question 20' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click()
  await expect(full).toHaveCount(0)
  await expect(writeOwn(page)).toBeVisible()
})

test('staff see the questions without any way to change them', async ({ page, request }) => {
  const staff = await signInPage(page, 'Sam Staff')
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addPresetQuestion(owner, org, slug, 'company')
  await addMember(owner, org, staff, 'staff')
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/questions`)
  await expect(page.getByText('Only owners and admins can change this Event.')).toBeVisible()
  await expect(questions(page)).toHaveText([/^CompanyShort text · Required$/])
  await expect(main(page).getByRole('button')).toHaveCount(0)
  await shot('read-only')
})
