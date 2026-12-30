import { ticketLooks } from '@venuta/core/rules'
import type { VariantProps } from 'class-variance-authority'
import { Plus } from 'lucide-react'
import { type ComponentProps, type ReactNode, useState } from 'react'
import { Temporal } from 'temporal-polyfill'
import { DateTimeField } from '#/components/date-time-field'
import { EmailField } from '#/components/email-field'
import { PageHeader } from '#/components/page-section'
import { Field, TextAreaField, TextField } from '#/components/text-field'
import { TimeZoneField } from '#/components/time-zone-field'
import { Alert, AlertDescription, AlertTitle } from '#/components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '#/components/ui/alert-dialog'
import { Avatar, type avatarVariants } from '#/components/ui/avatar'
import { Button, type buttonVariants } from '#/components/ui/button'
import { CapacityBar } from '#/components/ui/capacity-bar'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardPerforation,
  CardRow,
  CardRows,
  CardTitle,
} from '#/components/ui/card'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '#/components/ui/dialog'
import { Headline } from '#/components/ui/headline'
import type { InputSize } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { Menu, MenuItem } from '#/components/ui/menu'
import { NativeSelect, NativeSelectOption } from '#/components/ui/native-select'
import { SearchInput } from '#/components/ui/search-input'
import { Segment, Segments } from '#/components/ui/segments'
import { StatusText } from '#/components/ui/status-text'
import { Switch } from '#/components/ui/switch'
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { DateTile } from '#/modules/event/date-tile'
import { SmallTicket, Ticket, TicketSwatch } from '#/modules/event/ticket'
import css from '#/styles.css?raw'

/** Lists every member of `K`. A variant added to a component fails to compile until it's listed here. */
const every = <K extends string>(members: Record<K, true>) => Object.keys(members) as K[]

type Variant<T> = NonNullable<T>
const buttonVariantNames = every<Variant<VariantProps<typeof buttonVariants>['variant']>>({
  default: true,
  destructive: true,
  outline: true,
  secondary: true,
  ghost: true,
  overlay: true,
  link: true,
})
const buttonSizes = every<Variant<VariantProps<typeof buttonVariants>['size']>>({
  default: true,
  xs: true,
  sm: true,
  lg: true,
  icon: true,
  'icon-xs': true,
  'icon-sm': true,
  'icon-lg': true,
})
const avatarSizes = every<Variant<VariantProps<typeof avatarVariants>['size']>>({
  sm: true,
  lg: true,
  xl: true,
})
const alertVariants = every<Variant<ComponentProps<typeof Alert>['variant']>>({
  default: true,
  destructive: true,
})
const statuses = every<ComponentProps<typeof StatusText>['variant']>({
  done: true,
  paid: true,
  free: true,
  paymentPending: true,
  cancelled: true,
  draft: true,
  published: true,
  on_sale: true,
  not_on_sale_yet: true,
  sales_ended: true,
  working: true,
  scheduled: true,
  used_up: true,
  ended: true,
  off: true,
})
const headlineSizes = every<Variant<ComponentProps<typeof Headline>['size']>>({
  default: true,
  compact: true,
  card: true,
})
const inputSizes = every<InputSize>({
  default: true,
  lg: true,
  code: true,
})
const selectSizes = every<Variant<ComponentProps<typeof NativeSelect>['size']>>({
  default: true,
  sm: true,
})

/** The custom properties of the first `:root { }` in `block`. */
function declarations(block: string) {
  const body = block.match(/:root\s*\{([^}]+)\}/)?.[1] ?? ''
  const values: Record<string, string> = {}
  for (const [, name, value] of body.matchAll(/--([\w-]+):\s*([^;]+);/g)) {
    if (name && value) values[name] = value.trim()
  }
  return values
}

