import {parsetlv, tlvget, parsecompressedblob, readblobkey} from "./blob.js"
import {parsechecksumtable} from "./checksum.js"
import {parsemanifest} from "./manifest.js"
import {decodechunk} from "./decode.js"
import {bloburl, daturl, fetchwhole, fetchrange, headsize} from "../fetcher.js"

/*//////////////////////////////////////////////////////////////////////*/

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

async function loadblobtlv(base,depot,file,signal) {
    const bytes = await fetchwhole(bloburl(base,depot,file),{signal})
    return parsetlv(bytes)
}

/*//////////////////////////////////////////////////////////////////////*/

function readu32(bytes) { return new DataView(bytes.buffer,bytes.byteOffset,4).getUint32(0,true) }
function readu64(bytes) { return Number(new DataView(bytes.buffer,bytes.byteOffset,8).getBigUint64(0,true)) }

async function matchdat(base,depot,version,cands,datsize) {
    if (cands.length === 1) return cands[0]
    for (const c of cands) {
        const sz = await headsize(daturl(base,depot,{version,dat: c}),null).catch(() => -1)
        if (sz === datsize) return c
    }
    throw new Error(`reset chain: no dat v${version} of size ${datsize}`)
}

// build the correct blob/dat chain for a depot that had a reset, by walking
// the parent-crc pointer each blob stores (key 12), matching each version's
// dat by the size the blob records (key 13). mirrors find_wanted_files_smart
// in the extractor. topcrc picks which lineage to follow at the newest version.
export async function resolvechainsmart(base,depot,entry,topversion,topcrc) {
    const chain = []
    let version = topversion, crc = topcrc
    while (true) {
        const blobcand = (entry.blobs[String(version)] || []).find(b => b[0] === crc)
        if (!blobcand) throw new Error(`reset chain: no blob v${version} crc ${crc}`)
        const tlv = await loadblobtlv(base,depot,{version,blob: blobcand})

        const fmt = readu32(tlvget(tlv,readblobkey(0)))
        const dsbytes = tlvget(tlv,readblobkey(13))
        const datsize = fmt === 4 ? readu64(dsbytes) : readu32(dsbytes)
        const dat = await matchdat(base,depot,version,entry.dats[String(version)] || [],datsize)
        chain.push({version,blob: blobcand,dat})

        if (version === 0) break
        crc = readu32(tlvget(tlv,readblobkey(12))).toString(16).padStart(8,"0")
        version -= 1
    }
    chain.reverse()
    return chain
}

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

/*//////////////////////////////////////////////////////////////////////*/

export async function loadfileids(base,depot,chain,onprogress,signal) {
    let done = 0
    const tlvs = await maplimit(chain,24,async (file) => {
        const tlv = await loadblobtlv(base,depot,file,signal)
        onprogress?.(++done,chain.length)
        return {version: file.version,tlv}
    })
    tlvs.sort((a,b) => a.version-b.version)

    const fileids = new Map()
    for (const {version,tlv} of tlvs) {
        const csumbytes = tlvget(tlv,readblobkey(4))
        if (!csumbytes) throw new Error(`Blob v${version}: missing checksum table`)
        const blockfileids = parsechecksumtable(csumbytes)
        for (const [fid,info] of blockfileids) fileids.set(fid,{...info,version})
    }
    return fileids
}

/*//////////////////////////////////////////////////////////////////////*/

export async function extractfile(base,depot,chain,fileinfo,roundkeys,opts = {}) {
    const datfile = chain.find(f => f.version === fileinfo.version)
    if (!datfile) throw new Error(`No dat entry for version ${fileinfo.version}`)
    const url = daturl(base,depot,datfile)

    if ((fileinfo.filemode === 2 || fileinfo.filemode === 3) && !roundkeys) {
        throw new Error("This file is encrypted and no depot key is known for this depot :(")
    }

    const totalcompressed = fileinfo.blocks.reduce((a,b) => a+b.compressedsize,0)
    const raw = totalcompressed > 0 ? await fetchrange(url,fileinfo.offset,totalcompressed,opts) : new Uint8Array(0)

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

/*//////////////////////////////////////////////////////////////////////*/

// extract a given set of manifest files (whole depot or one folder) - fetches
// each needed dat once and decodes from memory, reporting download bytes then
// per-file progress via onfile(index,total,path,bytes).
export async function extractfiles(base,depot,chain,fileids,wantfiles,roundkeys,onfile,opts = {}) {
    const {signal,ondownload} = opts
    const files = wantfiles.filter(f => {
        const info = fileids.get(f.fileid)
        return info && info.blocks.length > 0
    })

    const neededversions = [...new Set(files.map(f => fileids.get(f.fileid).version))]
    const needed = neededversions.map(v => ({version: v,url: daturl(base,depot,chain.find(c => c.version === v))}))

    const sizes = await Promise.all(needed.map(n => headsize(n.url,signal).catch(() => 0)))
    const totalbytes = sizes.reduce((a,b) => a+b,0)

    const dats = new Map()
    let base0 = 0
    for (const n of needed) {
        const start = base0
        const buf = await fetchwhole(n.url,{signal,onbytes: (rec) => ondownload?.(start+rec,totalbytes)})
        dats.set(n.version,buf)
        base0 = start + buf.length
    }

    let i = 0
    for (const f of files) {
        const info = fileids.get(f.fileid)
        if ((info.filemode === 2 || info.filemode === 3) && !roundkeys) { i++; continue }
        const bytes = await decodefrombuffer(dats.get(info.version),info,roundkeys)
        await onfile(++i,files.length,f.path,bytes)
    }
}
