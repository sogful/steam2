// port of blobng.hpp - the valve "blob" tlv container format

export function readblobkey(n) {
    // rb32: raw little endian bytes of n used as a 4 byte tlv key
    return new Uint8Array([n & 0xff,(n>>8) & 0xff,(n>>16) & 0xff,(n>>24) & 0xff])
}

function bytesequal(a,b) {
    if (a.length !== b.length) return false
    for (let i=0; i<a.length; i++) if (a[i] !== b[i]) return false
    return true
}

export function parsetlv(buf) {
    // buf: uint8array of a single tlv blob (magic 0x5001 ... totalsize)
    const view = new DataView(buf.buffer,buf.byteOffset,buf.byteLength)
    const magic = view.getUint16(0,true)
    if (magic !== 0x5001) throw new Error("blob: bad magic")
    const totalsize = view.getUint32(2,true)
    const entries = []
    let pos = 10
    while (pos < totalsize) {
        const keysize = view.getUint16(pos,true)
        const valuesize = view.getUint32(pos+2,true)
        pos += 6
        const key = buf.subarray(pos,pos+keysize)
        const value = buf.subarray(pos+keysize,pos+keysize+valuesize)
        entries.push({key,value})
        pos += keysize + valuesize
    }
    return entries
}

export function tlvget(entries,keybytes) {
    for (const e of entries) if (bytesequal(e.key,keybytes)) return e.value
    return null
}

export async function inflatezlib(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"))
    const out = await new Response(stream).arrayBuffer()
    return new Uint8Array(out)
}

export async function parsecompressedblob(buf) {
    const view = new DataView(buf.buffer,buf.byteOffset,buf.byteLength)
    const magic = view.getUint16(0,true)
    if (magic !== 0x4301) throw new Error("blob: bad magic in compressed blob")
    const unpackedsize = Number(view.getBigUint64(10,true))
    const compressed = buf.subarray(20)
    const decompressed = await inflatezlib(compressed)
    if (decompressed.length !== unpackedsize) throw new Error("blob: compressed blob size mismatch")
    return parsetlv(decompressed)
}
