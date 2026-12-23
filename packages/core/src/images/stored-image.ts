import { ok, type Result } from '@venuta/db'
import { checkImage, type ImageRefusal } from './image-check.ts'
import type { ImageStore } from './image-store.ts'

/**
 * Checks `file` and stores it under a fresh key in `folder`, returning the key. Call it outside
 * any transaction, and `discardImage` the key if the write that would keep it is refused.
 */
export async function storeImage(
  store: ImageStore,
  folder: string,
  file: Blob,
): Promise<Result<string, ImageRefusal>> {
  const checked = await checkImage(file)
  if (!checked.ok) return checked
  const key = freshKey(folder)
  await store.put(key, checked.value)
  return ok(key)
}

/** Copies the stored image `key` to a fresh key in `folder`, returning it. Call it as `storeImage`. */
export async function copyImage(store: ImageStore, folder: string, key: string): Promise<string> {
  const copy = freshKey(folder)
  await store.copy(key, copy)
  return copy
}

const freshKey = (folder: string) => `${folder}/${crypto.randomUUID()}`

/** Deletes an image no row points to. A failure only leaves the file behind (docs/adr/0009), so it is logged. */
export async function discardImage(store: ImageStore, key: string) {
  try {
    await store.delete(key)
  } catch (error) {
    console.error(`Deleting the image ${key} failed`, error)
  }
}
