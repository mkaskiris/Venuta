# 9. Images upload through the Worker, one call per image slot

Status: accepted 2026-12-20 (P-VEN-24) · amended 2026-12-23 (VEN-151) · amended 2026-12-24 (VEN-186)

Images are stored through one S3-API adapter: R2 in staging and production, a local S3 container in development. Each image slot (a Profile's photo, an Org's logo, an Event's cover and square banner, a Performer's photo) is a nullable object-key column on the row that owns it, set by its own call that saves when the file is picked: the browser posts the file to our Worker, which checks its header (JPEG, PNG or WebP, at most 5 MB), stores it under a fresh random key and sets the column, separately from the JSON call that saves the record's other fields. We chose uploads through the Worker over presigned direct uploads, the common advice, because that advice answers limits we don't have: Lambda and Vercel cap request bodies at 6 and 4.5 MB, while a Worker takes 100 MB and is billed for CPU, not for waiting on a slow upload. A presigned upload to R2 would need a second call to check the bytes (R2 enforces only the signed Content-Type header, has no presigned POST for a size range, and a presigned URL can overwrite a checked file until it expires), plus a sweep for files never attached and CORS on the bucket.

## Considered options

- **A shared `image` table** with a foreign key per slot: attaching an image would write across the image module and its owner's, against [ADR 0001](0001-layering.md), and its metadata (size, dimensions, content type) has no reader; R2 keeps the content type with the object.
- **A polymorphic table** (`owner_type`, `owner_id`): the database can't enforce its foreign keys, so deleting an Org leaves rows pointing at nothing, and every query needs its own `org_id` check.
- **Sending the image with the form's Save** (multipart): every form that carries an image learns multipart, a bad file fails the whole Save instead of the pick, and Event creation's cover step would still need a call that saves only the image.
- **Uploading on pick and linking on Save**: needs temporary keys, a copy and a lifecycle rule to stop another person's upload being attached.

## Consequences

- No call accepts a storage key from the browser: a slot's call writes the file it received, so there is nothing to check ownership of and no file waiting to be attached.
- An Event image call is a write under the Event ([ADR 0005](0005-concurrent-writes.md)): it stores the file first, then under the lock checks Cancelled, ended and `version`, sets the key and returns the new `version` for the page to adopt. A Performer's photo checks and returns the Performer's own `version`, not the Event's. A refused call deletes the file it stored.
- An image can be copied between rows, as when a Performer is added from another Event: the file is copied to a fresh key, never shared, so replacing or removing one row's image can't break the other's. The browser names the row to copy from, not the key, and the server finds it within the Org. The copy is made before the transaction and deleted if the write is refused.
- A replaced or removed image's old object is deleted after commit. Files left by a crash or a failed delete are tolerated until Org or Person deletion makes a sweep worth building.
- A new single slot is a new column and a new value in its call's slot list; a gallery will be a join table whose rows carry the key.
- The original is stored as uploaded. Resizing and format conversion happen at delivery through Cloudflare image transformations; locally, pages get the original.
- Video is not covered. It needs transcoding and its own upload path (likely Cloudflare Stream), decided when it is specced.
