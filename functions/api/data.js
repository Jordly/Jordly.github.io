/* ============================================================
 * CS CloudHub 单表试点 · Cloudflare Pages Function（同源 /api/data）
 * ------------------------------------------------------------
 * 前端零可见变化；D1 通过 env.DB 绑定注入，无前端密钥、无环境级 API Key。
 * 白名单仅 chansee_projects；三路合并按记录级，避免整包覆盖。
 * 门禁：方案 A —— 沿用现有前端登录态令牌 chanseen_auth，
 *       只核对存在与格式（不改登录逻辑、不动权限判断）。
 * ============================================================ */

const PILOT_KEYS = new Set(['chansee_projects']);
const DIAG_KEY = '__diag'; // 临时诊断键（不在前端白名单，定位后移除）
const ID_CANDIDATES = ['id', 'ID', 'Id', '_id', 'uuid', 'code', '编号', '工号', 'key'];

function json(res, status = 200) {
  return new Response(JSON.stringify(res), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}
function now() { return Date.now(); }

// 方案 A：沿用现有前端登录态，做最轻核对；安全隔离层仍未升级（红线外）
async function authorize(request, env) {
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return false;
  const token = request.headers.get('X-Chanseen-Auth');
  return typeof token === 'string' && token.length >= 8;
}

// 临时诊断：只记请求元信息，不记令牌内容与业务数据
async function recordDiag(env, entry) {
  try {
    if (!env.DB) return;
    const cur = await env.DB.prepare('SELECT json, version FROM kv WHERE key = ?').bind(DIAG_KEY).first();
    let arr = [];
    try { arr = JSON.parse((cur && cur.json) || '[]'); } catch (e) {}
    if (!Array.isArray(arr)) arr = [];
    arr.push(entry);
    arr = arr.slice(-40);
    await env.DB.prepare(
      'INSERT INTO kv (key, json, version, updated_at, client_id) VALUES (?, ?, ?, ?, ?) ' +
      'ON CONFLICT(key) DO UPDATE SET json=excluded.json, version=excluded.version, updated_at=excluded.updated_at, client_id=excluded.client_id'
    ).bind(DIAG_KEY, JSON.stringify(arr), (cur ? cur.version : 0) + 1, now(), 'diag').run();
  } catch (e) {}
}
async function readDiag(env) {
  try {
    const cur = await env.DB.prepare('SELECT json FROM kv WHERE key = ?').bind(DIAG_KEY).first();
    const arr = JSON.parse((cur && cur.json) || '[]');
    return Array.isArray(arr) ? arr.slice(-25) : [];
  } catch (e) { return []; }
}

function idOf(row) {
  if (!row || typeof row !== 'object') return null;
  for (const k of ID_CANDIDATES) if (row[k] !== undefined && row[k] !== null && row[k] !== '') return String(row[k]);
  return null;
}
function toMap(raw) {
  const m = new Map();
  let arr;
  try { arr = JSON.parse(raw); } catch (e) { return null; }
  if (!Array.isArray(arr)) return null;
  arr.forEach((row, i) => m.set(idOf(row) || '__idx__' + i, row));
  return m;
}
function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return JSON.stringify(v);
}

/* 三路合并：base → client 与 base → server 各自算增删改，
   同一条被两边同时改时按「服务端优先」，客户端只保留服务端没有的改动。 */
function merge3(baseJson, clientJson, serverJson) {
  const b = toMap(baseJson), c = toMap(clientJson), s = toMap(serverJson);
  if (!b || !c || !s) return { ok: false, reason: '非数组或非法 JSON' };
  const out = new Map(s);
  for (const [id, row] of c) {
    if (!b.has(id) && !s.has(id)) out.set(id, row);          // 客户端新增
    else if (b.has(id) && s.has(id) && stable(b.get(id)) === stable(s.get(id)) && stable(c.get(id)) !== stable(b.get(id))) {
      out.set(id, row);                                     // 只有客户端改了
    }
  }
  for (const id of b.keys()) {
    if (!c.has(id) && s.has(id) && stable(b.get(id)) === stable(s.get(id))) out.delete(id); // 只有客户端删了
  }
  return { ok: true, rows: Array.from(out.values()) };
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const key = new URL(request.url).searchParams.get('key');
  const token = request.headers.get('X-Chanseen-Auth');
  const authorized = await authorize(request, env);
  const ev = new URL(request.url).searchParams.get('ev');
  await recordDiag(env, { t: now(), m: ev ? 'EV' : 'GET', ev: ev || undefined, key: key || '', auth: typeof token === 'string' ? token.length : 0, origin: (request.headers.get('Origin') || '').slice(0, 64), ua: (request.headers.get('User-Agent') || '').slice(0, 100), ok: authorized });
  if (ev) return json({ ok: true });
  if (!authorized) return json({ error: 'forbidden' }, 403);
  if (!PILOT_KEYS.has(key)) return json({ error: 'key not in pilot whitelist' }, 400);
  try {
    if (!env.DB) return json({ error: 'D1 binding missing' }, 500);
    const row = await env.DB.prepare('SELECT json, version, updated_at FROM kv WHERE key = ?').bind(key).first();
    const diag = await readDiag(env);
    return json(row ? { key, json: row.json, version: row.version, updatedAt: row.updated_at, diag }
                    : { key, json: null, version: 0, updatedAt: 0, diag });
  } catch (e) {
    return json({ error: 'db read failed' }, 500);
  }
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const token = request.headers.get('X-Chanseen-Auth');
  const authorized = await authorize(request, env);
  await recordDiag(env, { t: now(), m: 'POST', auth: typeof token === 'string' ? token.length : 0, origin: (request.headers.get('Origin') || '').slice(0, 64), ua: (request.headers.get('User-Agent') || '').slice(0, 100), ok: authorized });
  if (!authorized) return json({ error: 'forbidden' }, 403);
  let body;
  try { body = await request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
  const { key, json: clientJson, baseVersion, baseJson } = body;
  if (!PILOT_KEYS.has(key) || typeof clientJson !== 'string') return json({ error: 'invalid payload' }, 400);

  try {
    if (!env.DB) return json({ error: 'D1 binding missing' }, 500);
    const cur = await env.DB.prepare('SELECT json, version FROM kv WHERE key = ?').bind(key).first();
    const serverVersion = cur ? cur.version : 0;
    let finalJson = clientJson;

    if (cur && baseVersion !== serverVersion) {
      const m = merge3(typeof baseJson === 'string' ? baseJson : cur.json, clientJson, cur.json);
      if (!m.ok) return json({ error: 'merge failed', reason: m.reason }, 409);
      finalJson = JSON.stringify(m.rows);
    }
    const nextVersion = serverVersion + 1;
    const ts = now();
    await env.DB.prepare(
      'INSERT INTO kv (key, json, version, updated_at, client_id) VALUES (?, ?, ?, ?, ?) ' +
      'ON CONFLICT(key) DO UPDATE SET json=excluded.json, version=excluded.version, updated_at=excluded.updated_at, client_id=excluded.client_id'
    ).bind(key, finalJson, nextVersion, ts, 'cscloudhub-pilot').run();

    await recordDiag(env, { t: ts, m: 'POST_OK', ver: nextVersion, bv: baseVersion, merged: !!cur && baseVersion !== serverVersion, rows: (finalJson.match(/\{/g) || []).length });
    return json({ key, json: finalJson, version: nextVersion, updatedAt: ts, merged: !!cur && baseVersion !== serverVersion });
  } catch (e) {
    return json({ error: 'db write failed' }, 500);
  }
}
