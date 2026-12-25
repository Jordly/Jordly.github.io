// ===== CS CloudHub 云同步层（Cloudflare Pages Functions + D1 同源版 · 多键）=====
// 云端真源 + 本地缓存秒开；同源请求 /api/data，无跨域、前端无任何密钥。
// 自动探测 + 自动降级本地：云端不可用时系统照常使用，不弹错、不阻塞页面。
//
// 同步范围（第一批业务协作表，共 12 张）：详见 SYNC_KEYS。
// 每张表独立记录「本地数据对应的云端基线」与版本，只上传发生变化的表，不整包上传。

(function() {
  var OFFLINE_MODE = false;   // 初始先假设在线，真实状态由 probeCloud() 探测决定

  var API_BASE = '/api/data';
  var PROBE_KEY = 'chansee_projects';   // 用于探测云端可达性的键
  var PROBE_TIMEOUT = 3000;   // 探测超时（毫秒），超时即判定不可达
  var _cloudOnline = null;    // null=尚未探测 / true=云端可达 / false=云端不可达
  var _probeSeq = 0;          // 并发探测序号：仅最新一次探测写入全局状态，避免旧探测覆盖新结果
  var _cb_syncing = false;    // 防止加载数据时触发保存
  var _dirtyTimer = null;     // 防抖定时器
  var _dirtySet = {};         // 本次待保存（已发生真实编辑）的表

  // 第一批上云表：ls = localStorage 键名（同时是 D1 主键），name = 集合简称（日志用）
  var SYNC_KEYS = [
    { ls: 'chansee_projects',          name: 'projects' },
    { ls: 'chansee_assessments',       name: 'assessments' },
    { ls: 'chansee_goals',             name: 'goals' },
    { ls: 'chansee_group_load_ratio',  name: 'group_load_ratio' },
    { ls: 'chansee_handovers',         name: 'handovers' },
    { ls: 'chansee_issues',            name: 'issues' },
    { ls: 'chansee_knowledge',         name: 'knowledge' },
    { ls: 'chansee_operations',        name: 'operations' },
    { ls: 'chansee_risk_alerts',       name: 'risk_alerts' },
    { ls: 'chansee_satisfaction',      name: 'satisfaction' },
    { ls: 'chansee_staff_config',      name: 'staff_config' },
    { ls: 'chansee_workload_data',     name: 'workload_data' },
    { ls: 'chansee_users',             name: 'users' }
  ];
  var LS_TO_NAME = {}, NAME_TO_LS = {};
  (function() {
    for (var i = 0; i < SYNC_KEYS.length; i++) {
      LS_TO_NAME[SYNC_KEYS[i].ls] = SYNC_KEYS[i].name;
      NAME_TO_LS[SYNC_KEYS[i].name] = SYNC_KEYS[i].ls;
    }
  })();

  // 原始 setItem（必须在任何持久化调用前绑定）
  var _originalSetItem = localStorage.setItem.bind(localStorage);

  // ===== LZ-String 压缩工具（2026-12-25）=====
  // 用于压缩基线副本，消除 localStorage 双倍占用；库缺失/解压失败时自动退回明文，不影响功能
  function lzAvailable() {
    try { return !!(window.LZString && typeof LZString.compressToUTF16 === 'function'); } catch (e) { return false; }
  }
  function lzCompress(s) {
    try { return LZString.compressToUTF16(s); } catch (e) { return null; }
  }
  function lzDecompress(s) {
    try {
      var out = LZString.decompressFromUTF16(s);
      return typeof out === 'string' ? out : null;
    } catch (e) { return null; }
  }

  // ===== 每张表的云端基线（持久化）=====
  // 结构：{ "chansee_projects": { version: 12, json: "..." }, ... }
  // 含义：本地这份数据对应的云端起点，供服务端三路合并使用；绝不因后台读取而漂移。
  // 存储格式：z=压缩串（新版）或 json=明文（旧版，首次保存时惰性迁移为压缩格式）
  var BASE_STORE_KEY = 'chansee_sync_bases_v1';
  var OLD_BASE_KEY = 'chansee_pilot_upload_base';   // 单表试点时代的键，做一次性迁移

  function loadBases() {
    var out = {};
    try {
      var raw = localStorage.getItem(BASE_STORE_KEY);
      if (raw) {
        var p = JSON.parse(raw);
        if (p && typeof p === 'object' && !Array.isArray(p)) {
          for (var k in p) {
            var it = p[k];
            if (!it || typeof it !== 'object') continue;
            if (typeof it.z === 'string') {
              var dec = lzDecompress(it.z);
              if (dec !== null) out[k] = { version: it.version || 0, json: dec };
              // 解压失败：丢弃该基线，该表下次从云端重新对齐（安全降级）
            } else if (typeof it.json === 'string' || it.json === null) {
              out[k] = { version: it.version || 0, json: it.json };
            }
          }
        }
      }
    } catch (e) {}
    // 迁移单表试点的旧基线（仅 chansee_projects）
    try {
      if (!out.chansee_projects) {
        var old = JSON.parse(localStorage.getItem(OLD_BASE_KEY) || 'null');
        if (old && typeof old.version === 'number' && typeof old.json === 'string') {
          out.chansee_projects = { version: old.version, json: old.json };
        }
      }
    } catch (e) {}
    return out;
  }
  var _bases = loadBases();

  function persistBases() {
    try {
      var zip = lzAvailable();
      var out = {};
      for (var k in _bases) {
        var b = _bases[k];
        if (!b) continue;
        // 压缩存放基线 JSON（非字符串如 null 原样保留）；库缺失时整仓退回明文
        if (zip && typeof b.json === 'string') {
          var z = lzCompress(b.json);
          out[k] = (z !== null) ? { version: b.version || 0, z: z }
                                : { version: b.version || 0, json: b.json };
        } else {
          out[k] = { version: b.version || 0, json: (typeof b.json === 'string' ? b.json : null) };
        }
      }
      _originalSetItem.call(localStorage, BASE_STORE_KEY, JSON.stringify(out));
    } catch (e) {}
  }
  function setBase(ls, ver, json) {
    _bases[ls] = { version: ver || 0, json: (typeof json === 'string' ? json : null) };
    persistBases();
  }
  function hasBase(ls) { return Object.prototype.hasOwnProperty.call(_bases, ls); }

  // 本次会话内发生过真实编辑的键（此后本地与基线不同，不得被云端覆盖）
  var _pendingKeys = {};
  function isPending(ls) {
    if (_pendingKeys[ls]) return true;
    var b = _bases[ls];
    if (!b || b.json === null) return false;
    var cur = null;
    try { cur = localStorage.getItem(ls); } catch (e) {}
    if (cur === null || cur === '') return false;   // 本地已无此键（被清空）→ 以云端为准
    return cur !== b.json;
  }

  var statusEl = null;

  // ===== 工具函数 =====

  function log() {
    var args = Array.prototype.slice.call(arguments);
    args[0] = '[CloudBase] ' + args[0];
    if (typeof args[0] === 'string' &&
        (args[0].indexOf('失败') !== -1 || args[0].indexOf('错误') !== -1 || args[0].indexOf('未') !== -1)) {
      console.warn.apply(console, args);
    } else {
      console.log.apply(console, args);
    }
  }

  // 云端数据写入本地缓存后通知页面（initial=true 表示本次是页面首次从云端加载）
  function notifyCloudUpdated(keys, initial) {
    try {
      if (typeof window !== 'undefined' && window.dispatchEvent && typeof CustomEvent === 'function') {
        window.dispatchEvent(new CustomEvent('chanseen:cloud-updated', { detail: { keys: keys, initial: !!initial } }));
      }
    } catch (e) {}
  }

  // 用户已定「后台静默重试，不加任何可见反馈」，仅写日志
  function showStatus(text, type) {
    log(text + ' (' + type + ')');
  }

  function parseJsonArray(raw) {
    try {
      var v = JSON.parse(raw);
      return Array.isArray(v) ? v : [];
    } catch (e) { return []; }
  }

  // 沿用现有前端登录态令牌（只做存在与格式核对，不改登录逻辑与界面）
  function authHeaders() {
    var h = { 'Content-Type': 'application/json' };
    try {
      var raw = localStorage.getItem('chanseen_auth');
      if (typeof raw !== 'string' || raw.length < 8) return h;
      // HTTP 请求头只允许 ISO-8859-1 字符；登录态 JSON 含中文时直接塞进请求头会抛异常，
      // 导致所有 fetch 在发出前就失败。这里只提取纯 ASCII 令牌，必要时做 ASCII 安全编码。
      var token = '';
      try {
        var auth = JSON.parse(raw);
        if (auth && typeof auth.token === 'string') token = auth.token;
      } catch (e) {}
      if (!/^[\x20-\x7E]{8,}$/.test(token)) {
        try {
          token = 'cs_' + btoa(unescape(encodeURIComponent(raw))).slice(0, 64);
        } catch (e2) {
          token = raw.replace(/[^\x20-\x7E]/g, '');
        }
      }
      if (/^[\x20-\x7E]{8,}$/.test(token)) h['X-Chanseen-Auth'] = token;
    } catch (e) {}
    return h;
  }

  // ===== 云端可达性探测（决定走云同步还是本地模式） =====

  function probeCloud() {
    // 已探测过就直接用结果，避免重复请求
    if (_cloudOnline !== null) return Promise.resolve(_cloudOnline);
    if (!API_BASE) { _cloudOnline = false; return Promise.resolve(false); }
    var seq = ++_probeSeq;

    return new Promise(function(resolve) {
      var settled = false;
      function finish(ok) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (seq === _probeSeq) _cloudOnline = ok;
        resolve(ok);
      }

      // 超时保护：最多等 PROBE_TIMEOUT 毫秒，绝不卡住页面
      var timer = setTimeout(function() {
        log('云端探测超时（' + PROBE_TIMEOUT + 'ms），判定为不可达');
        finish(false);
      }, PROBE_TIMEOUT);

      try {
        fetch(API_BASE + '?key=' + encodeURIComponent(PROBE_KEY), {
          method: 'GET',
          headers: authHeaders(),
          keepalive: true
        }).then(function(res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.json();
        }).then(function(r) {
          var ok = !!(r && typeof r.version === 'number' && !r.error);
          log('云端探测' + (ok ? '成功，启用云同步' : '失败，转本地模式'));
          finish(ok);
        }).catch(function(e) {
          log('云端探测请求失败，转本地模式:', e && e.message);
          finish(false);
        });
      } catch (e) {
        log('云端探测异常，转本地模式:', e && e.message);
        finish(false);
      }
    });
  }

  // ===== 单表读取 / 写入 =====

  function fetchKey(ls, retryCount) {
    retryCount = retryCount || 0;
    return fetch(API_BASE + '?key=' + encodeURIComponent(ls), { method: 'GET', headers: authHeaders(), keepalive: true })
      .then(function(res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function(r) {
        if (r.error) throw new Error(r.error);
        return { version: r.version || 0, json: (typeof r.json === 'string' ? r.json : null) };
      })
      .catch(function(err) {
        if (retryCount < 2) {
          return new Promise(function(resolve) { setTimeout(resolve, 1200); })
            .then(function() { return fetchKey(ls, retryCount + 1); });
        }
        throw err;
      });
  }

  // 读取一张表；失败不抛出，返回 { error } 供上层决定
  function loadKeyFromCloud(ls) {
    var name = LS_TO_NAME[ls];
    return fetchKey(ls).then(function(r) {
      return { ls: ls, name: name, version: r.version, json: r.json, data: parseJsonArray(r.json) };
    }).catch(function(err) {
      log('加载 ' + name + ' 失败: ' + err.message);
      return { ls: ls, name: name, error: err.message };
    });
  }

  function saveKeyToCloud(ls, retryCount) {
    retryCount = retryCount || 0;
    var b = _bases[ls] || { version: 0, json: null };
    var cur = null;
    try { cur = localStorage.getItem(ls); } catch (e) {}
    if (cur === null || cur === '') {
      log('本地无 ' + ls + ' 数据，跳过上传');
      return Promise.resolve({ ok: true, skipped: true });
    }
    // 指纹比对：内容与上次成功同步的基线完全一致 → 无新内容，跳过网络请求
    // （覆盖场景：A改回A、页面初始化重写、纯刷新触发的保存）
    if (typeof b.json === 'string' && cur === b.json) {
      _pendingKeys[ls] = false;
      log('内容未变化，跳过上传 ' + LS_TO_NAME[ls]);
      return Promise.resolve({ ok: true, skipped: true });
    }
    var name = LS_TO_NAME[ls];
    return fetch(API_BASE, {
      method: 'POST',
      headers: authHeaders(),
      keepalive: true,
      body: JSON.stringify({
        key: ls,
        json: cur,
        baseVersion: b.version || 0,
        baseJson: b.json,
        clientId: 'cscloudhub-multi'
      })
    })
      .then(function(res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function(r) {
        if (r.error) throw new Error(r.error);
        var merged = (typeof r.json === 'string') ? r.json : cur;
        setBase(ls, r.version || 0, merged);
        _pendingKeys[ls] = false;
        log('保存 ' + name + ' 成功 (v' + (r.version || 0) + ')');
        // 服务端三路合并后的结果可能与本地不同：只要本地在这期间没再变化，就静默写回本地缓存
        if (merged !== cur) {
          var now = null;
          try { now = localStorage.getItem(ls); } catch (e) {}
          if (now === cur) {
            _cb_syncing = true;
            try { _originalSetItem.call(localStorage, ls, merged); } catch (e) {}
            _cb_syncing = false;
          } else {
            // 上传期间本地又被改了：保留本地，稍后重传
            _pendingKeys[ls] = true;
            scheduleDirty(ls);
          }
        }
        return { ok: true, version: r.version || 0 };
      })
      .catch(function(err) {
        log('保存 ' + name + ' 失败 (' + (retryCount + 1) + '/3): ' + err.message);
        if (retryCount < 2) {
          return new Promise(function(resolve) { setTimeout(resolve, 1500); })
            .then(function() { return saveKeyToCloud(ls, retryCount + 1); });
        }
        return { ok: false, error: err.message };
      });
  }

  // ===== 读取全部上云表 =====

  function loadAll() {
    return new Promise(function(resolve) {
      if (OFFLINE_MODE || !API_BASE) {
        log('本地模式，跳过云端加载');
        resolve('empty');
        return;
      }

      showStatus('正在连接云端...', 'loading');
      log('开始从云端加载所有数据...');
      _cb_syncing = true;   // 阻止 setItem 拦截器触发保存

      Promise.all(SYNC_KEYS.map(function(item) {
        return loadKeyFromCloud(item.ls);
      })).then(function(results) {
        var loaded = false;
        var failed = 0;
        var updatedKeys = [];
        results.forEach(function(r) {
          if (r.error) { failed++; return; }

          // 云端还没有这张表：记下空基线（版本 0），之后用户在该表上的真实编辑可首发上云
          if (r.json === null) {
            if (!hasBase(r.ls)) setBase(r.ls, 0, null);
            return;
          }

          // 本地有未上云的改动：绝不用后台加载的云端数据覆盖本地（留待上传合并）
          if (isPending(r.ls)) {
            log('本地有未同步改动，跳过云端 ' + r.name + ' 覆盖，保留本地改动');
            return;
          }

          // 注意：清空浏览器数据后系统会把默认演示数据写回本地，此时没有基线、也不会被标记为
          //「未上传改动」，于是云端数据会在这里正常覆盖回本地 —— 这就是「清空后自动恢复」的关键。
          var prevLocal = null;
          try { prevLocal = localStorage.getItem(r.ls); } catch (e) {}
          if (prevLocal !== r.json) updatedKeys.push(r.ls);
          try { _originalSetItem.call(localStorage, r.ls, r.json); } catch (e) {}
          setBase(r.ls, r.version, r.json);
          _pendingKeys[r.ls] = false;
          loaded = true;
          log('已写入 localStorage: ' + r.name + ' (' + r.data.length + ' 条)');
        });

        _cb_syncing = false;
        log('云端加载完成，loaded=' + loaded + '，失败=' + failed);
        if (loaded) {
          showStatus('云端数据已同步 ✅', 'success');
          if (updatedKeys.length > 0) notifyCloudUpdated(updatedKeys, true);
          resolve('loaded');
        } else if (failed === SYNC_KEYS.length) {
          showStatus('云端同步失败，数据仅保存在本地', 'error');
          resolve('failed');
        } else {
          showStatus('云端暂无数据', 'offline');
          resolve('empty');
        }
      }).catch(function(err) {
        _cb_syncing = false;
        log('云端加载异常: ' + err.message);
        showStatus('云端同步失败，数据仅保存在本地', 'error');
        resolve('failed');
      });
    });
  }

  // ===== 保存（只上传有改动的表，不整包上传） =====

  var _saveInFlight = false;  // 保存进行中标志：期间的新改动合并为一轮追加同步，不并发上传
  var _saveAgain = false;

  function saveAll(callback) {
    callback = callback || function() {};
    return new Promise(function(resolve) {
      var settled = false;
      function finish(ok) {
        if (settled) return;
        settled = true;
        try { callback(ok); } catch (e) {}
        resolve(ok);
      }

      // 上一轮还在传：本轮只登记脏表，上一轮结束后自动追加同步（避免并发写云端）
      if (_saveInFlight) { _saveAgain = true; finish(true); return; }
      if (!API_BASE) { finish(false); return; }
      if (OFFLINE_MODE) {
        // 自愈：离线状态下发生保存时，先重新探测一次（此时登录态/网络可能已恢复）
        // 成功则恢复云同步并继续本次保存；失败照旧静默降级本地，界面零变化
        log('离线状态下触发保存，尝试重新连接云端...');
        _cloudOnline = null;
        probeCloud().then(function(online) {
          if (online) {
            OFFLINE_MODE = false;
            log('云端重连成功，继续保存');
            saveAll(finish);
          } else {
            finish(false);
          }
        });
        return;
      }

      // 待保存 = 本次标记为脏的表 + 本地与基线不同的表；再过滤掉「内容与基线一致」的表（无新内容不上传）
      var targets = [];
      SYNC_KEYS.forEach(function(item) {
        if (!_dirtySet[item.ls] && !isPending(item.ls)) return;
        var b = _bases[item.ls];
        var cur = null;
        try { cur = localStorage.getItem(item.ls); } catch (e) {}
        if (cur && b && typeof b.json === 'string' && cur === b.json) {
          _pendingKeys[item.ls] = false;   // A改回A：内容已回到基线，清除残留的脏标记
          return;   // 内容未变
        }
        targets.push(item.ls);
      });
      if (targets.length === 0) { finish(true); return; }

      showStatus('正在同步到云端...', 'loading');
      _dirtySet = {};
      _saveInFlight = true;
      Promise.all(targets.map(function(ls) { return saveKeyToCloud(ls); })).then(function(results) {
        _saveInFlight = false;
        var failed = results.filter(function(r) { return !r.ok; }).length;
        if (failed === 0) {
          showStatus('云端同步成功 ✅', 'success');
          log('云端保存完成: ' + targets.join(','));
          finish(true);
        } else {
          log('云端保存部分失败: ' + failed + ' / ' + results.length);
          showStatus('同步失败: ' + failed + ' 个数据表未上传，数据已保存在本地', 'error');
          finish(false);
        }
        // 保存期间又有新改动：合并为追加一轮，不遗漏也不并发
        if (_saveAgain) {
          _saveAgain = false;
          log('保存期间检测到新改动，追加一轮同步');
          saveAll(function() {});
        }
      });
    });
  }

  // ===== 自动保存：拦截 localStorage.setItem() =====

  function scheduleDirty(ls) {
    if (!API_BASE || !LS_TO_NAME[ls]) return;
    _dirtySet[ls] = true;
    clearTimeout(_dirtyTimer);
    _dirtyTimer = setTimeout(function() {
      log('执行自动保存...');
      saveAll(function(ok) { log('自动保存完成: ' + (ok ? '成功' : '失败')); });
    }, 2000);
  }

  function markDirty(key) {
    if (!API_BASE) return;
    if (!LS_TO_NAME[key]) return;   // 不在第一批上云清单：保持本机，零请求
    if (!hasBase(key)) return;      // 还没拿到云端基线（如清空后的初始化写入）不自动上传，避免默认数据盖云端
    log('数据已变更: ' + key + '，准备同步到云端...');
    scheduleDirty(key);
  }

  // 拦截 localStorage.setItem()
  localStorage.setItem = function(key, value) {
    // 仅对上云表读取旧值做变化比对；其余键（登录态/界面偏好/日志等）跳过全量读取，降低保存开销
    var prev = null;
    var tracked = !!(LS_TO_NAME[key] && !_cb_syncing && hasBase(key));
    if (tracked) { try { prev = localStorage.getItem(key); } catch (e) {} }
    _originalSetItem.call(localStorage, key, value);

    // 只有「值真的变化」且「该键已有云端基线」才算用户编辑：
    //  - 避免页面初始化重写相同数据被误判为未上传改动
    //  - 避免清空浏览器后写回的默认演示数据被当成用户编辑，挡住云端恢复
    if (tracked && value !== prev) {
      _pendingKeys[key] = true;
      markDirty(key);
    }

    // 登录态写入时：若此前因未登录判定离线，重新探测并恢复云同步（不改登录逻辑、不加可见反馈）
    if (key === 'chanseen_auth' && _cloudOnline !== true) {
      log('检测到登录态写入，重新探测云端...');
      _cloudOnline = null;
      probeCloud().then(function(online) {
        if (online) {
          OFFLINE_MODE = false;
          log('登录态就绪，云同步已恢复');
          continueCloudSync();
        }
      });
    }
  };

  // ===== 公开 API =====

  window.CloudBaseSync = {
    init: function() { return probeCloud(); },
    loadAll: loadAll,
    saveAll: saveAll,
    markDirty: markDirty,
    // 云端是否可用（探测结果）。未探测时为 false，请先 init() 或等页面自动探测
    isReady: function() { return _cloudOnline === true; },
    isOffline: function() { return _cloudOnline === false; },
    // 手动重新探测（如环境刚续费，不想刷新页面时可用）
    reprobe: function() { _cloudOnline = null; return probeCloud(); },
    saveToCloud: function(name, data, cb) {
      log('saveToCloud() 已弃用，改用 saveAll()');
      return saveAll(cb);
    },
    loadFromCloud: function(callback) {
      loadAll().then(function(status) {
        if (callback) callback(status === 'loaded');
      });
    }
  };

  // ===== 页面加载时自动同步 =====

  function onPageLoad() {
    // 先探测云端可达性，再决定走云同步还是本地模式
    probeCloud().then(function(online) {
      if (!online) {
        OFFLINE_MODE = true;
        log('云端不可达，已自动降级为本地模式。环境恢复后刷新页面即自动重连');
        showStatus('云端暂不可用，数据保存在本机', 'offline');
        return;
      }
      OFFLINE_MODE = false;
      continueCloudSync();
    });
  }

  // 云端可达时的正常同步流程
  function continueCloudSync() {
    var hasAnyBase = false;
    for (var bi = 0; bi < SYNC_KEYS.length; bi++) {
      if (hasBase(SYNC_KEYS[bi].ls)) { hasAnyBase = true; break; }
    }

    // 防止无限刷新：用 sessionStorage
    // 但只有上次成功加载过才跳过，失败时必须重试；本地基线已被清空（如清了浏览器数据）时也必须重新加载
    if (sessionStorage.getItem('cb_loaded') === '1' && hasAnyBase) {
      log('本会话已成功加载过云端数据，跳过全量加载');
      // 检查 localStorage 中上云数据是否还在（用户可能清除了 Cookie / 浏览器数据）
      var missing = false;
      for (var i = 0; i < SYNC_KEYS.length; i++) {
        try {
          if (localStorage.getItem(SYNC_KEYS[i].ls) === null) { missing = true; break; }
        } catch (e) { missing = true; break; }
      }
      if (missing) {
        log('检测到本地云端数据丢失，从云端静默恢复...');
        loadAll().then(function() { log('数据恢复完成'); });
        return;
      }
      // 后台检查云端是否有更新（静默检查，不刷新页面、不弹提示）
      SYNC_KEYS.forEach(function(item) {
        loadKeyFromCloud(item.ls).then(function(r) {
          if (r.error || r.json === null) return;
          var local = null;
          try { local = localStorage.getItem(item.ls); } catch (e) {}
          if (r.json !== local) {
            if (isPending(r.ls)) {
              log('本地有未同步改动，跳过云端 ' + r.name + ' 覆盖，避免丢失未上传编辑');
            } else {
              log('检测到云端 ' + r.name + ' 有更新，静默更新本地缓存（不刷新页面）');
              _cb_syncing = true;
              try { _originalSetItem.call(localStorage, r.ls, r.json); } catch (e) {}
              _cb_syncing = false;
              setBase(r.ls, r.version, r.json);
              _pendingKeys[r.ls] = false;
              notifyCloudUpdated([r.ls], false);
            }
          } else if (!isPending(r.ls)) {
            // 内容一致：仅同步基线版本，保持与云端版本对齐（便于服务端判断能否直写）
            var b = _bases[r.ls];
            if (!b || b.version !== r.version || b.json !== r.json) setBase(r.ls, r.version, r.json);
          }
        }).catch(function() {});
      });
      return;
    }

    loadAll().then(function(status) {
      if (status === 'loaded') {
        sessionStorage.setItem('cb_loaded', '1');
        log('云端数据已静默同步，不刷新页面');
      } else if (status === 'empty') {
        log('云端暂无数据，保持本地缓存');
      } else {
        log('云端加载失败，下次访问将自动重试');
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onPageLoad);
  } else {
    onPageLoad();
  }

})();
