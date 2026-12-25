/* ============================================================
 * CS CloudHub 云同步接口 · Cloudflare Pages Function（同源 /api/data）
 * ------------------------------------------------------------
 * 前端零可见变化；D1 通过 env.DB 绑定注入，无前端密钥、无环境级 API Key。
 * 白名单为第一批业务协作表（与 cloudbase-sync.js 的 SYNC_KEYS 保持一致）；
 * 三路合并按记录级，避免整包覆盖。
 * 门禁：沿用现有前端登录态令牌 chanseen_auth，
 *       只核对存在与格式（不改登录逻辑、不动权限判断）。
 * ============================================================ */

const SYNC_KEYS = new Set([
  'chansee_projects',
  'chansee_assessments',
  'chansee_goals',
  'chansee_group_load_ratio',
  'chansee_handovers',
  'chansee_issues',
  'chansee_knowledge',
  'chansee_operations',
  'chansee_risk_alerts',
  'chansee_satisfaction',
  'chansee_staff_config',
  'chansee_workload_data',
  'chansee_users'
]);
const ID_CANDIDATES = ['id', 'ID', 'Id', '_id', 'uuid', 'code', '编号', '工号', 'key'];

function json(res, status = 200) {
  return new Response(JSON.stringify(res), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}
function now() { return Date.now(); }

// 会话表自举：首次请求自动建表，无需手动操作云端控制台
let _tablesReady = null;
function ensureTables(env) {
  if (!_tablesReady) {
    _tablesReady = env.DB.prepare(
      'CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, username TEXT, created_at INTEGER, expires_at INTEGER)'
    ).run().catch(function (e) { _tablesReady = null; throw e; });
  }
  return _tablesReady;
}

// 方案 B（2026-12-25 加固）：会话令牌真校验——
// 令牌由 /api/auth 登录成功后签发（强随机 64 位 hex），存 D1 sessions 表；
// 此处核对令牌真实存在且未过期，过期即删。旧 demo_ 时间戳令牌一律拒绝。
async function authorize(request, env) {
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return false;
  const token = request.headers.get('X-Chanseen-Auth');
  if (typeof token !== 'string' || token.length < 32) return false;
  try {
    await ensureTables(env);
    const row = await env.DB.prepare('SELECT expires_at FROM sessions WHERE token = ?').bind(token).first();
    if (!row) return false;
    if (row.expires_at < now()) {
      await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run();
      return false;
    }
    return true;
  } catch (e) {
    return false;
  }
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
  const b = baseJson === null ? null : toMap(baseJson);
  const c = toMap(clientJson), s = toMap(serverJson);
  if (!c || !s || (baseJson !== null && !b)) return { ok: false, reason: '非数组或非法 JSON' };
  const out = new Map(s);
  for (const [id, row] of c) {
    if (!b) { if (!s.has(id)) out.set(id, row); }           // 无基线：只补客户端新增，绝不覆盖已有记录
    else if (!b.has(id) && !s.has(id)) out.set(id, row);    // 客户端新增
    else if (b.has(id) && s.has(id) && stable(b.get(id)) === stable(s.get(id)) && stable(c.get(id)) !== stable(b.get(id))) {
      out.set(id, row);                                     // 只有客户端改了
    }
  }
  for (const id of (b ? b.keys() : [])) {
    if (!c.has(id) && s.has(id) && stable(b.get(id)) === stable(s.get(id))) out.delete(id); // 只有客户端删了
  }
  return { ok: true, rows: Array.from(out.values()) };
}

export async function onRequestGet(context) {
  const { request, env } = context;
  if (!await authorize(request, env)) return json({ error: 'forbidden' }, 403);
  const key = new URL(request.url).searchParams.get('key');
  if (!SYNC_KEYS.has(key)) return json({ error: 'key not in sync whitelist' }, 400);
  try {
    if (!env.DB) return json({ error: 'D1 binding missing' }, 500);
    const row = await env.DB.prepare('SELECT json, version, updated_at FROM kv WHERE key = ?').bind(key).first();
    return json(row ? { key, json: row.json, version: row.version, updatedAt: row.updated_at }
                    : { key, json: null, version: 0, updatedAt: 0 });
  } catch (e) {
    return json({ error: 'db read failed' }, 500);
  }
}

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!await authorize(request, env)) return json({ error: 'forbidden' }, 403);
  let body;
  try { body = await request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
  const { key, json: clientJson, baseVersion, baseJson } = body;
  if (!SYNC_KEYS.has(key) || typeof clientJson !== 'string') return json({ error: 'invalid payload' }, 400);

  try {
    if (!env.DB) return json({ error: 'D1 binding missing' }, 500);
    const cur = await env.DB.prepare('SELECT json, version FROM kv WHERE key = ?').bind(key).first();
    const serverVersion = cur ? cur.version : 0;
    let finalJson = clientJson;

    if (cur && baseVersion !== serverVersion) {
      const m = merge3(typeof baseJson === 'string' ? baseJson : null, clientJson, cur.json);
      if (!m.ok) return json({ error: 'merge failed', reason: m.reason }, 409);
      finalJson = JSON.stringify(m.rows);
    }
    const nextVersion = serverVersion + 1;
    const ts = now();
    await env.DB.prepare(
      'INSERT INTO kv (key, json, version, updated_at, client_id) VALUES (?, ?, ?, ?, ?) ' +
      'ON CONFLICT(key) DO UPDATE SET json=excluded.json, version=excluded.version, updated_at=excluded.updated_at, client_id=excluded.client_id'
    ).bind(key, finalJson, nextVersion, ts, 'cscloudhub-multi').run();

    return json({ key, json: finalJson, version: nextVersion, updatedAt: ts, merged: !!cur && baseVersion !== serverVersion });
  } catch (e) {
    return json({ error: 'db write failed' }, 500);
  }
}
