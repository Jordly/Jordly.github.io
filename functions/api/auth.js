/* ============================================================
 * CS CloudHub 登录会话端点 · Cloudflare Pages Function（同源 /api/auth）
 * ------------------------------------------------------------
 * 登录成功后，前端凭「用户名 + 本地已验证的密码哈希」来本端点换签
 * 强随机会话令牌（64 位 hex）。令牌存 D1 sessions 表（自动建表），
 * 数据接口 /api/data 按该表校验真伪与有效期。
 *
 * 密码比对：与 kv 表 chansee_users 中该用户的 password 字段精确比对
 * （即前端登录本地校验用的同一份 PBKDF2 哈希，全程无明文密码传输）。
 *
 * 防暴力：实例级失败计数（15 分钟窗口 10 次）——软限制，仅拦截批量
 * 扫描器；多实例部署时各实例独立计数，后续可升级为 D1 计数。
 * ============================================================ */

const FAIL_WINDOW = 15 * 60 * 1000;
const FAIL_MAX = 10;

function json(res, status = 200) {
  return new Response(JSON.stringify(res), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

// 会话表自举（与 data.js 保持同结构，文件自包含避免打包路径问题）
let _tablesReady = null;
function ensureTables(env) {
  if (!_tablesReady) {
    _tablesReady = env.DB.prepare(
      'CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, username TEXT, created_at INTEGER, expires_at INTEGER)'
    ).run().catch(function (e) { _tablesReady = null; throw e; });
  }
  return _tablesReady;
}

const _failMap = new Map(); // username -> [failTimestamps]
function tooManyFails(username) {
  const arr = _failMap.get(username) || [];
  const now = Date.now();
  return arr.filter(t => now - t < FAIL_WINDOW).length >= FAIL_MAX;
}
function recordFail(username) {
  const now = Date.now();
  const arr = (_failMap.get(username) || []).filter(t => now - t < FAIL_WINDOW);
  arr.push(now);
  _failMap.set(username, arr);
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return json({ error: 'forbidden' }, 403);
  let body;
  try { body = await request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }

  try { await ensureTables(env); } catch (e) { return json({ error: 'db unavailable' }, 500); }

  // 注销：删除会话记录
  if (body.action === 'logout') {
    const token = typeof body.token === 'string' ? body.token : '';
    if (token.length >= 32) {
      try { await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run(); } catch (e) {}
    }
    return json({ ok: true });
  }

  // 签发：凭用户名 + 本地已验证的密码哈希换强随机会话令牌
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const remember = !!body.remember;
  if (!username || password.length < 8) return json({ error: 'invalid payload' }, 400);
  if (tooManyFails(username)) return json({ error: 'too many attempts, retry later' }, 429);

  try {
    const row = await env.DB.prepare('SELECT json FROM kv WHERE key = ?').bind('chansee_users').first();
    let users = [];
    try { users = JSON.parse((row && row.json) || '[]'); } catch (e) {}
    const u = users.find(x => x && typeof x === 'object' && x.username === username && !x.disabled);
    if (!u || typeof u.password !== 'string' || u.password.length < 8 || u.password !== password) {
      recordFail(username);
      return json({ error: 'forbidden' }, 401);
    }
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const token = Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
    const ts = Date.now();
    const ttl = remember ? 7 * 24 * 3600 * 1000 : 3600 * 1000;
    await env.DB.prepare('INSERT INTO sessions (token, username, created_at, expires_at) VALUES (?, ?, ?, ?)')
      .bind(token, username, ts, ts + ttl).run();
    return json({ ok: true, token: token, expiresAt: ts + ttl });
  } catch (e) {
    return json({ error: 'auth failed' }, 500);
  }
}
