import { readFile } from "node:fs/promises"
import { parsetlv, tlvget, parsecompressedblob, readblobkey } from "../js/steam2/blob.js"
import { parsechecksumtable } from "../js/steam2/checksum.js"
import { parsemanifest } from "../js/steam2/manifest.js"
import { decodechunk } from "../js/steam2/decode.js"

const dir = "C:\\Users\\Admin\\Documents\\GitHub\\steam2\\.claude\\chuzzle"
const blobpath = `${dir}\\3311_0_4afbac3f_06d16eb36eecee241218b0ffb7bfdbc4a4435256867aa86c9f56c08bd42de1c7.blob`
const datpath = `${dir}\\3311_0_3cdaa610_2450d8bae7e84ed018c3194d58f9cbed1307e2318b242c0d05d7145b4f95c8e8.dat`

const blobbytes = new Uint8Array(await readFile(blobpath))
const tlv = parsetlv(blobbytes)

const csumbytes = tlvget(tlv,readblobkey(4))
const fileids = parsechecksumtable(csumbytes)
console.log("checksum table entries:",fileids.size)

const manifestcompressed = tlvget(tlv,readblobkey(3))
const innertlv = await parsecompressedblob(manifestcompressed)
const manifestbytes = tlvget(innertlv,readblobkey(0))
const manifest = parsemanifest(manifestbytes)
console.log("manifest appid/verid:",manifest.header.appid,manifest.header.verid)
console.log("manifest files:",manifest.files.length)

// find license.txt and fully decode+compare against the already extracted copy
const target = manifest.files.find(f => f.path.toLowerCase() === "license.txt")
console.log("target file:",target)
const info = fileids.get(target.fileid)
console.log("fileinfo:",info)

const datbuf = new Uint8Array(await readFile(datpath))
const raw = datbuf.subarray(info.offset,info.offset + info.blocks.reduce((a,b)=>a+b.compressedsize,0))

const parts = []
let cur = 0
for (const block of info.blocks) {
    if (block.compressedsize === 0) continue
    const chunk = raw.subarray(cur,cur+block.compressedsize)
    cur += block.compressedsize
    parts.push(await decodechunk(chunk,info.filemode,null))
}
const size = parts.reduce((a,p)=>a+p.length,0)
const out = new Uint8Array(size)
let off = 0
for (const p of parts) { out.set(p,off); off += p.length }

const decoded = Buffer.from(out).toString("latin1")
const reference = await readFile(`${dir}\\out_3311\\license.txt`,"latin1")

console.log("decoded length:",out.length,"reference length:",reference.length)
console.log("match:",decoded === reference)
