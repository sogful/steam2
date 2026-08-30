// port of chunk.cpp - per block decompression / decryption
// compression_type: 1=compressed, 2=compressed_and_encrypted, 3=encrypted
// aes-cfb always uses a fixed all zero 16 byte iv, matching the extractor

import { expandkey, encryptblock } from "./aes.js"
import { inflatezlib } from "./blob.js"

function cfbdecrypt(ciphertext,roundkeys,iv) {
    const plain = new Uint8Array(ciphertext.length)
    let feedback = iv.slice()
    for (let off=0; off<ciphertext.length; off+=16) {
        const keystream = feedback.slice()
        encryptblock(keystream,roundkeys)
        const blocklen = Math.min(16,ciphertext.length-off)
        for (let i=0; i<blocklen; i++) plain[off+i] = ciphertext[off+i] ^ keystream[i]
        feedback = ciphertext.slice(off,off+16)
        if (feedback.length < 16) {
            const padded = new Uint8Array(16)
            padded.set(feedback)
            feedback = padded
        }
    }
    return plain
}

export async function decodechunk(chunk,filemode,roundkeys) {
    const iv = new Uint8Array(16)
    if (filemode === 1) {
        return await inflatezlib(chunk)
    }
    if (filemode === 2) {
        const view = new DataView(chunk.buffer,chunk.byteOffset,chunk.byteLength)
        const decompressedsize = view.getUint32(4,true)
        const ciphertext = chunk.subarray(8)
        const plain = cfbdecrypt(ciphertext,roundkeys,iv)
        const out = await inflatezlib(plain)
        if (out.length !== decompressedsize) throw new Error("decode: decompressed size mismatch")
        return out
    }
    if (filemode === 3) {
        return cfbdecrypt(chunk,roundkeys,iv)
    }
    throw new Error("decode: unknown filemode "+filemode)
}

export function hexkeytoroundkeys(hexkey) {
    const bytes = new Uint8Array(16)
    for (let i=0; i<16; i++) bytes[i] = parseInt(hexkey.substr(i*2,2),16)
    return expandkey(bytes)
}
