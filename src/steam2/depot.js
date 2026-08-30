import {parsetlv, tlvget, parsecompressedblob, readblobkey} from "./blob.js"
import {parsechecksumtable} from "./checksum.js"
import {parsemanifest} from "./manifest.js"
import {decodechunk} from "./decode.js"
import {bloburl, daturl, fetchwhole, fetchrange, headsize} from "../fetcher.js"

/*//////////////////////////////////////////////////////////////////////*/

async function decodeat(buf,bufstart,fileinfo,roundkeys) {
    const parts = []
    let cur = fileinfo.offset - bufstart
    for (const block of fileinfo.blocks) {
        if (block.compressedsize === 0) continue
        const chunk = buf.subarray(cur,cur+block.compressedsize)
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

const CHUNKCAP = 24 * 1024 * 1024

function assemble(chunks,from,to) {
    const out = new Uint8Array(to-from)
    for (const c of chunks) {
        const cend = c.start+c.bytes.length
        const s = Math.max(from,c.start), e = Math.min(to,cend)
        if (e > s) out.set(c.bytes.subarray(s-c.start,e-c.start),s-from)
    }
    return out
}
function trimchunks(chunks,keepfrom) {
    const out = []
    for (const c of chunks) {
        const cend = c.start+c.bytes.length
        if (cend <= keepfrom) continue
        out.push(c.start < keepfrom ? {start: keepfrom,bytes: c.bytes.subarray(keepfrom-c.start)} : c)
    }
    return out
}

async function streamdecode(url,files,roundkeys,onfile,total,done,bump,signal) {
    const res = await fetch(url,{signal})
    if (!res.ok) throw new Error(`fetch failed: ${res.status} ${url}`)
    const reader = res.body.getReader()
    let streampos = 0, idx = 0, keepfrom = files[0].offset, chunks = []
    while (idx < files.length) {
        const {done: d,value} = await reader.read()
        if (d) break
        const cstart = streampos
        streampos += value.length
        bump(value.length)
        if (streampos > keepfrom) {
            const from = Math.max(0,keepfrom-cstart)
            chunks.push({start: Math.max(cstart,keepfrom),bytes: value.subarray(from)})
        }
        while (idx < files.length && files[idx].end <= streampos) {
            const it = files[idx]
            const buf = assemble(chunks,it.offset,it.end)
            const bytes = await decodeat(buf,it.offset,it.info,roundkeys)
            await onfile(++done,total,it.f.path,bytes)
            idx++
            keepfrom = idx < files.length ? files[idx].offset : streampos
            chunks = trimchunks(chunks,keepfrom)
        }
    }
    reader.cancel().catch(() => {})
    return done
}

export async function extractfiles(base,depot,chain,fileids,wantfiles,roundkeys,onfile,opts = {}) {
    const {signal,ondownload} = opts

    const items = []
    for (const f of wantfiles) {
        const info = fileids.get(f.fileid)
        if (!info || info.blocks.length === 0) continue
        if ((info.filemode === 2 || info.filemode === 3) && !roundkeys) continue
        const compsize = info.blocks.reduce((a,b) => a+b.compressedsize,0)
        items.push({f,info,offset: info.offset,end: info.offset+compsize})
    }
    const total = items.length

    const byver = new Map()
    for (const it of items) { const v = it.info.version; if (!byver.has(v)) byver.set(v,[]); byver.get(v).push(it) }

    const plans = []
    let grandtotal = 0
    for (const [version,list] of byver) {
        list.sort((a,b) => a.offset-b.offset)
        const url = daturl(base,depot,chain.find(c => c.version === version))
        const probe = await fetch(url,{headers: {Range: "bytes=0-1"},signal})
        const ranged = probe.status === 206
        probe.body?.cancel?.()
        if (ranged) {
            const groups = []
            let cur = null
            for (const it of list) {
                if (cur && it.end-cur.start <= CHUNKCAP) { cur.items.push(it); cur.end = Math.max(cur.end,it.end) }
                else { if (cur) groups.push(cur); cur = {start: it.offset,end: it.end,items: [it]} }
            }
            if (cur) groups.push(cur)
            grandtotal += groups.reduce((a,g) => a+(g.end-g.start),0)
            plans.push({mode: "range",url,groups})
        } else {
            grandtotal += list.length ? list[list.length-1].end : 0
            plans.push({mode: "stream",url,list})
        }
    }

    let received = 0, done = 0
    const bump = add => { received += add; ondownload?.(received,grandtotal) }
    for (const plan of plans) {
        if (plan.mode === "range") {
            for (const g of plan.groups) {
                let last = 0
                const buf = await fetchrange(plan.url,g.start,g.end-g.start,{signal,onbytes: rec => { bump(rec-last); last = rec }})
                for (const it of g.items) {
                    const bytes = await decodeat(buf,g.start,it.info,roundkeys)
                    await onfile(++done,total,it.f.path,bytes)
                }
            }
        } else {
            done = await streamdecode(plan.url,plan.list,roundkeys,onfile,total,done,bump,signal)
        }
    }
}
