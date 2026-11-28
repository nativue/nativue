import { requireNativeFunction } from '@nativue/core'

const randomUUID = requireNativeFunction<() => string>('crypto.randomUUID')
const sha256 = requireNativeFunction<(text: string) => string>('crypto.sha256')

//   Crypto.randomUUID()   '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed'
//   Crypto.sha256('abc')  'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
export const Crypto = {
  /** A random (version 4) UUID, lowercase, from the system's secure random generator. */
  randomUUID(): string {
    return randomUUID()
  },

  /** The SHA-256 of the text's UTF-8 bytes, as 64 lowercase hex digits. */
  sha256(text: string): string {
    if (typeof text !== 'string') throw new TypeError('Crypto.sha256 takes a string')

    return sha256(text)
  },
}
