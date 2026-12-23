import type { ImageStore } from '@venuta/core'
import { AwsClient } from 'aws4fetch'

export interface S3ImageStoreOptions {
  /** The S3 API's address without the bucket, e.g. http://localhost:9000 */
  endpoint: string
  /** `auto` for R2. */
  region: string
  bucket: string
  accessKeyId: string
  secretAccessKey: string
}

/** Stores images in a bucket of any S3-compatible service: R2 deployed, RustFS locally. */
export class S3ImageStore implements ImageStore {
  readonly #bucket: string
  readonly #bucketUrl: string
  readonly #client: AwsClient

  constructor({ endpoint, bucket, ...credentials }: S3ImageStoreOptions) {
    this.#bucket = bucket
    this.#bucketUrl = `${endpoint.replace(/\/$/, '')}/${bucket}`
    // The default of 10 retries can hold a request for about a minute.
    this.#client = new AwsClient({ ...credentials, service: 's3', retries: 2 })
  }

  async put(key: string, image: { contentType: string; bytes: Uint8Array<ArrayBuffer> }) {
    await this.#request('PUT', key, {
      headers: { 'content-type': image.contentType },
      body: image.bytes,
    })
  }

  async copy(from: string, to: string) {
    const answer = await this.#request('PUT', to, {
      headers: { 'x-amz-copy-source': `/${this.#bucket}/${from}` },
    })
    // S3 answers 200 before it copies, so a copy that then fails is told only in the body.
    if (answer.includes('<Error>')) throw new Error(`S3 copy ${from} to ${to}: ${answer}`)
  }

  async delete(key: string) {
    await this.#request('DELETE', key)
  }

  async #request(method: 'PUT' | 'DELETE', key: string, init?: RequestInit) {
    const response = await this.#client.fetch(`${this.#bucketUrl}/${key}`, { ...init, method })
    const answer = await response.text()
    if (!response.ok) throw new Error(`S3 ${method} ${key}: ${response.status} ${answer}`)
    return answer
  }
}
