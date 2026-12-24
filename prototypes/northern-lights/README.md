# Northern Lights prototyping log

How Venuta got from Black & Gold to the Northern Lights look and collectible tickets. Most of it happened on 24 December 2026; the first rounds are from 12 and 13 December.

This branch is a record and is not for merging. To try a prototype, download its HTML file and open it in a browser. The controls are at the top of the page, or at the bottom in the earliest rounds. **[final.html](final.html) is the design we chose.** Where an older step disagrees with it, `final.html` wins; where it disagrees with a Linear ticket, the ticket wins.

| Step | File | What it was for | Result |
|---|---|---|---|
| Earlier | [earlier-brand-feel.html](earlier-brand-feel.html) | Overall feel | Explored |
| 1 | [step-1-palettes.html](step-1-palettes.html) | Eight colour palettes | Northern Lights comes from here |
| 2 | [step-2-layouts.html](step-2-layouts.html) | Four palettes, each with its own layout | Its Northern Lights layout became the base |
| Earlier | [earlier-slipstream-mulberry.html](earlier-slipstream-mulberry.html) | Two new directions | Not chosen |
| Earlier | [Round 3, on its own branch](https://github.com/mkaskiris/Venuta/tree/prototype/brand-black-gold) | Black & Gold, Northern Lights and a mint version | Black & Gold was chosen and built |
| First try | Screenshots only | Northern Lights colours on the Black & Gold app | Turned down |
| 3 | [step-3-ticket-styles.html](step-3-ticket-styles.html) | A vertical ticket in place of the picture | Aurora with the Poster date |
| 4 | [step-4-ticket-types.html](step-4-ticket-types.html) | A different ticket for each type, and a collection | Kept |
| 5 | [step-5-photo-places.html](step-5-photo-places.html) | Where event photos go | Framed for the banner, behind the page for the cover |
| 6 | [step-6-auto-layout.html](step-6-auto-layout.html) | The page arranges itself from the uploads | Kept |
| 7 | [step-7-phone.html](step-7-phone.html) | Phone version | Kept |
| 8 | [step-8-my-tickets.html](step-8-my-tickets.html) | Several upcoming events, QR codes, details | Kept |
| 9 | [step-9-buying.html](step-9-buying.html) | Mixed tickets, names and questions | Kept |
| 10 | [final.html](final.html) | Signed-out buyers and sold-out tickets | **Chosen** |

## Earlier rounds (12 and 13 December)

- **Brand feel** compared three moods: Calm professional, Editorial warm and Bold playful.
- **Step 1** compared Modern Minimal, Amber Minimal, Northern Lights, Candyland, Neo-Brutalism, Doom 64, Retro Sunset and Black & Yellow.
- **Step 2** gave Black & Gold, Black & Yellow, Northern Lights and a new one called Signal their own fonts, corners and layouts.
- **Slipstream and Mulberry** were two new directions, drawn with artwork.
- **Round 3** refined Black & Gold, Northern Lights and a mint version. Black & Gold won and was built into the app.

![Slipstream](screenshots/earlier-as-slipstream-dark-event.webp)
![Mulberry](screenshots/earlier-as-mulberry-dark-event.webp)
![Black & Gold, round 3](screenshots/earlier-r3-gold-dark-event-photo.webp)

## First try: only the colours

The request was to switch the app to the Northern Lights colours and keep everything else. This was built in the real app, not as a prototype.

**Feedback:** it looked kind of bad. Restructure it around the Northern Lights layout from step 2, with the ticket in place of the picture. Iterate quickly instead of testing each version.

![Event page, dark](screenshots/event-dark.webp)
![Event page, light](screenshots/event-light.webp)
![Organizer page, dark](screenshots/organizer-dark.webp)

More: [organizer, light](screenshots/organizer-light.webp), home [dark](screenshots/home-dark.webp) and [light](screenshots/home-light.webp), event list [dark](screenshots/list-dark.webp) and [light](screenshots/list-light.webp).

## Step 3: a ticket instead of a picture

The ticket from the first try, turned vertical, replaced the picture on the step 2 page. It came in three colours (Aurora, Solid green, Glass) and two date styles (Poster, Rounded).

**Feedback:** Aurora with the Poster date. The gradient in the event title had to go. New idea: picking another ticket type should bring out a different ticket, such as a gold one, and tickets could be collected in My tickets.

![Aurora](screenshots/ticket-aurora.webp)
![Glass](screenshots/ticket-glass.webp)
![Solid green, light](screenshots/ticket-solid-light.webp)

## Step 4: a ticket for each type, and a collection

Each ticket type got its own ticket, stacked behind the selected one. Picking a type slides its ticket out to the front. In My tickets, tickets tilt, shine and turn over to a QR code. The title became one plain colour.

**Feedback:** loved, especially the motion, click and hover animations. Every later step had to keep the switching animation. Open problem: where do photos go?

![Gold sliding out](screenshots/collect-swap.webp)
![Gold selected](screenshots/collect-gold.webp)
![My tickets](screenshots/collect-mine.webp)

## Step 5: where photos go

Five options: no photo, framed in the ticket, filling the ticket, a banner above the page, and behind the page.

**Feedback:** behind the page for the wide cover, and framed for the square image. No photo and filling the ticket were also liked. Banners often carry sponsor logos. Offering every option was considered, but choosing is hard.

![Framed](screenshots/photo-framed.webp)
![Fills the ticket](screenshots/photo-full.webp)
![Banner](screenshots/photo-banner.webp)
![Behind the page](screenshots/photo-behind.webp)
![Collection with photos](screenshots/photo-mine.webp)

## Step 6: the page arranges itself

Nobody picks a layout. The page follows what the organizer uploads:

| Uploaded | Result |
|---|---|
| Nothing | Plain ticket with the big date, Northern Lights background |
| Cover (16:9) | Plain ticket, with the cover's colours behind the page |
| Banner (1:1) | Banner framed in the ticket, Northern Lights background |
| Both | Banner in the ticket, cover colours behind |

Filling the ticket was dropped because it hides the bottom of the image, where logos usually are. The cover is heavily blurred so its own text doesn't clash with the page. Sponsors were sketched as their own section; that still needs its own spec.

**Feedback:** make the phone version as well.

![Salsa party, both images](screenshots/auto-both-salsa.webp)
![Corporate breakfast, both images](screenshots/auto-both-corp.webp)
![Cover only](screenshots/auto-cover.webp)
![My tickets](screenshots/auto-mine.webp)

## Step 7: phone

Swiping the ticket switches type. **Get ticket** stays at the bottom and opens a panel that has the ticket stack in it, so the animation stays in view while choosing.

**Feedback:** looks cool, but needs refining. What happens with more than one upcoming ticket? Clicking a ticket for its QR code made it disappear. My tickets needs more information.

![Event page on a phone](screenshots/phone-event.webp)
![My tickets on a phone](screenshots/phone-tickets.webp)

## Step 8: My tickets

- Upcoming events are a stack you swipe through, soonest first, with the details below.
- Tickets for friends are listed by person. While a QR code is showing, swiping moves to the next person's code.
- Past tickets moved to a Collection tab, with an "I was there" stamp on the back.
- The disappearing QR code was a bug in the prototype, and is fixed.

**Feedback:** good for now. Opening on the QR code on the day of the event was suggested and left out. Before going to Linear, the prototype still needed mixed tickets, named tickets and questions. Numbers such as "38 going", "12 left" and ticket numbers are liked, but who sees them needs care, so they went to the backlog.

![Upcoming tickets and QR codes](screenshots/mine-upcoming.webp)
![Details, collection and a past ticket](screenshots/mine-more.webp)
![My tickets on desktop](screenshots/mine-desktop.webp)

## Step 9: buying

One order can mix ticket types. Names and questions are filled in one ticket at a time, and the name appears on the ticket while typing. Paying too early opens the first unfinished ticket.

**Feedback:** the buying flow is right.

![Buying on a phone](screenshots/buy-phone.webp)
![Buying on desktop](screenshots/buy-desktop.webp)
![After buying](screenshots/buy-after.webp)

## Step 10: signed out and sold out (final)

All three changes were made in `final.html`, so the replaced versions were not kept.

1. **Sold out** first turned the ticket grey with a large stamp. **Feedback:** more muted, less grey. Now the ticket keeps its own colour, softer and without the glow, with a small label over the barcode.
2. **Signed-out buyers** first went straight to an email code. **Feedback:** offer sign in, sign up or continue as guest. Now all three are there, and the chosen tickets stay selected.
3. **Result:** "looks good".

![Signed out](screenshots/signed-out.webp)
![Sold out](screenshots/sold-out.webp)

## Settled after the prototypes

These differ from what some prototypes show, or aren't in them:

- **Stamp:** every past ticket gets "I was there". It is for fun, so no check-in is needed and no check-in time is shown.
- **Ticket looks:** Aurora, Gold, Frost, Ember and Violet, given out in that order. Organizers can switch between them. No custom colours.
- **Banner:** always saved as a square with the app's existing cropper. Organizers can zoom out to fit the whole image, and blur fills the gaps.
- **Sign-up email:** one email with both a code and a link.
- **Online events:** nothing special is built for them for now.

## Where it went in Linear

Each project can be delivered on its own, in this order:

1. [Northern Lights look](https://linear.app/venuta/project/northern-lights-look-83ceb68fd94c)
2. [Event page and buying](https://linear.app/venuta/project/event-page-and-buying-a6783d983f3e)
3. [My tickets and collection](https://linear.app/venuta/project/my-tickets-and-collection-303a7956cd78)
4. [Organizer pages](https://linear.app/venuta/project/organizer-pages-d555cf1bf0f4), which needs its own prototype first
5. [Registration questions](https://linear.app/venuta/project/registration-questions-3f1ce348a176)

The attendance numbers are in the backlog as VEN-179. Sponsors still needs its own session.
