import {BlobsServer} from "@netlify/blobs/server";
import {getStore} from "@netlify/blobs";
import {randomUUID} from "node:crypto";

// Use the Netlify emulator for development. Data stays outside the published directory.
export async function localStore(directory) {
  const token = randomUUID();
  const server = new BlobsServer({directory, token, logger() {}});
  const {port} = await server.start();
  const store = getStore({name:"journals", siteID:"cubby", apiURL:"http://127.0.0.1:"+port,
    token, consistency:"strong"});
  return {store, stop:()=>server.stop()};
}
