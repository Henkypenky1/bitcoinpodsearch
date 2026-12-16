// Deploy cell for Bitcoin Pod Search Spaces (run in a TS cell after update.sh exits 10).
// One createDeployment call: unchanged production files by sha, new/changed files inline. Never retry while it waits on approval.
import { read, shell } from "bot/box";
import { createDeployment } from "connectors/user-vercel";
const D = "/workspace/bitcoinpodsearch-live/spaces/";
function sha1(bytes: Uint8Array): string {
  const ml = bytes.length * 8, p = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6); p.set(bytes); p[bytes.length] = 0x80;
  const dv = new DataView(p.buffer); dv.setUint32(p.length - 4, ml >>> 0); dv.setUint32(p.length - 8, Math.floor(ml / 2 ** 32));
  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0; const w = new Uint32Array(80);
  for (let i = 0; i < p.length; i += 64) {
    for (let t = 0; t < 16; t++) w[t] = dv.getUint32(i + t * 4);
    for (let t = 16; t < 80; t++) { const x = w[t-3] ^ w[t-8] ^ w[t-14] ^ w[t-16]; w[t] = (x << 1) | (x >>> 31); }
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let t = 0; t < 80; t++) {
      const f = t < 20 ? (b & c) | (~b & d) : t < 40 ? b ^ c ^ d : t < 60 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d;
      const k = t < 20 ? 0x5a827999 : t < 40 ? 0x6ed9eba1 : t < 60 ? 0x8f1bbcdc : 0xca62c1d6;
      const tmp = (((a << 5) | (a >>> 27)) + f + e + k + w[t]) >>> 0; e = d; d = c; c = (b << 30) | (b >>> 2); b = a; a = tmp;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
  }
  return [h0, h1, h2, h3, h4].map(x => x.toString(16).padStart(8, "0")).join("");
}
const m = JSON.parse((await read({ path: D + "deploy/manifest.json" })).content);
const files: any[] = m.refs.map((x: any) => ({ file: x.file, sha: x.sha, size: x.size }));
for (const x of m.inline) {
  const c = (await read({ path: x.src, limit: 10000000 })).content;
  let bytes: Uint8Array;
  if (x.encoding === "utf-8") bytes = new TextEncoder().encode(c);
  else { const s = atob(c.replace(/\s+/g, "")); bytes = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i); }
  if (sha1(bytes) !== x.sha) throw Error("content check failed for " + x.file);
  files.push({ file: x.file, data: c, encoding: x.encoding });
}
if (!files.some(f => f.file === "index.html") || files.some(f => f.file.startsWith("src/"))) throw Error("bad file list");
const dep: any = await createDeployment({ teamId: "team_mLJaO53Af0RpIu9f3eq8AiBd", requestBody: { name: "nimble-cypress-qy27ugo", project: "prj_IT8TmLJcobHITCCwz3YHC4nLoCsC", target: "production", files } as any });
const id = dep?.result?.deployment?.id; console.log("deployment", id);
// verify (plain HTTP, no Vercel calls); then record.py on success
const v = await shell({ command: "cd " + D + " && ./verify.sh" , block_until_ms: 400000 });
console.log(v.stdout.slice(-1500));
if (v.exitCode === 0) console.log((await shell({ command: "cd " + D + " && python3 record.py && echo " + id + " $(date) >> deploys.log" })).stdout);
else console.log("VERIFY FAILED: re-point production to the previous good deployment in deploys.log (requestPromote / assignAlias), do not record");
