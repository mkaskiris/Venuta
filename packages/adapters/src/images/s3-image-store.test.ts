import { randomUUID } from 'node:crypto'
import { images } from '@venuta/core/testing'
import { describe, expect, it } from 'vitest'
import { S3ImageStore } from './s3-image-store.ts'

const {
  S3_ENDPOINT: endpoint = '',
  S3_REGION: region = '',
  S3_BUCKET: bucket = '',
  S3_ACCESS_KEY_ID: accessKeyId = '',
  S3_SECRET_ACCESS_KEY: secretAccessKey = '',
  IMAGE_BASE_URL: baseUrl = '',
} = process.env

// Needs the bucket .env.example describes: `pnpm db:up` starts it, and CI does.
describe.skipIf(!endpoint)('S3ImageStore on RustFS', () => {
  const store = new S3ImageStore({ endpoint, region, bucket, accessKeyId, secretAccessKey })

  it('puts an image the public can read, and deletes it', async () => {
    const key = `test/${randomUUID()}`

    await store.put(key, { contentType: 'image/webp', bytes: images.webpLossy })

    const served = await fetch(`${baseUrl}/${key}`)
    expect(served.status).toBe(200)
    expect(served.headers.get('content-type')).toBe('image/webp')
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(images.webpLossy)

    await store.delete(key)

    expect((await fetch(`${baseUrl}/${key}`)).ok).toBe(false)
    await expect(store.delete(key)).resolves.toBeUndefined()
  })

  it('copies an image, which stays when the original is deleted', async () => {
    const original = `test/${randomUUID()}`
    const copy = `test/${randomUUID()}`
    await store.put(original, { contentType: 'image/webp', bytes: images.webpLossy })

    await store.copy(original, copy)
    await store.delete(original)

    const served = await fetch(`${baseUrl}/${copy}`)
    expect(served.status).toBe(200)
    expect(served.headers.get('content-type')).toBe('image/webp')
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(images.webpLossy)
    await store.delete(copy)

    await expect(store.copy(original, copy)).rejects.toThrow(/^S3 PUT test.*: 404/)
  })

  it('throws what the store answers when it refuses', async () => {
    const wrongKey = new S3ImageStore({
      endpoint,
      region,
      bucket,
      accessKeyId,
      secretAccessKey: 'wrong',
    })
    const image = { contentType: 'image/png', bytes: images.png }

    await expect(wrongKey.put(`test/${randomUUID()}`, image)).rejects.toThrow(/^S3 PUT test.*: 403/)
  })
})
