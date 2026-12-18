# Domain glossary

The shared vocabulary for code, tests, issues and PRs. When a term changes, change it here first.

| Term | Meaning |
|---|---|
| **Person** | A human using Venuta. Global: one Person across all events and organizations. Has a **Profile**: what Venuta shows of them (display name, photo, headline and company), seeded from the sign-up and used for networking. |
| **Organization (Org)** | A tenant: the company or community that runs events. Owns events, communities and its members' roles. Sells its paid tickets itself, through the Stripe account its owner connects. Has a support email that its attendees see with their Registration, for free and paid Events, and may link to terms hosted on its own site (an https URL); only the owner changes either. Every tenant-owned record carries `org_id`. |
| **Member** | A Person's membership in an Org, with a role (owner, admin, staff). |
| **Invitation** | An owner's or admin's offer, sent to an email address, to become a Member of their Org as admin or staff. Only a Person signed in with that address can accept it; it expires after 48 hours and can be revoked while pending. |
| **Event** | A conference, meetup or other gathering run by an Org. Has a time zone, a currency for its Ticket Types (by default its Org's Stripe account's; fixed once it has Orders), a venue or an online join link (shown in the app only to its Org's Members and registered Persons, also emailed on Event changes to the Attendees of its live tickets or to the Buyer for unnamed tickets), an agenda and a **Name every ticket** switch. It is **Draft** (seen only by Members), **Published** (public, open for Registration until it starts; back to Draft only while nobody is registered, pending Registrations included) or **Cancelled** (by an owner or admin before it starts, which expires its open Checkouts, then cancels its Registrations and pending Orders; the organizer refunds paid ones in Stripe; final, its public page says so, it takes no Registrations and no edits); "ended" follows from its end time, which must be in the future when the Event is saved, an ended Published Event can't be edited and an ended Draft can't be published. Owners and admins manage Events; staff see them. |
| **Session** | One item on an Event's agenda (talk, workshop, panel), with time, room and Speakers. |
| **Speaker** | A person presenting at Sessions, owned by an Org, with its own bio and photo for Event pages. May be linked to a Person, but need not be (organizers add speakers who never sign up). |
| **Ticket Type** | A kind of admission to an Event (e.g. Early Bird, VIP), with a price including VAT, a VAT rate (0–100%) and a capacity. Every Event has at least one; a new Event starts with a free "General admission" with no limit. Owners and admins add, edit and delete them (not one with Registrations); a price above 0 needs the Org's Stripe account to take payments. A price change applies only to later sales. |
| **Buyer** | The Person who placed an Order. |
| **Attendee** | The name and email on a Registration, which is linked to a Person once claimed. |
| **Registration** | A ticket for an Event via one Ticket Type, made through an Order. It may have no Person until its Attendee claims it. Only a Person with a verified email address can claim it. A claimed Registration always has an Attendee. Until the Event starts, the Buyer can name the Attendee of an active, unclaimed one or change it, with at most 5 email changes per ticket; the new address is emailed and only it can claim the ticket. **Pending** while its Order is being paid (it holds the seat), then active, or cancelled when the Checkout expires unpaid or the Event is cancelled; keeps the price and VAT it was sold at. Either the attendee or an organizer can cancel a free one; only an organizer can cancel a paid one, and refunds it in Stripe if they choose. |
| **Order** | One checkout of 1 to 10 Registrations for an Event by one Buyer, free or paid. Records its total and currency. The Org is the seller; invoices belong to the Order. A paid one records the Org's terms URL the Buyer accepted before paying, when the Org has one. |
| **Payment** | The payment provider's charge for one paid Order, on the Org's own Stripe account. |
| **Refund** | Money returned on a Payment, in full or in part. The organizer makes it in Stripe; Venuta records what Stripe reports (pending, succeeded or failed) and the attendee list shows each paid Order as paid, refunded, partly refunded or refund failed. An Order with a cancelled paid Registration "needs refund" until succeeded refunds cover it, and the list counts those Orders. A refund doesn't create a credit note for an invoiced Order; the organizer issues one in Stripe from the invoice, and the list reminds them to check once a refund of it succeeded. A refund never cancels a Registration, and Venuta sends no email for it: Stripe's receipt tells the buyer. |
| **Check-in** | Marking a Registration as attended, typically by scanning its QR code. |
| **Connection** | A networking link between two Persons, persisting across Events. |
| **Community** | A persistent group run by an Org that outlives individual Events. |
| **Sponsor / Exhibitor** | An organization promoted at an Event; may collect leads from attendees. |

Open questions (resolve and record here):

- None open.
