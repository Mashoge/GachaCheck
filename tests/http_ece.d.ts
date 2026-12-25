// http_ece has no types of its own: just what the push tests use (the receiving side of RFC 8188/8291)
declare module 'http_ece' {
  export function decrypt(buffer: Buffer, params: { version: 'aes128gcm'; privateKey: unknown; authSecret: Buffer }): Buffer
}
