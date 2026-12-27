# 10. Ticket PDFs are drawn with pdfkit when the email is sent

Status: accepted 2026-12-27 (VEN-233)

A Buyer's Order confirmation carries one PDF per unnamed ticket, to forward or open at the door without signing in. The Worker draws each one with pdfkit while it sends the email, in Inter, and stores it nowhere. This replaces pdf-lib, which `docs/STACK.md` had named before any PDF was needed.

## Considered options

- **pdf-lib**: with part of a font embedded, version 1.17 lost most letters, and its maintained fork crashed. Embedding the whole font instead makes every file hundreds of kilobytes.
- **Cloudflare Browser Rendering**: draws HTML, but it is a second service to run, limit and pay for, for one fixed layout.
- **Plus Jakarta Sans**, the interface's font: it has no Greek. Inter covers Latin, Greek and Cyrillic.
- **Inter through Fontsource**, as the interface's fonts are: it splits each weight into one file per script, so one line of mixed text would need several fonts. `@expo-google-fonts/inter` has each weight as one file.
- **Storing the files, or a download on My tickets**: a stored file is a working QR code to protect and delete, and naming a ticket gives it a new code.

## Consequences

- pdfkit throws as it loads when `import.meta.url` is undefined, as it is in a bundled Worker, so `vite.config.ts` defines it for the server build. Vitest runs pdfkit's Node build and can't show this; the e2e specs run the built Worker.
- pdfkit and the two font files are about 1.9 MB before compression. They load only when a PDF is made; nothing on another request's path may import them.
- A character Inter lacks, such as an emoji or Chinese, is left out of the PDF.
- A PDF's code stops working when its ticket is named, and the PDF says so. A changed Event leaves the code valid but the printed time and place old; the Buyer gets the change email.
