import { readFile } from "node:fs/promises"
import { resolvablevisions, resolvechain } from "../js/catalog.js"
import { loaddepot, extractfile } from "../js/steam2/depot.js"

const base = "http://127.0.0.1:8791"
const depot = "3311"

const catalog = JSON.parse(await readFile("../data/depot-catalog.json"))
const entry = catalog[depot]
const versions = resolvablevisions(entry)
console.log("resolvable versions:",versions)

const chain = resolvechain(entry,versions[versions.length-1])
console.log("chain:",chain)

const {fileids,manifest} = await loaddepot(base,depot,chain,console.log)
console.log("appid/verid:",manifest.header.appid,manifest.header.verid,"files:",manifest.files.length)

const target = manifest.files.find(f => f.path.toLowerCase() === "license.txt")
const info = fileids.get(target.fileid)
const bytes = await extractfile(base,depot,chain,info,null)

const reference = await readFile("../.claude/chuzzle/out_3311/license.txt","latin1")
const decoded = Buffer.from(bytes).toString("latin1")
console.log("bytes:",bytes.length,"reference:",reference.length,"match:",decoded === reference)
