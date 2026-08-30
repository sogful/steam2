import {cacheget, cacheput} from "./cache.js"

export function bloburl(base,depot,file) {
    return `${base}/blobs/${depot}_${file.version}_${file.blob[0]}_${file.blob[1]}.blob`
}
export function daturl(base,depot,file) {
    return `${base}/dats/${depot}_${file.version}_${file.dat[0]}_${file.dat[1]}.dat`
}

export async function headsize(url,signal) {
    const res = await fetch(url,{method: "HEAD",signal})
    if (!res.ok) throw new Error(`HEAD failed: ${res.status}`)
    const len = res.headers.get("content-length")
    return len ? Number(len) : 0
}

export async function fetchwhole(url,opts = {}) {
    const {signal,onbytes} = opts

    const cached = await cacheget(url)
    if (cached) { onbytes?.(cached.length,cached.length); return cached }

    const res = await fetch(url,{signal})
    if (!res.ok) throw new Error(`fetch failed: ${res.status} ${url}`)
    if (!onbytes || !res.body) {
        const bytes = new Uint8Array(await res.arrayBuffer())
        cacheput(url,bytes)
        return bytes
    }

    const total = Number(res.headers.get("content-length")) || 0
    const reader = res.body.getReader()
    const chunks = []
    let received = 0
    while (true) {
        const {done,value} = await reader.read()
        if (done) break
        chunks.push(value)
        received += value.length
        onbytes(received,total)
    }
    const out = new Uint8Array(received)
    let off = 0
    for (const c of chunks) { out.set(c,off); off += c.length }
    cacheput(url,out)
    return out
}

/*//////////////////////////////////////////////////////////////////////*/

export async function fetchrange(url,start,length,opts = {}) {
    const {signal,onbytes} = opts
    const res = await fetch(url,{headers: {Range: `bytes=${start}-${start+length-1}`},signal})
    if (!res.ok && res.status !== 206) throw new Error(`range fetch failed: ${res.status} ${url}`)
    if (res.status === 206) {
        if (!onbytes || !res.body) return new Uint8Array(await res.arrayBuffer())
        const reader = res.body.getReader()
        const out = new Uint8Array(length)
        let received = 0
        while (true) {
            const {done,value} = await reader.read()
            if (done) break
            out.set(value.subarray(0,Math.min(value.length,length-received)),received)
            received += value.length
            onbytes(Math.min(received,length),length)
        }
        return out
    }

    const end = start + length
    const out = new Uint8Array(length)
    const reader = res.body.getReader()
    let pos = 0
    while (pos < end) {
        const {done,value} = await reader.read()
        if (done) break
        const chunkstart = pos
        const chunkend = pos + value.length
        pos = chunkend
        const copyfrom = Math.max(start,chunkstart)
        const copyto = Math.min(end,chunkend)
        if (copyto > copyfrom) out.set(value.subarray(copyfrom-chunkstart,copyto-chunkstart),copyfrom-start)
        onbytes?.(Math.min(pos-start,length),length)
        if (pos >= end) { reader.cancel().catch(() => {}); break }
    }
    return out
}
