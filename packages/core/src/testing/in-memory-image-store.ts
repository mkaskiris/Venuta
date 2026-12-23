import type { ImageStore } from '../images/image-store.ts'

/** Test adapter: keeps objects in memory. */
export class InMemoryImageStore implements ImageStore {
  readonly objects = new Map<string, { contentType: string; bytes: Uint8Array<ArrayBuffer> }>()
  #deletesFail = false

  async put(
    key: string,
    image: { contentType: string; bytes: Uint8Array<ArrayBuffer> },
  ): Promise<void> {
    this.objects.set(key, image)
  }

  async copy(from: string, to: string): Promise<void> {
    const image = this.objects.get(from)
    if (!image) throw new Error(`No image has the key ${from}`)
    this.objects.set(to, image)
  }

  async delete(key: string): Promise<void> {
    if (this.#deletesFail) throw new Error(`Deleting ${key} failed`)
    this.objects.delete(key)
  }

  /** Makes every later `delete` fail. */
  failDeletes(): void {
    this.#deletesFail = true
  }
}
