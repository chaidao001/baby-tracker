import {createHash, randomUUID} from "node:crypto";

const tokenOK = value => typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
const sealed = (value, max) => typeof value === "string" && value.length >= 40 &&
  value.length <= max && /^[A-Za-z0-9_-]+$/.test(value);
const digest = value => createHash("sha256").update(value).digest("base64url");
const validEnvelope = value => sealed(value,512) && value.length===512;
const validPublicKey = value => sealed(value,563) && value.length===563;
const reply = (status, value = {}) => Response.json(value, {status, headers:{"Cache-Control":"private, no-store"}});
const denied = () => reply(403);
export const limit = 4000000;

// A journal and its permissions live in one strongly consistent blob. Every
// mutation is conditional on the version read, including invitation redemption.
export async function journal(request, store, now = Date.now()) {
  if (request.method !== "POST" || request.headers.get("content-type")?.split(";")[0] !== "application/json") return reply(405);
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return denied();
  if (Number(request.headers.get("content-length")) > limit) return reply(413);
  let body;
  try {
    const text = await request.text();
    if (text.length > limit) return reply(413);
    body = JSON.parse(text);
  } catch { return reply(400); }
  const {room, token, op, box, revision, invitation, label, member} = body ?? {};
  if (!tokenOK(token) || !tokenOK(room) || typeof op !== "string") return reply(400);
  const secret = digest(token);
  if (op === "create") {
    if (!sealed(box,limit)) return reply(400);
    if (body.version!==2 || !validEnvelope(body.envelope)) return reply(400);
    const result = await store.setJSON(room, {owner:secret, revision:1, box, members:[],version:2,envelope:body.envelope}, {onlyIfNew:true});
    return result.modified ? reply(201,{revision:1,version:2}) : reply(409);
  }
  const saved = await store.getWithMetadata(room,{type:"json"});
  if (!saved?.data?.owner || !saved.etag) return denied();
  const data = saved.data;
  const owner = secret === data.owner;
  data.members = data.members.filter(m => !m.expires || m.expires > now);
  const editor = data.members.find(m => !m.expires && m.secret === secret);
  const canEdit = owner || !!editor;
  const pending = data.members.find(m=>m.expires && m.publicKey && m.secret===secret);
  const current = () => ({revision:data.revision, box:data.box,
    ...(data.version===2 ? {envelope:owner ? data.envelope : editor.envelope} : {})});
  let result = {};
  if (op === "join") {
    if (!tokenOK(invitation) || canEdit) return denied();
    const invite = data.members.find(m => m.expires && !m.publicKey && m.secret === digest(invitation));
    if (!invite) return denied();
    invite.secret = secret;
    if (data.version===2) {
      if (!validPublicKey(body.publicKey)) return reply(400);
      invite.publicKey=body.publicKey;
      result={expires:invite.expires};
    } else {
      invite.expires = null;
      result = current();
    }
  } else if (pending && op==="read") {
    return reply(200,{waiting:true});
  } else if (pending && op==="leave") {
    data.members=data.members.filter(m=>m!==pending);
  } else if (!canEdit) return denied();
  else if (op === "read") {
    return reply(200,revision === data.revision ? {revision} : current());
  } else if (op === "write") {
    if (data.revision !== revision) return reply(409);
    if (!sealed(box,limit)) return reply(400);
    data.box = box;
    result.revision = ++data.revision;
  } else if (op === "leave" && editor) {
    data.members = data.members.filter(m => m !== editor);
  } else if (!owner) return denied();
  else if (op === "list") {
    return reply(200,{members:data.members.map(({id,label,expires,publicKey})=>({id,label,expires,publicKey}))});
  } else if (op==="approve" && data.version===2) {
    if (revision!==data.revision) return reply(409);
    const candidate=data.members.find(m=>m.id===member && m.expires && m.publicKey);
    if (!candidate || candidate.publicKey!==body.publicKey) return denied();
    if (!validEnvelope(body.envelope)) return reply(400);
    candidate.envelope=body.envelope;
    candidate.expires=null;
  } else if (op==="rotate" && data.version===2) {
    if (revision!==data.revision || !data.members.some(m=>m.id===member && !m.expires)) return reply(409);
    if (!validEnvelope(body.envelope) || !sealed(box,limit) || !Array.isArray(body.remaining)) return reply(400);
    data.members=data.members.filter(m=>m.id!==member);
    if (body.remaining.length!==data.members.length) return reply(409);
    for (const m of data.members) {
      const next=body.remaining.find(x=>x?.id===m.id);
      if (!next || !sealed(next.label,512) || (!m.expires && !validEnvelope(next.envelope))) return reply(409);
      m.label=next.label;
      if (!m.expires) m.envelope=next.envelope;
    }
    data.box=box;
    data.envelope=body.envelope;
    result.revision=++data.revision;
  } else if (op === "invite") {
    if (data.version!==2) return reply(409);
    if (!tokenOK(invitation) || !sealed(label,512)) return reply(400);
    if (data.members.length >= 25) return reply(429);
    const expires = now + 86400000;
    data.members.push({id:randomUUID(),label,expires,secret:digest(invitation)});
    result.expires = expires;
  } else if (op === "remove") {
    if (data.version===2 && data.members.some(m=>m.id===member && !m.expires)) return reply(409);
    data.members = data.members.filter(m => m.id !== member);
  } else if (op !== "stop") return reply(400);

  // Replacing with a tombstone also prevents a late write from recreating a stopped journal.
  const write = await store.setJSON(room, op === "stop" ? {closed:true} : data, {onlyIfMatch:saved.etag});
  return write.modified ? reply(200,result) : reply(409);
}
