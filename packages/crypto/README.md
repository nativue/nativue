# @nativue/crypto

UUIDs and SHA-256 hashes, computed natively, in a [nativue](https://github.com/nativue/nativue) app.

```sh
npm install @nativue/crypto
```

Then rebuild the app (`npm run ios`, `npm run android`): its native code is linked when the app is
built.

```ts
import { Crypto } from '@nativue/crypto'

Crypto.randomUUID() // '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed'
Crypto.sha256('abc') // 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
```

| Function       |                                                                               |
| -------------- | ----------------------------------------------------------------------------- |
| `randomUUID()` | a random version 4 UUID, lowercase, from the system's secure random generator |
| `sha256(text)` | the SHA-256 of the text's UTF-8 bytes, as 64 lowercase hex digits             |

Both are synchronous. iOS uses `UUID` and CryptoKit; Android, `java.util.UUID` and `MessageDigest`.

## Permissions

None.
