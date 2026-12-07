import {inspect} from './exr.mjs';
import http from 'node:http';
import { readFile, readdir, open, stat, statfs } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const configPath = path.resolve(process.argv[2] ?? path.join(here, 'config.example.json'));
const config = JSON.parse(await readFile(configPath, 'utf8'));
const relativeToConfig = (value) => path.resolve(path.dirname(configPath), value);
const output = relativeToConfig(config.outputDirectory);
const workspace = relativeToConfig(config.logDirectory);
const logPattern = new RegExp(config.logPattern, 'i');
const plan = config.shots.map(({ id, name, first, last }) => [id, name, first, last]);
if (!plan.length || new Set(plan.map(([id]) => id)).size !== plan.length || plan.some(
  ([id, name, first, last]) => !/^\d+(?:-\d+)*$/.test(id) || typeof name !== 'string' ||
    !Number.isInteger(first) || !Number.isInteger(last) || first < 0 || last < first || last > 9999
)) throw new Error('镜头编号须唯一，帧范围须为 0–9999 的有效整数。');
const page = await readFile(path.join(here, 'index.html'));

async function list(folder) {
  try { return await readdir(folder); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}

async function readTail(filename, size) {
  const buffer = Buffer.alloc(Math.min(size, 192 * 1024));
  const file = await open(filename);
  try {
    const { bytesRead } = await file.read(buffer, 0, buffer.length, size - buffer.length);
    return buffer.subarray(0, bytesRead).toString('utf8');
  } finally { await file.close(); }
}

async function readLog() {
  const files = (await list(workspace)).filter(name =>
    logPattern.test(name));
  const logs = await Promise.all(files.map(async name => {
    const filename = path.join(workspace, name);
    return { filename, ...(await stat(filename)) };
  }));
  const latest = logs.sort((a, b) => b.mtimeMs - a.mtimeMs)[0];
  if (!latest) return {};
  const tail = await readTail(latest.filename, latest.size);
  const events = [...tail.matchAll(/(?:^RENDER|^RESULT) ([\d-]+) (\d+)(?: (\d+))?/gm)];
  const frame = [...tail.matchAll(/Starting render frame:\s*(\d+)/g)].at(-1);
  const sample = [...tail.matchAll(/cspp\/maxspp:(\d+)\/(\d+)/g)].at(-1);
  const shotId = path.basename(latest.filename).match(/four_dec07_(\d+)_run/)[1].padStart(2,'0');
  const row=plan.find(([id])=>id===shotId);
  const event = events.at(-1) ?? (row && [null,row[0],row[2],row[3]]);
  return {
    updated: latest.mtimeMs, shot: event?.[3] ? event[1] : null,
    first: event?.[3] ? Number(event[2]) : null,
    last: event?.[3] ? Number(event[3]) : null,
    frame: frame ? Number(frame[1]) : null,
    sample: sample ? [Number(sample[1]), Number(sample[2])] : null,
    error: /Traceback \(most recent call last\)|AssertionError|application crashed/.test(tail),
  };
}

async function readShot([id, name, first, last]) {
  const folder = path.join(output, id+'_'+name);
  const [jpg, exr] = await Promise.all([list(path.join(folder, 'JPG')), list(path.join(folder, 'EXR'))]);
  const images = new Set(jpg);
  const passes = new Set(exr);
  const frames=[]; let count = 0;
  let latest = null;
  for (let frame = first; frame <= last; frame++) {
    const stem = 'S03_' + id + '_' + String(frame).padStart(4, '0');
    if (!images.has(stem + '.jpg') || !passes.has(stem + '.exr')) continue;
    const jpgPath = path.join(folder, 'JPG', stem + '.jpg');
    const exrPath = path.join(folder, 'EXR', stem + '.exr');
    // The JPG is only written after Octane finishes saving the EXR.
    const [image, pass] = await Promise.all([stat(jpgPath), stat(exrPath)]);
    if (!image.size || !pass.size) continue;
    count++; frames.push(frame);
    if (!latest || image.mtimeMs > latest.time) latest = { id, frame, time: image.mtimeMs };
  }
  return { id, name, first, last, count, frames, total: last-first+1, latest };
}

async function collect() {
  const [shots, log, disk] = await Promise.all([
    Promise.all(plan.map(readShot)), readLog(), statfs(output).catch(() => null),
  ]);
  const now = Date.now();
  const total = shots.reduce((sum, shot) => sum + shot.total, 0);
  const done = shots.reduce((sum, shot) => sum + shot.count, 0);
  const latest = shots.map(shot => shot.latest).filter(Boolean).sort((a,b) => b.time-a.time)[0] ?? null;
  const active = shots.find(shot => shot.id === log.shot)
    ?? shots.find(shot => shot.count > 0 && shot.count < shot.total)
    ?? shots.find(shot => shot.count < shot.total);
  const age = now - Math.max(log.updated ?? 0, latest?.time ?? 0);
  const state = done === total ? 'done' : log.error ? 'error' : !log.updated && !latest ? 'idle' : age > 300000 ? 'stale' : 'running';
  const {sample, frame, updated} = log;
  const validFrame = active?.id === log.shot && frame >= log.first && frame <= log.last ? frame : null;
  return { title: config.title, subtitle: config.subtitle, now, total, done, latest, active: active?.id, frame: validFrame,
    sample: validFrame !== null ? sample : null, updated, state, shots,
    free: disk ? disk.bavail * disk.bsize : null };
}

// Coalesce concurrent refreshes and let multiple tabs reuse a recent scan.
let cached;
let pending;
async function snapshot() {
  if (cached && Date.now() - cached.now < 4000) return cached;
  pending ??= collect().then(value => cached = value).finally(() => { pending = null; });
  return pending;
}

const host = '127.0.0.1';
const port = Number(process.env.OC_MONITOR_PORT ?? config.port ?? 18765);
http.createServer(async (request, response) => {
  const route = new URL(request.url, 'http://' + host).pathname;
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    if (request.method !== 'GET') { response.writeHead(405).end(); return; }
    if (route === '/') { response.writeHead(200, {'Content-Type':'text/html; charset=utf-8'}).end(page); return; }
    if (route === '/api/status') {
      const body = JSON.stringify(await snapshot());
      response.writeHead(200, {'Content-Type':'application/json; charset=utf-8'}).end(body);
      return;
    }
    const xr=/^\/exr\/([0-9-]+)\/(\d{4})$/.exec(route);
    if(xr){
      const shot=plan.find(([id,,a,b])=>id===xr[1]&&+xr[2]>=a&&+xr[2]<=b);
      if(!shot){response.writeHead(404).end();return}
      const layer=new URL(request.url,'http://localhost').searchParams.get('layer');
      const file=path.join(output,shot[0]+'_'+shot[1],'EXR','S03_'+shot[0]+'_'+xr[2]+'.exr');
      await stat(file);
      const body=await inspect(here,file,layer);
      response.writeHead(200,{'Content-Type':layer===null?'application/json':'image/png'}).end(body);return;
    }
    const match = /^\/frame\/([\d-]+)\/(\d{4})$/.exec(route);
    if (match && plan.some(([id,,a,b]) => id === match[1] && +match[2] >= a && +match[2] <= b)) {
      const image = await readFile(path.join(output, match[1]+'_'+plan.find(([id]) => id===match[1])[1], 'JPG', 'S03_'+match[1]+'_'+match[2]+'.jpg'));
      response.writeHead(200, {'Content-Type':'image/jpeg'}).end(image);
      return;
    }
    response.writeHead(404).end();
  } catch (error) {
    if (!response.headersSent) response.writeHead(error.code === 'ENOENT' ? 404 : 503, {'Content-Type':'text/plain; charset=utf-8'});
    response.end('渲染数据暂时无法读取');
    console.error(error.message);
  }
}).listen(port, host, () => console.log('OC monitor http://' + host + ':' + port));



