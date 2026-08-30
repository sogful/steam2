// orchestrates a single depot extraction, mirroring extract() in main.cpp:
// merge the checksum/fileid tables of every blob 0..version (later versions
// overwrite earlier ones - that's how steam2 deltas work), read the manifest
// out of the last blob, then decode individual files on demand from the
// matching dat file's byte ranges.

import { parsetlv, tlvget, parsecompressedblob, readblobkey } from "./blob.js"
import { parsechecksumtable } from "./checksum.js"
import { parsemanifest } from "./manifest.js"
import { decodechunk } from "./decode.js"
import { bloburl, daturl, fetchwhole, fetchrange } from "../fetcher.js"

async function decodefrombuffer(datbuf,fileinfo,roundkeys) {
    const parts = []
    let cur = fileinfo.offset
    for (const block of fileinfo.blocks) {
        if (block.compressedsize === 0) continue
        const chunk = datbuf.subarray(cur,cur+block.compressedsize)
        cur += block.compressedsize
        parts.push(await decodechunk(chunk,fileinfo.filemode,roundkeys))
    }
    const size = parts.reduce((a,p) => a+p.length,0)
    const out = new Uint8Array(size)
    let off = 0
    for (const p of parts) { out.set(p,off); off += p.length }
    return out
}

async function loadblobtlv(base,depot,file) {
    const bytes = await fetchwhole(bloburl(base,depot,file))
    return parsetlv(bytes)
}

// the file LIST (names, sizes, tree) lives entirely in the selected version's
// own blob manifest - so just fetch that one blob. this is what makes opening
// a depot cheap no matter how many versions it has; the per-version checksum
// chain (needed only to know where each file's bytes are) is deferred to
// loadfileids, pulled in lazily the first time you actually extract.
export async function loadmanifest(base,depot,chain) {
    const last = chain[chain.length-1]
    const tlv = await loadblobtlv(base,depot,last)
    const manifestcompressed = tlvget(tlv,readblobkey(3))
    if (!manifestcompressed) throw new Error(`blob v${last.version}: missing manifest`)
    const innertlv = await parsecompressedblob(manifestcompressed)
    const manifestbytes = tlvget(innertlv,readblobkey(0))
    return parsemanifest(manifestbytes)
}

async function maplimit(items,limit,fn) {
    const out = new Array(items.length)
    let i = 0
    async function worker() {
        while (i < items.length) {
            const idx = i++
            out[idx] = await fn(items[idx],idx)
        }
    }
    await Promise.all(Array.from({length: Math.min(limit,items.length)},worker))
    return out
}

// steam2 stores versions as deltas: a file unchanged since an old version
// still points at that old version's dat, so the complete fileid->location
// table for version V is the merge of every blob's checksum table from 0..V
// (later overrides earlier). fetched in parallel since the blobs are tiny.
export async function loadfileids(base,depot,chain,onprogress) {
    let done = 0
    const tlvs = await maplimit(chain,24,async (file) => {
        const tlv = await loadblobtlv(base,depot,file)
        onprogress?.(++done,chain.length)
        return {version: file.version,tlv}
    })
    tlvs.sort((a,b) => a.version-b.version)

    const fileids = new Map()
    for (const {version,tlv} of tlvs) {
        const csumbytes = tlvget(tlv,readblobkey(4))
        if (!csumbytes) throw new Error(`blob v${version}: missing checksum table`)
        const blockfileids = parsechecksumtable(csumbytes)
        for (const [fid,info] of blockfileids) fileids.set(fid,{...info,version})
    }
    return fileids
}

// datcache: url -> Promise<Uint8Array> whole-dat cache is wasteful for
// multi gb dats, so we only ever range-fetch the bytes a file actually needs
export async function extractfile(base,depot,chain,fileinfo,roundkeys) {
    const datfile = chain.find(f => f.version === fileinfo.version)
    if (!datfile) throw new Error(`no dat entry for version ${fileinfo.version}`)
    const url = daturl(base,depot,datfile)

    if ((fileinfo.filemode === 2 || fileinfo.filemode === 3) && !roundkeys) {
        throw new Error("this file is encrypted and no depot key is known for this depot")
    }

    const totalcompressed = fileinfo.blocks.reduce((a,b) => a+b.compressedsize,0)
    const raw = totalcompressed > 0 ? await fetchrange(url,fileinfo.offset,totalcompressed) : new Uint8Array(0)

    const parts = []
    let cur = 0
    for (const block of fileinfo.blocks) {
        if (block.compressedsize === 0) continue
        const chunk = raw.subarray(cur,cur+block.compressedsize)
        cur += block.compressedsize
        parts.push(await decodechunk(chunk,fileinfo.filemode,roundkeys))
    }

    const size = parts.reduce((a,p) => a+p.length,0)
    const out = new Uint8Array(size)
    let off = 0
    for (const p of parts) { out.set(p,off); off += p.length }
    return out
}

// extract every file in a manifest. rather than range-fetch per file (one
// request each), fetch each needed dat once (files can live in different
// version dats due to deltas) and decode all files out of memory. calls
// onfile(index,total,path,bytes) as each file is decoded.
export async function extractall(base,depot,chain,fileids,manifest,roundkeys,onfile,onstatus) {
    const files = manifest.files.filter(f => {
        const info = fileids.get(f.fileid)
        return info && info.blocks.length > 0
    })

    const neededversions = new Set()
    for (const f of files) neededversions.add(fileids.get(f.fileid).version)

    const dats = new Map()
    for (const v of neededversions) {
        const datfile = chain.find(c => c.version === v)
        onstatus?.(`downloading depot ${depot} data (v${v})`)
        dats.set(v,await fetchwhole(daturl(base,depot,datfile)))
    }

    let i = 0
    for (const f of files) {
        const info = fileids.get(f.fileid)
        if ((info.filemode === 2 || info.filemode === 3) && !roundkeys) { i++; continue }
        const bytes = await decodefrombuffer(dats.get(info.version),info,roundkeys)
        await onfile(++i,files.length,f.path,bytes)
    }
}
