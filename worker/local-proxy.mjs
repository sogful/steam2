// local stand-in for the cloudflare worker, used only for testing before deploy
import http from "node:http"

const upstream = "https://de.steam2.download"
const port = 8791

http.createServer(async (req,res) => {
    if (req.method === "OPTIONS") {
        res.writeHead(204,corsheaders())
        res.end()
        return
    }
    const headers = {}
    if (req.headers.range) headers.Range = req.headers.range
    const upstreamres = await fetch(upstream + req.url,{headers})
    const body = Buffer.from(await upstreamres.arrayBuffer())
    res.writeHead(upstreamres.status,{
        ...corsheaders(),
        "Content-Type": upstreamres.headers.get("Content-Type") || "application/octet-stream",
        "Content-Range": upstreamres.headers.get("Content-Range") || "",
        "Accept-Ranges": "bytes",
    })
    res.end(body)
}).listen(port,() => console.log(`local proxy on http://localhost:${port}`))

function corsheaders() {
    return {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
        "Access-Control-Allow-Headers": "Range",
    }
}
