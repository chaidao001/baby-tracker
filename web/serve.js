import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {extname} from "node:path";
import {networkInterfaces} from "node:os";

import {journal,limit} from "./server/journal.js";
import {localStore} from "./server/local.js";

const port = Number(process.env.PORT || 4186);
const lan = process.argv.includes("--lan");
const types = {".js":"text/javascript", ".css":"text/css", ".html":"text/html",
 ".json":"application/json", ".webmanifest":"application/manifest+json", ".csv":"text/csv",
 ".woff2":"font/woff2", ".svg":"image/svg+xml", ".png":"image/png", ".txt":"text/plain"};
const root = new URL("./public/",import.meta.url);
const backend = lan ? null : await localStore(process.env.CUBBY_DATA || ".cubby-data");
const server = createServer(async (req,res)=>{
  try {
    if (req.url === "/api/journal" && backend) {
      const base = "http://127.0.0.1:" + port;
      if (req.method !== "POST") return res.writeHead(405).end();
      let size = 0;
      const parts = [];
      for await (const part of req) {
        size += part.length;
        if (size > limit) return res.writeHead(413).end();
        parts.push(part);
      }
      const request = new Request(base + req.url,{method:"POST", headers:req.headers, body:Buffer.concat(parts)});
      const response = await journal(request,backend.store);
      res.writeHead(response.status,Object.fromEntries(response.headers));
      res.end(await response.text());
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405).end(); return; }
    const path = new URL(req.url, "http://localhost").pathname;
    const file = path === "/" ? "index.html" : path.slice(1);
    if (!/^(?:assets\/)?[\w-]+\.[\w]+$/.test(file) || !types[extname(file)]) throw Error();
    const data = await readFile(new URL(file, root));
    res.writeHead(200, {"Content-Type":types[extname(file)],"Cache-Control":"no-cache","X-Content-Type-Options":"nosniff"});
    res.end(data);
  } catch { res.writeHead(404).end("Not found"); }
});
// The optional preview is bound only to a private network address.
const interfaces = Object.entries(networkInterfaces()).filter(([name]) => /^(en|eth|wlan|Wi-Fi)/.test(name));
const address = interfaces.flatMap(([,items]) => items).find(nic =>
  nic.family === "IPv4" && /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(nic.address));
if (lan && !address) throw Error("Connect to a private Wi-Fi network first.");
const host = lan ? address.address : "127.0.0.1";
server.listen(port,host,()=>console.log((lan ? "Wi-Fi preview" : "Cubby") + " • http://" + host + ":" + port + "/"));
