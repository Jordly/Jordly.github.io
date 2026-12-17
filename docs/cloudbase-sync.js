// ===== 腾讯云开发 CloudBase 同步层（HTTP 云函数版）=====
// 通过云函数 HTTP 接口绕过安全域名限制
// 无需 CloudBase SDK，纯 fetch API 调用

(function() {
  // ============================================================
  // 云端同步：自动探测 + 自动降级（2026-11-25 改造）
  //
  // 不再写死"离线/在线"。每次打开系统先探测云端是否可达（最多等 3 秒）：
  //   · 可达   → 走云同步，数据自动上云
  //   · 不可达 → 自动降级为本地模式，系统照常使用，不重复请求、不报错
  //
  // 效果：云环境到期停用 → 自动转本地，不影响使用；
  //       续费或环境恢复后 → 刷新页面自动重连，无需修改代码、无需重新部署。
  // ============================================================
  var OFFLINE_MODE = false;   // 初始先假设在线，真实状态由 probeCloud() 探测决定

  // 云端环境地址（环境 ID: cscloudhub-d0g983jba5ad192ca）
  // 正确格式由 HTTP 访问服务路由决定：域名含 <环境ID>-<APPID>.ap-shanghai.app.tcloudbase.com，路径 /api 映射到云函数 csCloudHubAPI
  // ⚠️ 2026-11-25 实测：路由配置正常，但云函数（Type=HTTP / Nodejs16.13）在网关转发时报 FUNCTIONS_PARAM_INVALID，
  //    需将该函数重建为标准事件函数（建议 Nodejs18）后才可连通。地址保持不变，函数修好后此处无需再改。
  var API_BASE = 'https://cscloudhub-d0g983jba5ad192ca-1440977102.ap-shanghai.app.tcloudbase.com/api';

  var PROBE_TIMEOUT = 3000;   // 探测超时（毫秒），超时即判定不可达
  var _cloudOnline = null;    // null=尚未探测 / true=云端可达 / false=云端不可达

  var AUTH_TOKEN = 'cscloudhub-2026-secret-key';
  var statusEl = null;
  var _cb_syncing = false;  // 防止加载数据时触发保存
  var _dirtyTimer = null;   // 防抖定时器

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

  function showStatus(text, type) {
    if (!statusEl) {
      statusEl = document.createElement('div');
      statusEl.id = 'cloudbase-status';
      statusEl.style.cssText = 'position:fixed;top:50px;right:16px;z-index:9999;' +
        'padding:6px 14px;border-radius:20px;font-size:12px;font-weight:500;' +
        'display:flex;align-items:center;gap:6px;' +
        'box-shadow:0 2px 8px rgba(0,0,0,0.12);transition:all 0.3s;pointer-events:none;';
      document.body.appendChild(statusEl);
    }

    var icon = '☁️';
    var bg = '#f0fdf4';
    var color = '#16a34a';

    if (type === 'loading') { icon = '⏳'; bg = '#f0f9ff'; color = '#0369a1'; }
    else if (type === 'error') { icon = '⚠️'; bg = '#fef2f2'; color = '#dc2626'; }
    else if (type === 'offline') { icon = '🔴'; bg = '#fefce8'; color = '#d97706'; }

    statusEl.innerHTML = icon + ' <span>' + text + '</span>';
    statusEl.style.background = bg;
    statusEl.style.color = color;
    statusEl.style.display = 'flex';
    statusEl.style.opacity = '1';

    clearTimeout(statusEl._hideTimer);
    if (type !== 'loading') {
      statusEl._hideTimer = setTimeout(function() {
        statusEl.style.opacity = '0';
        setTimeout(function() {
          if (statusEl.style.opacity === '0') statusEl.style.display = 'none';
        }, 300);
      }, 4000);
    }
  }

  // ===== 云端可达性探测（决定走云同步还是本地模式） =====

  function probeCloud() {
    // 已探测过就直接用结果，避免重复请求
    if (_cloudOnline !== null) return Promise.resolve(_cloudOnline);
    if (!API_BASE) { _cloudOnline = false; return Promise.resolve(false); }

    return new Promise(function(resolve) {
      var settled = false;
      function finish(ok) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        _cloudOnline = ok;
        resolve(ok);
      }

      // 超时保护：最多等 PROBE_TIMEOUT 毫秒，绝不卡住页面
      var timer = setTimeout(function() {
        log('云端探测超时（' + PROBE_TIMEOUT + 'ms），判定为不可达');
        finish(false);
      }, PROBE_TIMEOUT);

      try {
        fetch(API_BASE, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'load', collection: 'goals', data: null, token: AUTH_TOKEN })
        }).then(function(res) {
          return res.json();
        }).then(function(r) {
          // 云函数正常响应形如 { code: 0, data: [...] }，code 是数字
          // 网关报错（如 INVALID_PATH / FUNCTIONS_PARAM_INVALID）时 code 是字符串，
          // 据此区分"函数真的活着"和"路由没配好"
          var ok = !!(r && typeof r.code === 'number');
          log('云端探测' + (ok ? '成功，启用云同步' : '失败（返回非云函数响应），转本地模式'));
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

  // ===== HTTP 请求 =====

  function cloudRequest(action, collection, data, retryCount) {
    retryCount = retryCount || 0;

    return new Promise(function(resolve, reject) {
      if (!API_BASE) {
        log('API_BASE 未配置，跳过 HTTP 请求');
        resolve({ code: -1, message: 'API_BASE 未配置' });
        return;
      }

      var body = JSON.stringify({
        action: action,
        collection: collection,
        data: data,
        token: AUTH_TOKEN
      });

      log('HTTP 请求: ' + action + ' ' + collection + ' (尝试 ' + (retryCount + 1) + '/3)');

      fetch(API_BASE, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body
      }).then(function(res) {
        return res.json();
      }).then(function(result) {
        log('HTTP 响应:', result);
        if (result.code === 0) {
          resolve(result);
        } else {
          // 业务错误，重试
          if (retryCount < 2) {
            setTimeout(function() {
              cloudRequest(action, collection, data, retryCount + 1).then(resolve).catch(reject);
            }, 1500);
          } else {
            resolve(result);  // 重试3次后返回错误
          }
        }
      }).catch(function(err) {
        log('HTTP 请求异常 (' + (retryCount + 1) + '/3): ' + err.message);
        if (retryCount < 2) {
          setTimeout(function() {
            cloudRequest(action, collection, data, retryCount + 1).then(resolve).catch(reject);
          }, 1500);
        } else {
          resolve({ code: -1, message: '请求失败: ' + err.message });
        }
      });
    });
  }

  // ===== 读取 =====

  function loadOne(name, isOptional) {
    return new Promise(function(resolve, reject) {
      if (!API_BASE) { resolve([]); return; }

      log('正在从云端加载 ' + name + '...');
      cloudRequest('load', name).then(function(res) {
        if (res.code === 0 && Array.isArray(res.data)) {
          log('加载 ' + name + ' 成功，共 ' + res.data.length + ' 条');
          resolve(res.data);
        } else if (res.code === 0) {
          resolve([]);
        } else {
          var errMsg = res.message || '未知错误';
          log('加载 ' + name + ' 失败: ' + errMsg);
          // 可选集合（assessments/knowledge/risk_alerts）加载失败不中断
          if (isOptional) {
            log('  ↳ 可选集合，跳过: ' + name);
            resolve([]);
          } else {
            reject(new Error(errMsg));
          }
        }
      }).catch(function(err) {
        if (isOptional) {
          log('加载 ' + name + ' 异常（可选集合，跳过）: ' + err.message);
          resolve([]);
        } else {
          reject(err);
        }
      });
    });
  }

  function loadAll() {
    return new Promise(function(resolve) {
      if (OFFLINE_MODE || !API_BASE) {
        log('本地模式，跳过云端加载');
        resolve('empty');
        return;
      }

      showStatus('正在连接云端...', 'loading');
      log('开始从云端加载所有数据...');
      _cb_syncing = true;  // 阻止 setItem 拦截器触发保存

      // assessments、knowledge、risk_alerts、login_logs、staff_config、workload_data、kpi_history、data_change_log、data_permissions、special_event_plans、ai_collab 为可选集合：
      // 如果云数据库里还没有这些集合，加载失败不阻止整体流程
      Promise.all([
        loadOne('projects', false),
        loadOne('users', false),
        loadOne('goals', false),
        loadOne('assessments', true),
        loadOne('knowledge', true),
        loadOne('risk_alerts', true),
        loadOne('login_logs', true),
        loadOne('staff_config', true),
        loadOne('workload_data', true),
        loadOne('kpi_history', true),
        loadOne('data_change_log', true),
        loadOne('data_permissions', true),
        loadOne('special_event_plans', true),
        loadOne('ai_collab', true)
      ]).then(function(results) {
        var projects = results[0];
        var users = results[1];
        var goals = results[2];
        var assess = results[3];
        var knowledge = results[4];
        var risks = results[5];
        var loginLogs = results[6];
        var staffConfig = results[7];
        var workloadData = results[8];
        var kpiHistory = results[9];
        var dataChangeLog = results[10];
        var dataPermissions = results[11];
        var specialEventPlans = results[12];
        var aiCollabPref = results[13];
        var loaded = false;

        if (projects && projects.length > 0) {
          localStorage.setItem('chansee_projects', JSON.stringify(projects));
          loaded = true;
          log('已写入 localStorage: projects (' + projects.length + ' 条)');
        }
        if (users && users.length > 0) {
          localStorage.setItem('chansee_users', JSON.stringify(users));
          loaded = true;
          log('已写入 localStorage: users (' + users.length + ' 条)');
        }
        if (goals && goals.length > 0) {
          localStorage.setItem('chansee_goals', JSON.stringify(goals));
          loaded = true;
          log('已写入 localStorage: goals (' + goals.length + ' 条)');
        }
        if (assess && assess.length > 0) {
          localStorage.setItem('chansee_assessments', JSON.stringify(assess));
          loaded = true;
          log('已写入 localStorage: assess (' + assess.length + ' 条)');
        }
        if (knowledge && knowledge.length > 0) {
          localStorage.setItem('chansee_knowledge', JSON.stringify(knowledge));
          loaded = true;
          log('已写入 localStorage: knowledge (' + knowledge.length + ' 条)');
        }
        if (risks && risks.length > 0) {
          localStorage.setItem('chansee_risk_alerts', JSON.stringify(risks));
          loaded = true;
          log('已写入 localStorage: risk_alerts (' + risks.length + ' 条)');
        }
        if (loginLogs && loginLogs.length > 0) {
          localStorage.setItem('chansee_login_logs', JSON.stringify(loginLogs));
          loaded = true;
          log('已写入 localStorage: login_logs (' + loginLogs.length + ' 条)');
        }
        if (specialEventPlans && specialEventPlans.length > 0) {
          localStorage.setItem('chansee_special_event_plans', JSON.stringify(specialEventPlans));
          loaded = true;
          log('已写入 localStorage: special_event_plans (' + specialEventPlans.length + ' 条)');
        }
        // 人机协同驾驶舱偏好数据（一个云端集合合并存 3 个本机键）
        if (aiCollabPref && aiCollabPref.length > 0 && aiCollabPref[0]) {
          var acp = aiCollabPref[0];
          if (acp.cards) { try { localStorage.setItem('chansee_ai_collab_cards', JSON.stringify(acp.cards)); } catch(e) {} }
          if (acp.usage) { try { localStorage.setItem('chansee_ai_collab_usage', JSON.stringify(acp.usage)); } catch(e) {} }
          if (acp.actions) { try { localStorage.setItem('chansee_ai_collab_actions', JSON.stringify(acp.actions)); } catch(e) {} }
          loaded = true;
          log('已写入 localStorage: ai_collab（人机协同驾驶舱偏好数据）');
        }

        _cb_syncing = false;  // 恢复拦截器
        log('云端加载完成，loaded=' + loaded);
        if (loaded) {
          showStatus('云端数据已同步 ✅', 'success');
          resolve('loaded');
        } else {
          showStatus('云端暂无数据', 'offline');
          resolve('empty');
        }
      }).catch(function(err) {
        _cb_syncing = false;  // 恢复拦截器
        log('云端加载异常: ' + err.message);
        showStatus('云端同步失败，数据仅保存在本地', 'error');
        resolve('failed');
      });
    });
  }

  // ===== 保存 =====

  function saveOne(name, data) {
    return new Promise(function(resolve) {
      if (!API_BASE) {
        log('API_BASE 未配置，跳过保存');
        resolve({ ok: false, error: 'API_BASE 未配置' });
        return;
      }

      log('正在保存 ' + name + ' (' + data.length + ' 条)...');

      // cloudRequest 内部已处理重试，这里不再重复重试
      cloudRequest('save', name, data).then(function(res) {
        if (res.code === 0) {
          log('保存 ' + name + ' 成功');
          resolve({ ok: true, error: null });
        } else {
          var errMsg = res.message || '未知错误';
          log('保存 ' + name + ' 失败: ' + errMsg);
          resolve({ ok: false, error: errMsg });
        }
      }).catch(function(err) {
        log('保存 ' + name + ' 请求异常: ' + err.message);
        resolve({ ok: false, error: err.message });
      });
    });
  }

  function saveAll(callback) {
    callback = callback || function() {};

    if (OFFLINE_MODE || !API_BASE) {
      // 本地模式：静默跳过，不弹提示、不发请求（数据已存本地，属正常状态）
      callback(false);
      return;
    }

    showStatus('正在同步到云端...', 'loading');

    var projects = [];
    var users = [];
    var goals = [];
    var assess = [];
    var knowledge = [];
    var risks = [];
    var loginLogs = [];
    var staffConfig = [];
    var workloadData = [];
    var kpiHistory = [];
    var dataChangeLog = [];
    var dataPermissions = [];
    var specialEventPlans = [];

    try { projects = JSON.parse(localStorage.getItem('chansee_projects') || '[]'); } catch(e) {}
    try { users = JSON.parse(localStorage.getItem('chansee_users') || '[]'); } catch(e) {}
    try { goals = JSON.parse(localStorage.getItem('chansee_goals') || '[]'); } catch(e) {}
    try { assess = JSON.parse(localStorage.getItem('chansee_assessments') || '[]'); } catch(e) {}
    try { knowledge = JSON.parse(localStorage.getItem('chansee_knowledge') || '[]'); } catch(e) {}
    try { risks = JSON.parse(localStorage.getItem('chansee_risk_alerts') || '[]'); } catch(e) {}
    try { loginLogs = JSON.parse(localStorage.getItem('chansee_login_logs') || '[]'); } catch(e) {}
    try { staffConfig = JSON.parse(localStorage.getItem('chansee_staff_config') || '[]'); } catch(e) {}
    try { workloadData = JSON.parse(localStorage.getItem('chansee_workload_data') || '[]'); } catch(e) {}
    try { kpiHistory = JSON.parse(localStorage.getItem('chansee_kpi_history') || '[]'); } catch(e) {}
    try { dataChangeLog = JSON.parse(localStorage.getItem('chansee_data_change_log') || '[]'); } catch(e) {}
    try { dataPermissions = JSON.parse(localStorage.getItem('chansee_data_permissions') || '[]'); } catch(e) {}
    try { specialEventPlans = JSON.parse(localStorage.getItem('chansee_special_event_plans') || '[]'); } catch(e) {}
    var aiCards = {}, aiUsage = {}, aiActions = {};
    try { aiCards = JSON.parse(localStorage.getItem('chansee_ai_collab_cards') || '{}') || {}; } catch(e) {}
    try { aiUsage = JSON.parse(localStorage.getItem('chansee_ai_collab_usage') || '{}') || {}; } catch(e) {}
    try { aiActions = JSON.parse(localStorage.getItem('chansee_ai_collab_actions') || '{}') || {}; } catch(e) {}
    var aiCollabPref = [{ cards: aiCards, usage: aiUsage, actions: aiActions }];

    // assessments、knowledge、risk_alerts、login_logs、staff_config、workload_data、kpi_history、data_change_log、data_permissions、special_event_plans、ai_collab 为可选集合：
    // 如果云数据库里还没有创建这些集合，保存失败也不影响整体结果
    Promise.all([
      saveOne('projects', projects),
      saveOne('users', users),
      saveOne('goals', goals),
      saveOne('assessments', assess),
      saveOne('knowledge', knowledge),
      saveOne('risk_alerts', risks),
      saveOne('login_logs', loginLogs),
      saveOne('staff_config', staffConfig, true),
      saveOne('workload_data', workloadData, true),
      saveOne('kpi_history', kpiHistory, true),
      saveOne('data_change_log', dataChangeLog, true),
      saveOne('data_permissions', dataPermissions, true),
      saveOne('special_event_plans', specialEventPlans, true),
      saveOne('ai_collab', aiCollabPref, true)
    ]).then(function(results) {
      var coreOk = results[0].ok && results[1].ok && results[2].ok;
      var optionalErrors = [];
      if (!results[3].ok) optionalErrors.push('assessments:' + results[3].error);
      if (!results[4].ok) optionalErrors.push('knowledge:' + results[4].error);
      if (!results[5].ok) optionalErrors.push('risk_alerts:' + results[5].error);
      if (!results[6].ok) optionalErrors.push('login_logs:' + results[6].error);
      if (!results[7].ok) optionalErrors.push('staff_config:' + results[7].error);
      if (!results[8].ok) optionalErrors.push('workload_data:' + results[8].error);
      if (!results[9].ok) optionalErrors.push('kpi_history:' + results[9].error);
      if (!results[10].ok) optionalErrors.push('data_change_log:' + results[10].error);
      if (!results[11].ok) optionalErrors.push('data_permissions:' + results[11].error);
      if (!results[12].ok) optionalErrors.push('special_event_plans:' + results[12].error);
      if (!results[13].ok) optionalErrors.push('ai_collab:' + results[13].error);

      if (coreOk) {
        if (optionalErrors.length > 0) {
          log('可选集合保存失败（已忽略）: ' + optionalErrors.join('; '));
        }
        // 预案数据有实际内容却没同步上去时，必须明确提示，不能让用户误以为已备份
        if (!results[12].ok && specialEventPlans.length > 0) {
          showStatus('⚠️ ' + specialEventPlans.length + ' 条预案未同步到云端，仅存本机（' + (results[12].error || '未知原因') + '）', 'error');
        } else {
          showStatus('云端同步成功 ✅', 'success');
        }
        log('云端保存完成');
        verifyCloudData(projects, users, goals);
        callback(true);
      } else {
        var errors = [];
        if (!results[0].ok) errors.push('projects:' + results[0].error);
        if (!results[1].ok) errors.push('users:' + results[1].error);
        if (!results[2].ok) errors.push('goals:' + results[2].error);
        showStatus('同步失败: ' + errors.join('; '), 'error');
        log('云端保存失败，errors=' + errors.join('; '));
        callback(false);
      }
    });
  }

  // 验证云端数据（后台静默验证，只记录日志）
  function verifyCloudData(localProjects, localUsers, localGoals) {
    log('正在后台验证云端数据...');
    Promise.all([
      loadOne('projects'),
      loadOne('users'),
      loadOne('goals')
    ]).then(function(results) {
      var cloudProjects = results[0] || [];
      var cloudUsers = results[1] || [];
      var cloudGoals = results[2] || [];

      log('=== 数据验证详情 ===');
      log('Projects: 本地=' + localProjects.length + ' 云端=' + cloudProjects.length);
      log('Users: 本地=' + localUsers.length + ' 云端=' + cloudUsers.length);
      log('Goals: 本地=' + localGoals.length + ' 云端=' + cloudGoals.length);

      if (localProjects.length !== cloudProjects.length ||
          localUsers.length !== cloudUsers.length ||
          localGoals.length !== cloudGoals.length) {
        log('警告：云端数据数量与本地不一致，但保存请求已返回成功');
      } else {
        log('验证通过：云端数据数量与本地一致');
      }
    }).catch(function(err) {
      log('验证请求失败: ' + err.message);
    });
  }

  // ===== 自动保存：拦截 localStorage.setItem() =====

  var _originalSetItem = localStorage.setItem.bind(localStorage);

  // 标记数据已变更（防抖，2秒后自动保存）
  function markDirty(key) {
    if (OFFLINE_MODE || !API_BASE) return;
    log('数据已变更: ' + key + '，准备同步到云端...');
    clearTimeout(_dirtyTimer);
    _dirtyTimer = setTimeout(function() {
      log('执行自动保存...');
      saveAll(function(ok) {
        log('自动保存完成: ' + (ok ? '成功' : '失败'));
      });
    }, 2000);
  }

  // 拦截 localStorage.setItem()
  localStorage.setItem = function(key, value) {
    _originalSetItem.call(localStorage, key, value);
    // 如果是关键数据且不是正在从云端加载，则触发自动保存
    if (!_cb_syncing && (
      key === 'chansee_projects' ||
      key === 'chansee_users' ||
      key === 'chansee_goals' ||
      key === 'chansee_assessments' ||
      key === 'chansee_knowledge' ||
      key === 'chansee_risk_alerts' ||
      key === 'chansee_login_logs' ||
      key === 'chansee_staff_config' ||
      key === 'chansee_workload_data' ||
      key === 'chansee_kpi_history' ||
      key === 'chansee_data_change_log' ||
      key === 'chansee_data_permissions' ||
      key === 'chansee_special_event_plans' ||
      key === 'chansee_ai_collab_cards' ||
      key === 'chansee_ai_collab_usage' ||
      key === 'chansee_ai_collab_actions'
    )) {
      markDirty(key);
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
    // 防止无限刷新：用 sessionStorage
    // 但只有上次成功加载过才跳过，失败时必须重试
    if (sessionStorage.getItem('cb_loaded') === '1') {
      log('本会话已成功加载过云端数据，跳过自动加载');
      // 检查 localStorage 中的关键数据是否还在
      // （用户可能按 Ctrl+Shift+Del 清除了 Cookie 和 localStorage）
      var hasUsers = false, hasProjects = false;
      try { hasUsers = !!(JSON.parse(localStorage.getItem('chansee_users') || '[]')).length; } catch(e) {}
      try { hasProjects = !!(JSON.parse(localStorage.getItem('chansee_projects') || '[]')).length; } catch(e) {}

      if (!hasUsers || !hasProjects) {
        log('检测到本地数据丢失（users:' + hasUsers + ', projects:' + hasProjects + '），从云端恢复...');
        loadAll().then(function() {
          log('数据恢复完成');
          showStatus('数据已从云端恢复 ✅', 'success');
        });
      } else {
        // 后台检查云端是否有更新（静默检查，不刷新页面）
        loadOne('projects').then(function(data) {
          if (data && data.length > 0) {
            var local = [];
            try { local = JSON.parse(localStorage.getItem('chansee_projects') || '[]'); } catch(e) {}
            if (JSON.stringify(data) !== JSON.stringify(local)) {
              log('检测到云端数据有更新，正在后台同步...');
              loadAll().then(function(ok) {
                if (ok) {
                  showStatus('云端数据已更新，正在刷新...', 'loading');
                  setTimeout(function() { location.reload(); }, 800);
                }
              });
            }
          }
        }).catch(function() {});
      }
      return;
    }

    showStatus('正在连接云端...', 'loading');

    loadAll().then(function(status) {
      if (status === 'loaded') {
        // ✅ 成功加载数据，设置标志并刷新
        sessionStorage.setItem('cb_loaded', '1');
        showStatus('数据已同步，正在刷新...', 'loading');
        setTimeout(function() {
          location.reload();
        }, 1200);
      } else if (status === 'empty') {
        // 云端暂无数据，这是正常的（如新环境或清理数据后），不显示错误
        log('云端暂无数据，跳过刷新');
      } else {
        // ❌ 真正的请求失败，不设置标志，下次刷新会重试
        log('云端加载失败，未设置 cb_loaded 标志，下次将重试');
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onPageLoad);
  } else {
    onPageLoad();
  }

})();