const [lightBlock = '', darkBlock = ''] = css
  .replace(/\/\*.*?\*\//gs, '')
  .split(/@media\s*\(prefers-color-scheme:\s*dark\)/)
const light = declarations(lightBlock)
const dark = { ...light, ...declarations(darkBlock) }

function resolve(theme: Record<string, string>, value: string): string {
  const alias = value.match(/^var\(--([\w-]+)\)$/)?.[1]
  const target = alias ? theme[alias] : undefined
  return target ? resolve(theme, target) : value
}

/** Translucent colours are shown on their own mode's page, not on the one this page is in. */
const overPage = (theme: Record<string, string>, color: string) =>
  `linear-gradient(${color}, ${color}), ${theme.background}`

const colors = Object.keys(light).filter((name) =>
  resolve(light, light[name] ?? '').startsWith('#'),
)
const others = Object.keys(light).filter((name) => !colors.includes(name))

const sampleTicket = {
  orgName: 'Northwind',
  ticketType: 'Standard',
  startsAt: new Date('2027-01-21T07:00:00Z'),
  endsAt: new Date('2027-01-21T16:00:00Z'),
  timeZone: 'Europe/Amsterdam',
}
const longTicket = {
  ...sampleTicket,
  orgName: 'The Northwind Collective for Product Leaders',
  ticketType: 'Early bird with breakfast and workshops',
  startsAt: new Date('2027-01-20T17:00:00Z'),
  endsAt: new Date('2027-01-20T21:00:00Z'),
  timeZone: 'Asia/Kolkata',
}
const festivalTicket = {
  ...sampleTicket,
  startsAt: new Date('2027-01-29T07:00:00Z'),
  endsAt: new Date('2027-01-31T16:00:00Z'),
}
const sampleSessions = [
  { id: 'interviews', title: 'Customer Interviews That Work', day: 1, startsAt: '10:00' },
  { id: 'pricing', title: 'Pricing Teardown', day: 2, startsAt: '09:30' },
  { id: 'roadmaps', title: 'Roadmaps', day: 3, startsAt: '14:00' },
]
const nextMonth = new Date('2027-02-02T16:00:00Z')

const banner = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#4a1048"/><circle cx="5" cy="4" r="2.5" fill="#ffd23f"/><rect y="9" width="10" height="1" fill="#fff"/></svg>',
)}`

/** One titled part of this page, ruled off from the next by a hairline. */
function PageSection({
  title,
  description,
  children,
}: {
  title: string
  description?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="space-y-5 border-b py-8">
      <header className="space-y-1">
        <h2 className="text-xl">{title}</h2>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </header>
      {children}
    </section>
  )
}

function DateAndZone() {
  const [date, setDate] = useState('2027-01-21')
  const [time, setTime] = useState('18:00')
  const [zone, setZone] = useState('Europe/Athens')
  return (
    <>
      <DateTimeField
        label="DateTimeField"
        timeLabel="DateTimeField time"
        date={{ name: 'ds-date', error: null, value: date, onChange: setDate }}
        time={{ name: 'ds-time', error: null, value: time, onChange: setTime }}
        range={{ start: date, end: '2027-01-23' }}
        today={Temporal.PlainDate.from('2027-01-13')}
      />
      <TimeZoneField
        name="ds-zone"
        label="TimeZoneField"
        value={zone}
        wallClock={`${date}T${time}`}
        onChange={setZone}
      />
    </>
  )
}

export default function DesignSystem() {
  return (
    <main className="mx-auto max-w-5xl px-4 py-10 sm:px-8">
      <PageHeader
        title="Design system"
        description="Dev only. Every token is read from styles.css and every sample is the real component, so this page changes when they do."
      />

      <PageSection
        title="Colors"
        description="Light on the left of each swatch, dark on the right. The app follows the OS theme."
      >
        <div className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-4">
          {colors.map((name) => {
            const lightColor = resolve(light, light[name] ?? '')
            const darkColor = resolve(dark, dark[name] ?? '')
            return (
              <div key={name} className="space-y-1.5">
                <div className="flex h-12 overflow-hidden rounded-md border">
                  <span className="flex-1" style={{ background: overPage(light, lightColor) }} />
                  <span className="flex-1" style={{ background: overPage(dark, darkColor) }} />
                </div>
                <p className="font-mono text-xs">--{name}</p>
                <p className="font-mono text-xs text-muted-foreground">
                  {lightColor} · {darkColor}
                </p>
              </div>
            )
          })}
        </div>
        <ul className="font-mono text-xs text-muted-foreground">
          {others.map((name) => (
            <li key={name}>
              --{name}: {light[name]}
            </li>
          ))}
        </ul>
      </PageSection>

      <PageSection
        title="Type"
        description="All of it is Plus Jakarta Sans; h1 to h3 get their weight from the base layer, so set only the size. Anton (font-ticket) is for the date on a ticket."
      >
        {headlineSizes.map((size) => (
          <Headline key={size} as="h3" size={size}>
            Headline {size}
          </Headline>
        ))}
        <h3 className="text-xl">CardTitle</h3>
        <p className="font-ticket text-5xl uppercase">13 Feb</p>
        <p>Body text. Doors open at 18:00; bring the email we send you.</p>
        <p className="text-sm text-muted-foreground">Secondary text, for descriptions and hints.</p>
        <a href="#top">A link</a>
      </PageSection>

      <PageSection
        title="Button"
        description="Pick a variant and size; don't restyle with className."
      >
        <div className="flex flex-wrap items-center gap-3">
          {buttonVariantNames.map((variant) => (
            <Button key={variant} variant={variant}>
              {variant}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {buttonSizes.map((size) => (
            <Button key={size} variant="outline" size={size} aria-label={size}>
              {size.startsWith('icon') ? <Plus /> : size}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button>
            <Plus /> With icon
          </Button>
          <Button disabled>Disabled</Button>
          <Button pending>Pending</Button>
          <Button working>Working…</Button>
          <Button variant="outline" aria-invalid>
            Invalid
          </Button>
        </div>
      </PageSection>

      <PageSection
        title="Fields"
        description="Field gives any control its label, hint and error, with one spacing. TextField and TextAreaField are a Field with an Input or a Textarea. Use lg in an AuthCard."
      >
        <div className="grid gap-5 sm:grid-cols-2">
          {inputSizes.map((size) => (
            <TextField
              key={size}
              name={`ds-input-${size}`}
              label={`TextField ${size}`}
              size={size}
              placeholder={size === 'code' ? '123456' : 'you@company.com'}
              hint="A hint sits under the input."
            />
          ))}
          <TextField
            name="ds-invalid"
            label="Invalid"
            defaultValue="not-an-email"
            error="Enter an email address."
          />
          <TextField
            name="ds-disabled"
            label="Disabled"
            defaultValue="Locked after publish"
            disabled
          />
          <div className="self-end">
            <SearchInput aria-label="SearchInput" placeholder="SearchInput" />
          </div>
          {selectSizes.map((size) => (
            <Field key={size} name={`ds-select-${size}`} label={`NativeSelect ${size}`}>
              {(control) => (
                <NativeSelect {...control} size={size}>
                  <NativeSelectOption>Staff</NativeSelectOption>
                  <NativeSelectOption>Admin</NativeSelectOption>
                  <NativeSelectOption>Owner</NativeSelectOption>
                </NativeSelect>
              )}
            </Field>
          ))}
          <Field name="ds-select-full" label="NativeSelect fullWidth">
            {(control) => (
              <NativeSelect {...control} fullWidth>
                <NativeSelectOption>Europe/Athens</NativeSelectOption>
              </NativeSelect>
            )}
          </Field>
          <DateAndZone />
          {[false, true].map((disabled) => (
            <div key={String(disabled)}>
              <Segments aria-label="Segments">
                {['EUR', 'GBP', 'USD'].map((code) => (
                  <Segment
                    key={code}
                    name={`ds-segments-${disabled}`}
                    defaultChecked={code === 'EUR'}
                    disabled={disabled}
                  >
                    {code}
                  </Segment>
                ))}
              </Segments>
            </div>
          ))}
          <Label>
            <Switch /> Switch off
          </Label>
          <Label>
            <Switch defaultChecked /> Switch on
          </Label>
          <div className="sm:col-span-2">
            <TextAreaField
              name="ds-textarea"
              label="TextAreaField"
              placeholder="What attendees should know"
            />
          </div>
        </div>
      </PageSection>

      <PageSection
        title="Avatar"
        description="The initials show until the image loads, and when there is none."
      >
        <div className="flex flex-wrap items-center gap-3">
          {avatarSizes.map((size) => (
            <Avatar key={size} size={size} src={null}>
              AL
            </Avatar>
          ))}
          <Avatar size="xl" src="/venuta.svg">
            V
          </Avatar>
        </div>
      </PageSection>

      <PageSection
        title="StatusText"
        description="A badge in the colour of its status, with an icon or dot so colour is never the only sign."
      >
        <div className="flex flex-wrap gap-x-8 gap-y-3">
          {statuses.map((status) => (
            <StatusText key={status} variant={status} />
          ))}
        </div>
      </PageSection>

      <PageSection title="Alert">
        {alertVariants.map((variant) => (
          <Alert key={variant} variant={variant}>
            <AlertTitle>Alert {variant}</AlertTitle>
            <AlertDescription>
              This event changed since you opened it. Reload to see the latest version.
            </AlertDescription>
          </Alert>
        ))}
      </PageSection>

      <PageSection
        title="Card"
        description="A Card holds one task, as AuthCard does. CardPerforation tears one in two. The organizer pages use the compact size, with their lists in CardRows."
      >
        <div className="grid items-start gap-8 md:grid-cols-2">
          <Card>
            <CardHeader>
              <Headline as="h3" size="card">
                Sign in
              </Headline>
            </CardHeader>
            <CardContent className="grid gap-4">
              <EmailField name="ds-card-email" label="Email" size="lg" />
              <Button size="lg">Sign in</Button>
              <Button variant="link">Email me a code instead</Button>
            </CardContent>
            <CardFooter className="justify-center border-t">
              <p className="text-sm text-muted-foreground">
                No account? <a href="#top">Sign up</a>
              </p>
            </CardFooter>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>CardTitle</CardTitle>
              <CardDescription>CardDescription sits under the title.</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm">CardContent.</p>
            </CardContent>
            <CardPerforation />
            <CardFooter>
              <p className="text-sm">CardFooter, torn off by a CardPerforation.</p>
            </CardFooter>
          </Card>
          <Card size="compact">
            <CardHeader>
              <CardTitle>Compact Card</CardTitle>
              <CardDescription>With CardRows, SmallTicket, CapacityBar and Menu.</CardDescription>
            </CardHeader>
            <CardRows>
              {(['frost', 'gold'] as const).map((look, i) => (
                <li key={look}>
                  <CardRow>
                    <SmallTicket look={look} />
                    <div className="flex-1 space-y-1.5 text-sm">
                      <p>{12 + 8 * i} of 20 taken</p>
                      <CapacityBar taken={12 + 8 * i} capacity={20} />
                    </div>
                    <Menu label={`More actions for ${look}`}>
                      <MenuItem onSelect={() => {}}>
                        <Plus aria-hidden /> Default
                      </MenuItem>
                      <MenuItem variant="destructive" onSelect={() => {}}>
                        <Plus aria-hidden /> Destructive
                      </MenuItem>
                    </Menu>
                  </CardRow>
                </li>
              ))}
            </CardRows>
          </Card>
        </div>
      </PageSection>

      <PageSection
        title="Ticket"
        description="The ticket of a Ticket Type in each of the five looks. It scales with its container, and shares the top line between a long Org and Ticket Type name. A banner takes the place of the large date, and either shrinks on a small ticket. A start that isn't known yet leaves its places marked. A ticket for several days shows the first and last. One for a number of Sessions has a slot for each, filled by those picked. TicketSwatch and SmallTicket are a look without the text, and DateTile is the Event's date alone."
      >
        <div className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-8">
          {ticketLooks.map((look) => (
            <Ticket key={look} {...sampleTicket} look={look} />
          ))}
        </div>
        <div className="grid items-start gap-8 sm:grid-cols-[22rem_10rem]">
          <Ticket {...longTicket} look="aurora" />
          <Ticket {...longTicket} look="violet" />
        </div>
        <div className="grid items-start gap-8 sm:grid-cols-[22rem_8.75rem_7rem]">
          <Ticket {...longTicket} look="gold" bannerUrl={banner} quantity={2} />
          <Ticket {...longTicket} look="frost" bannerUrl={banner} stamp="Sold out" />
          <Ticket {...longTicket} look="ember" bannerUrl={banner} attendeeName="Ada Lovelace" />
        </div>
        <div className="grid items-start gap-8 sm:grid-cols-[repeat(2,10rem)]">
          <Ticket {...sampleTicket} look="aurora" startsAt={null} />
          <Ticket {...sampleTicket} look="gold" timeKnown={false} />
        </div>
        <div className="grid items-start gap-8 sm:grid-cols-[22rem_10rem_8.75rem_7rem]">
          <Ticket {...festivalTicket} look="frost" />
          <Ticket {...festivalTicket} look="violet" admits={{ kind: 'days', days: [2] }} />
          <Ticket {...festivalTicket} look="aurora" endsAt={nextMonth} />
          <Ticket {...festivalTicket} look="gold" endsAt={nextMonth} bannerUrl={banner} />
        </div>
        <div className="grid items-start gap-8 sm:grid-cols-[22rem_10rem_8.75rem_7rem]">
          <Ticket
            {...festivalTicket}
            look="ember"
            admits={{ kind: 'sessions', count: 3 }}
            sessions={sampleSessions.slice(0, 2)}
          />
          <Ticket {...festivalTicket} look="aurora" admits={{ kind: 'sessions', count: 1 }} />
          <Ticket
            {...festivalTicket}
            look="gold"
            admits={{ kind: 'sessions', count: 5 }}
            sessions={sampleSessions}
          />
          <Ticket
            {...festivalTicket}
            look="frost"
            admits={{ kind: 'sessions', count: 8 }}
            sessions={sampleSessions}
          />
        </div>
        <div className="flex flex-wrap gap-3">
          {ticketLooks.map((look) => (
            <TicketSwatch key={look} look={look} />
          ))}
          {ticketLooks.map((look) => (
            <SmallTicket key={look} look={look} />
          ))}
          {(['sm', 'lg'] as const).map((size) => (
            <DateTile
              key={size}
              size={size}
              startsAt={sampleTicket.startsAt}
              timeZone={sampleTicket.timeZone}
            />
          ))}
        </div>
      </PageSection>

      <PageSection
        title="Table"
        description="Fills a Card. Below lg each row is a block, in which a cell places itself."
      >
        <Card size="compact">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Attendee</TableHead>
                <TableHead>Ticket</TableHead>
                <TableHead className="text-right">Price</TableHead>
                <TableHead>Payment</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell>Ada Lovelace</TableCell>
                <TableCell>General</TableCell>
                <TableCell className="text-right">€40.00</TableCell>
                <TableCell>
                  <StatusText variant="paid" />
                </TableCell>
              </TableRow>
              <TableRow>
                <TableCell>Alan Turing</TableCell>
                <TableCell>Community</TableCell>
                <TableCell className="text-right">€0.00</TableCell>
                <TableCell>
                  <StatusText variant="free" />
                </TableCell>
              </TableRow>
            </TableBody>
            <TableCaption>TableCaption</TableCaption>
          </Table>
        </Card>
      </PageSection>

      <PageSection title="Dialog and AlertDialog" description="AlertDialog backs ConfirmCancel.">
        <div className="flex flex-wrap gap-3">
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline">Open Dialog</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Dialog</DialogTitle>
                <DialogDescription>
                  A task that needs focus without leaving the page.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="outline">Close</Button>
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline">Open bottom Dialog</Button>
            </DialogTrigger>
            <DialogContent placement="bottom" aria-describedby={undefined}>
              <DialogTitle>Bottom Dialog</DialogTitle>
              Choices within reach of a thumb.
            </DialogContent>
          </Dialog>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="destructive">Open AlertDialog</Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Cancel this registration?</AlertDialogTitle>
                <AlertDialogDescription>
                  Ada loses her seat and gets an email. This can't be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep registration</AlertDialogCancel>
                <AlertDialogAction variant="destructive">Cancel registration</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </PageSection>
    </main>
  )
}
