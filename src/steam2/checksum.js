export function parsechecksumtable(buf) {
    const view = new DataView(buf.buffer,buf.byteOffset,buf.byteLength)
    const magic = view.getUint32(0,true)
    if (magic !== 0x34457234) throw new Error("Checksum table: bad magic")
    const version = view.getUint32(4,true)
    const numfileblocks = view.getUint32(8,true)
    const numitems = view.getUint32(12,true)
    const offset1 = view.getUint32(16,true)
    const offset2 = view.getUint32(20,true)
    const blocksize = view.getUint32(24,true)
    const largestnumblocks = view.getUint32(28,true)

    if (offset1 !== 0x20) throw new Error("Checksum table: bad fileidtable offset")
    if (offset2 !== 0x20 + 0x10*numfileblocks) throw new Error("Checksum table: bad mapping table offset")
    if (blocksize !== 0x8000) throw new Error("Checksum table: unexpected blocksize")
    if (version !== 0 && version !== 1) throw new Error("Checksum table: bad version")

    let pos = 0x20
    const tableentries = []
    for (let i=0; i<numfileblocks; i++) {
        tableentries.push({
            fileidstart: view.getUint32(pos,true),
            filecount: view.getUint32(pos+4,true),
            offset: view.getUint32(pos+8,true),
        })
        pos += 16
    }

    const fileids = new Map()
    let filecountactual = 0
    let maxblocksactual = 0

    for (const entry of tableentries) {
        if (pos !== entry.offset) throw new Error("Checksum table: reader position mismatch")
        filecountactual += entry.filecount
        for (let fileid = entry.fileidstart; fileid < entry.fileidstart+entry.filecount; fileid++) {
            let filesize, offset, numblocksraw
            if (version === 0) {
                filesize = view.getUint32(pos,true)
                offset = view.getUint32(pos+4,true)
                numblocksraw = view.getUint32(pos+8,true)
                pos += 12
            } else {
                filesize = Number(view.getBigUint64(pos,true))
                offset = Number(view.getBigUint64(pos+8,true))
                numblocksraw = view.getUint32(pos+16,true)
                pos += 20
            }
            const filemode = numblocksraw >>> 24
            const numblocks = numblocksraw & 0x00ffffff
            if (filemode !== 1 && filemode !== 2 && filemode !== 3) throw new Error("Checksum table: filemode out of range")
            maxblocksactual = Math.max(maxblocksactual,numblocks)

            const blocks = []
            for (let j=0; j<numblocks; j++) {
                const compressedsize = view.getUint32(pos,true)
                const checksum = view.getUint32(pos+4,true)
                blocks.push({compressedsize,checksum})
                pos += 8
            }
            fileids.set(fileid,{filesize,offset,filemode,blocks})
        }
    }

    const footermagic = view.getUint32(pos,true)
    pos += 4
    if (footermagic !== 0x34457234) throw new Error("Checksum table: bad footer magic")
    if (maxblocksactual !== largestnumblocks) throw new Error("Checksum table: block count mismatch")
    if (filecountactual !== numitems) throw new Error("Checksum table: file count mismatch")

    return fileids
}
