// port of steam2ng.hpp manifest::from_memory

const headerfields = [
    "mstversion","appid","verid","numofnodes","numoffiles","compressionblksize",
    "binarysize","stringtablesize","hashbuckets","nummfpnodes","numuserconfignodes",
    "depotinfo","fingerprint","checksum"
]

export function parsemanifest(buf) {
    const view = new DataView(buf.buffer,buf.byteOffset,buf.byteLength)
    const header = {}
    headerfields.forEach((name,i) => header[name] = view.getUint32(i*4,true))

    if (header.mstversion !== 3 && header.mstversion !== 4) throw new Error("manifest: bad version")
    if (header.binarysize !== buf.length) throw new Error("manifest: size mismatch")

    const headersize = headerfields.length*4
    const nodesize = 7*4
    const nodes = []
    for (let i=0; i<header.numofnodes; i++) {
        const off = headersize + i*nodesize
        nodes.push({
            nameoffset: view.getUint32(off,true),
            countorsize: view.getUint32(off+4,true),
            fileid: view.getUint32(off+8,true),
            flags: view.getUint32(off+12,true),
            parent: view.getUint32(off+16,true),
            nextsibling: view.getUint32(off+20,true),
            firstchild: view.getUint32(off+24,true),
        })
    }

    const stringtableoff = headersize + nodesize*header.numofnodes
    const stringtable = buf.subarray(stringtableoff)
    const decoder = new TextDecoder("windows-1252")

    function cstr(offset) {
        let end = offset
        while (stringtable[end] !== 0) end++
        return decoder.decode(stringtable.subarray(offset,end))
    }

    const files = []
    for (let i=0; i<nodes.length; i++) {
        const node = nodes[i]
        if (node.flags === 0) continue
        const parts = []
        let cur = node
        while (cur.parent !== 0xffffffff) {
            parts.unshift(cstr(cur.nameoffset))
            cur = nodes[cur.parent]
        }
        files.push({fileid: node.fileid, path: parts.join("/"), size: node.countorsize})
    }

    return {header,nodes,files}
}
