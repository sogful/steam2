// minimal cors reflecting reverse proxy for https://de.steam2.download
//
// the archive server sends no access-control-allow-origin header, so a
// browser cannot read the bytes of any fetch() to it from a page hosted on
// a different origin (that's the entire content of this file - everything
// else in the site is static and needs no backend at all). deploy this as
// a cloudflare worker and point the site's proxy field at its url.

const upstream = "https://de.steam2.download"

export default {
    async fetch(request) {
        const url = new URL(request.url)

        if (request.method === "OPTIONS") {
            return new Response(null,{headers: corsheaders(request)})
        }

        if (request.method !== "GET" && request.method !== "HEAD") {
            return new Response("method not allowed",{status: 405})
        }

        const target = upstream + url.pathname + url.search
        const upstreamrequest = new Request(target,{
            method: request.method,
            headers: passthroughheaders(request),
        })

        const upstreamresponse = await fetch(upstreamrequest)
        const response = new Response(upstreamresponse.body,upstreamresponse)
        for (const [key,value] of Object.entries(corsheaders(request))) response.headers.set(key,value)
        return response
    }
}

function passthroughheaders(request) {
    const headers = new Headers()
    const range = request.headers.get("Range")
    if (range) headers.set("Range",range)
    return headers
}

function corsheaders(request) {
    return {
        "Access-Control-Allow-Origin": request.headers.get("Origin") || "*",
        "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
        "Access-Control-Allow-Headers": "Range",
        "Access-Control-Expose-Headers": "Content-Range, Content-Length, Accept-Ranges",
    }
}
