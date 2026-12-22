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
  readonly #bucketUrl: string
  readonly #client: AwsClient

  constructor({ endpoint, bucket, ...credentials }: S3ImageStoreOptions) {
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

  async delete(key: string) {
    await this.#request('DELETE', key)
  }

  async #request(method: 'PUT' | 'DELETE', key: string, init?: RequestInit) {
    const response = await this.#client.fetch(`${this.#bucketUrl}/${key}`, { ...init, method })
    if (!response.ok) {
      throw new Error(`S3 ${method} ${key}: ${response.status} ${await response.text()}`)
    }
  }
}
