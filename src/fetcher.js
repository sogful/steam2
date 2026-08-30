export function bloburl(base,depot,file) {
    return `${base}/blobs/${depot}_${file.version}_${file.blob[0]}_${file.blob[1]}.blob`
}
export function daturl(base,depot,file) {
    return `${base}/dats/${depot}_${file.version}_${file.dat[0]}_${file.dat[1]}.dat`
}
export async function fetchwhole(url) {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`fetch failed: ${res.status} ${url}`)
    return new Uint8Array(await res.arrayBuffer())
}

/*//////////////////////////////////////////////////////////////////////*/

export async function fetchrange(url,start,length) {
    const res = await fetch(url,{headers: {Range: `bytes=${start}-${start+length-1}`}})
    if (!res.ok && res.status !== 206) throw new Error(`range fetch failed: ${res.status} ${url}`)
    if (res.status === 206) return new Uint8Array(await res.arrayBuffer())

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
        if (pos >= end) { reader.cancel().catch(() => {}); break }
    }
    return out
}
