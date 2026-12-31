import {getStore} from "@netlify/blobs";
import {journal} from "../../server/journal.js";

export default async request => {
  try {
    return await journal(request, getStore({name:"journals",consistency:"strong"}));
  } catch {
    return new Response(null,{status:503,headers:{"Cache-Control":"no-store"}});
  }
};

export const config = {path:"/api/journal",rateLimit:{windowLimit:60,windowSize:60,aggregateBy:["ip","domain"]}};
