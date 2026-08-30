// remote reads against the steam2 archive. the origin has no cors headers
// (see readme), so `base` normally points at a small same purpose reverse
// proxy (worker/proxy.js) rather than https://de.steam2.download directly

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

export async function fetchrange(url,start,length) {
    const res = await fetch(url,{headers: {Range: `bytes=${start}-${start+length-1}`}})
    if (!res.ok && res.status !== 206) throw new Error(`range fetch failed: ${res.status} ${url}`)
    return new Uint8Array(await res.arrayBuffer())
}
