import { requireNativeFunction } from '@nativue/core'

const randomUUID = requireNativeFunction<(version: 4 | 7) => string>('crypto.randomUUID')
const sha256 = requireNativeFunction<(text: string) => string>('crypto.sha256')

export interface RandomUUIDOptions {
  /**
   * 4 (the default): random. 7: starts with the time in milliseconds, so later ones sort after
   * earlier ones: keys for a database's index, records created offline.
   */
  version?: 4 | 7
}

//   Crypto.randomUUID()                 '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed'
//   Crypto.randomUUID({ version: 7 })   '019ad2c4-6f3b-7c1e-9a4f-3b2e8d1c0a77'
//   Crypto.sha256('abc')                'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
export const Crypto = {
  /** A UUID, lowercase, from the system's secure random generator. */
  randomUUID(options: RandomUUIDOptions = {}): string {
    const version = options.version ?? 4

    if (version !== 4 && version !== 7) throw new TypeError('Crypto.randomUUID: version is 4 or 7')

    return randomUUID(version)
  },

  /** The SHA-256 of the text's UTF-8 bytes, as 64 lowercase hex digits. */
  sha256(text: string): string {
    if (typeof text !== 'string') throw new TypeError('Crypto.sha256 takes a string')

    return sha256(text)
  },
}
