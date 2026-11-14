# Domain glossary

The shared vocabulary for code, tests, issues and PRs. When a term changes, change it here first.

| Term | Meaning |
|---|---|
| **Person** | A human using Venuta. Global: one Person across all events and organizations. Has a **Profile** (professional details used for networking). |
| **Organization (Org)** | A tenant: the company or community that runs events. Owns events, communities and its members' roles. Every tenant-owned record carries `org_id`. |
| **Member** | A Person's membership in an Org, with a role (owner, admin, staff). |
| **Event** | A conference, meetup or other gathering run by an Org. Has a time zone, venue or online location, and an agenda. |
| **Session** | One item on an Event's agenda (talk, workshop, panel), with time, room and speakers. |
| **Ticket Type** | A kind of admission to an Event (e.g. Early Bird, VIP), with price and capacity. |
| **Registration** | A Person's sign-up for an Event, usually via a Ticket Type. The link between a Person and an Event. |
| **Check-in** | Marking a Registration as attended, typically by scanning its QR code. |
| **Connection** | A networking link between two Persons, persisting across Events. |
| **Community** | A persistent group run by an Org that outlives individual Events. |
| **Sponsor / Exhibitor** | An organization promoted at an Event; may collect leads from attendees. |

Open questions (resolve and record here):

- Is a speaker a role on a Session, or a separate entity?
- Can a Registration exist without a Ticket Type (free events)?
