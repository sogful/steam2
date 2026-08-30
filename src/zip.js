const crctable = (() => {
    const t = new Uint32Array(256)
    for (let n=0; n<256; n++) {
        let c = n
        for (let k=0; k<8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
        t[n] = c >>> 0
    }
    return t
})()

function crc32(bytes) {
    let c = 0xffffffff
    for (let i=0; i<bytes.length; i++) c = crctable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
}

async function deflateraw(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"))
    return new Uint8Array(await new Response(stream).arrayBuffer())
}

const encoder = new TextEncoder()
const precompressed = /\.(jpe?g|png|gif|webp|ogg|mp3|mp4|m4a|wm[av]|avi|mov|flv|mkv|flac|zip|gz|7z|rar|xz|bz2|jar|cab|bik|mo3|xm|it|s3m|woff2?|ttc|dds|ktx|crn|pk3|vpk|gcf|ncf)$/i

function dosdatetime(date) {
    const d = date || new Date()
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)
    const day = ((d.getFullYear()-1980) << 9) | ((d.getMonth()+1) << 5) | d.getDate()
    return {time,day}
}

export function createzip(writer) {
    const buffered = writer ? null : []
    const files = []
    let offset = 0

    async function push(bytes) {
        if (writer) await writer.write(bytes)
        else buffered.push(bytes)
        offset += bytes.length
    }

    return {
        async add(name,bytes,date) {
            if (offset > 0xfffffff0) throw new Error("Archive exceeds 4gb (zip64 not supported)")
            const nameBytes = encoder.encode(name)
            const crc = crc32(bytes)
            const {time,day} = dosdatetime(date)

            let method = 0, data = bytes
            if (bytes.length >= 64 && !precompressed.test(name)) {
                const deflated = await deflateraw(bytes)
                if (deflated.length < bytes.length) { method = 8; data = deflated }
            }

            const local = new DataView(new ArrayBuffer(30))
            local.setUint32(0,0x04034b50,true)
            local.setUint16(4,20,true)
            local.setUint16(6,0x0800,true)
            local.setUint16(8,method,true)
            local.setUint16(10,time,true)
            local.setUint16(12,day,true)
            local.setUint32(14,crc,true)
            local.setUint32(18,data.length,true)
            local.setUint32(22,bytes.length,true)
            local.setUint16(26,nameBytes.length,true)
            local.setUint16(28,0,true)

            const entryoffset = offset
            await push(new Uint8Array(local.buffer))
            await push(nameBytes)
            await push(data)
            files.push({nameBytes,crc,compsize: data.length,size: bytes.length,offset: entryoffset,method,time,day})
        },

        async finish() {
            const centralstart = offset
            for (const f of files) {
                const c = new DataView(new ArrayBuffer(46))
                c.setUint32(0,0x02014b50,true)
                c.setUint16(4,20,true)
                c.setUint16(6,20,true)
                c.setUint16(8,0x0800,true)
                c.setUint16(10,f.method,true)
                c.setUint16(12,f.time,true)
                c.setUint16(14,f.day,true)
                c.setUint32(16,f.crc,true)
                c.setUint32(20,f.compsize,true)
                c.setUint32(24,f.size,true)
                c.setUint16(28,f.nameBytes.length,true)
                c.setUint32(42,f.offset,true)
                await push(new Uint8Array(c.buffer))
                await push(f.nameBytes)
            }
            const centralsize = offset - centralstart

            const end = new DataView(new ArrayBuffer(22))
            end.setUint32(0,0x06054b50,true)
            end.setUint16(8,files.length,true)
            end.setUint16(10,files.length,true)
            end.setUint32(12,centralsize,true)
            end.setUint32(16,centralstart,true)
            await push(new Uint8Array(end.buffer))

            return writer ? null : new Blob(buffered,{type: "application/zip"})
        },
    }
}
