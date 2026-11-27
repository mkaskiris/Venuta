# 4. Event links resolve by a short code

Status: accepted 2026-11-18

An Event's public URL is `/events/<title-slug>-<code>`, where the code is 8 lowercase letters and digits without lookalikes, unique across all Orgs. Only the code after the last hyphen is looked up; the title part is decoration, and a stale one (renamed Event) gets a 301 to the current URL. Shared links therefore survive title and Org slug changes, and organizers never edit or de-duplicate a slug.
