/**
 * Holds uploaded images under object keys. All application code stores images
 * through this interface; the S3 store (R2, RustFS locally) is an adapter.
 */
export interface ImageStore {
  put(key: string, image: { contentType: string; bytes: Uint8Array<ArrayBuffer> }): Promise<void>
  /** Copies the image at `from` to `to`, and fails when no object has `from`. */
  copy(from: string, to: string): Promise<void>
  /** Does nothing when no object has `key`. */
  delete(key: string): Promise<void>
}
