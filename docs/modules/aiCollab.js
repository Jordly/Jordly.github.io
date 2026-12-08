// VERSION: 20261208 - 人机协同驾驶舱（点→线→面体系化骨架 · 第一步：展示+跳转+状态流转）
// 依据《人机协同一页纸方案》2026-12-08 版搭建
// 结构：面 = 协同总览（闭环飞轮 + 三层资产底座 + 健康度指标）
//       线 = 服务线/管理线/运营线三条常驻分区（四件套：线目标/场景卡/回流流/沉淀资产）
//       点 = 22 张标准场景卡（五要素：场景名/AI做什么/成果回流模块/频率/负责人）
// 原则：AI 在外执行、成果回流既有模块；本页不替代任何既有模块，既有模块零改动。

/* ═══ 人机协同 · 数据定义 ═══ */

var AIC_STORAGE_KEY = "chansee_ai_collab_cards";
var AIC_STATUS = ["待立项", "试用中", "已常态化", "已沉淀复用"];

// 三条线 + 22 张场景卡（框架结构性数据，非用户数据；负责人待第二步由用户填写）
var AIC_LINES = [
  { id:"svc", name:"服务线", color:"#0b9b96", goal:"让服务交付又快又稳",
    assets:"话术库 · 质检规则库 · 工单分类规则",
    scenes:[
      {id:1,  name:"智能排班与话务预测", do:"AI 预测话务量、自动生成排班建议", freq:"每周", back:"operation",  backName:"服务与进度追踪"},
      {id:2,  name:"坐席实时话术辅助",   do:"会话中 AI 推荐话术、纠偏口径",     freq:"实时", back:"knowledge",  backName:"核心知识能量池"},
      {id:3,  name:"质检自动化抽检",     do:"AI 全量质检会话，标记风险对话",   freq:"每日", back:"knowledge",  backName:"核心知识能量池"},
      {id:4,  name:"智能问答 / 新人随查", do:"新人随时问 AI，秒回业务问题",     freq:"实时", back:"knowledge",  backName:"核心知识能量池"},
      {id:5,  name:"工单智能分类路由",   do:"AI 自动分类、定责、路由工单",     freq:"实时", back:"operation",  backName:"服务与进度追踪"},
      {id:6,  name:"客户情绪与升级预警", do:"实时识别客户不满，提前介入止损",  freq:"实时", back:"risk",       backName:"项目风险预警池"}
    ]},
  { id:"mgr", name:"管理线", color:"#3b82f6", goal:"把管人管日常的重复劳动交给 AI",
    assets:"报表模板 · 带教课程包 · 预案模板",
    scenes:[
      {id:7,  name:"日报 / 周报 / 月报生成", do:"AI 汇总数据成稿",                 freq:"每日", back:"dashboard",   backName:"项目总览看板"},
      {id:8,  name:"会议纪要与待办跟踪",     do:"录音转纪要、自动提待办并催办",   freq:"按会", back:"issue",       backName:"问题与课题协作"},
      {id:9,  name:"绩效解读与一人一策",     do:"AI 解读绩效差距、生成辅导建议",  freq:"每月", back:"performance", backName:"客服绩效看板"},
      {id:10, name:"新人带教与培训考核",     do:"AI 出题、陪练、带教进度跟踪",     freq:"持续", back:"roster",      backName:"人才盘点花名册"},
      {id:11, name:"员工情绪与流失预警",     do:"从沟通/数据捕捉状态信号，提前关怀", freq:"每周", back:"roster",      backName:"人才盘点花名册"},
      {id:12, name:"招聘面试辅助",           do:"JD 撰写、面试题生成、评估摘要",   freq:"按需", back:"roster",      backName:"人才盘点花名册"},
      {id:13, name:"大促预案起草与演练",     do:"AI 按历史数据起草预案、模拟问答", freq:"按季", back:"eventPlan",   backName:"特殊活动预案管理"},
      {id:14, name:"目标拆解与进度提醒",     do:"AI 把大目标拆到人/到周并跟踪",    freq:"每周", back:"target",      backName:"目标与权责管理"}
    ]},
  { id:"ops", name:"运营线", color:"#8b5cf6", goal:"把经验变成可复用的资产",
    assets:"VOC 洞察库 · 风险案例库 · 提示词库",
    scenes:[
      {id:15, name:"VOC 客户之声分析",   do:"评价/投诉聚类成洞察",             freq:"每周", back:"satisfaction", backName:"项目运维调研"},
      {id:16, name:"知识资产自动沉淀",   do:"话术/SOP 自动归档、去重、过期提醒", freq:"持续", back:"knowledge",   backName:"核心知识能量池"},
      {id:17, name:"项目风险预测解读",   do:"AI 预判项目风险并给处置建议",     freq:"每周", back:"risk",        backName:"项目风险预警池"},
      {id:18, name:"成本异常分析",       do:"AI 定位成本波动根因",             freq:"每月", back:"cost",        backName:"成本与利润管理"},
      {id:19, name:"项目难度评估辅助",   do:"AI 依据档案生成评估初稿",         freq:"按需", back:"assessment",  backName:"项目难度评估"},
      {id:20, name:"跨项目经验萃取",     do:"AI 提炼可复制打法，跨项目推广",   freq:"每月", back:"knowledge",   backName:"核心知识能量池"},
      {id:21, name:"向上汇报材料生成",   do:"按老板视角自动生成汇报摘要",      freq:"每周", back:"dashboard",   backName:"项目总览看板"},
      {id:22, name:"AI 资产运维",        do:"提示词库、AI 工具账号、使用规范的维护", freq:"持续", back:"knowledge", backName:"核心知识能量池"}
    ]}
];

/* ═══ 人机协同 · 工具函数（aic 前缀，避免全局命名空间冲突） ═══ */

// 本地转义（不用全局 escHtml，规避同名函数覆盖问题）
function aicEsc(s){
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function aicLoadStatus(){
  try {
    var raw = localStorage.getItem(AIC_STORAGE_KEY);
    if (raw) return JSON.parse(raw) || {};
  } catch(e){}
  return {};
}

function aicSaveStatus(st){
  try {
    if (typeof safeSetItem === "function") safeSetItem(AIC_STORAGE_KEY, JSON.stringify(st));
    else localStorage.setItem(AIC_STORAGE_KEY, JSON.stringify(st));
  } catch(e){}
}

// 点击场景卡状态徽章：待立项 → 试用中 → 已常态化 → 已沉淀复用 → 待立项（循环）
function aicCycleStatus(sceneId, ev){
  if (ev && ev.stopPropagation) ev.stopPropagation();
  var st = aicLoadStatus();
  st[sceneId] = ((st[sceneId] || 0) + 1) % AIC_STATUS.length;
  aicSaveStatus(st);
  // 本页数据独立于主数据模型，直接清缓存后重渲染
  try { if (typeof _moduleCache !== "undefined" && _moduleCache) _moduleCache["aiCollab"] = null; } catch(e){}
  renderModule("aiCollab");
}

// 场景卡"成果回流"标签：直达目标模块（renderModule 自带权限拦截）
function aicGoModule(moduleKey){
  renderModule(moduleKey);
  try { if (typeof closeMobileSidebar === "function") closeMobileSidebar(); } catch(e){}
}

/* ═══ 人机协同 · 页面渲染 ═══ */

function renderAiCollab(){
  var st = aicLoadStatus();
  var total = 0, normalCount = 0, assetCount = 0;
  AIC_LINES.forEach(function(line){
    line.scenes.forEach(function(s){
      total++;
      var v = st[s.id] || 0;
      if (v >= 2) normalCount++;
      if (v >= 3) assetCount++;
    });
  });
  var rate = total ? Math.round((normalCount / total) * 100) : 0;

  var html = "";

  // 样式（幂等：仅首次插入）
  if (!document.getElementById("aic-style")) {
    html += '<style id="aic-style">' +
      '.aic-page{max-width:1200px;margin:0 auto;}' +
      '.aic-hero{background:linear-gradient(135deg,#0b9b96 0%,#3b82f6 55%,#8b5cf6 100%);border-radius:14px;padding:20px 24px;color:#fff;margin-bottom:16px;}' +
      '.aic-hero h2{font-size:19px;margin-bottom:4px;}' +
      '.aic-hero p{font-size:12.5px;opacity:.92;}' +
      '.aic-layer{display:inline-block;font-size:12px;font-weight:700;color:#fff;border-radius:8px;padding:2px 12px;margin-bottom:10px;}' +
      '.aic-lt-face{background:linear-gradient(135deg,#8b5cf6,#a78bfa);}' +
      '.aic-lt-line{background:linear-gradient(135deg,#3b82f6,#60a5fa);}' +
      '.aic-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:14px;}' +
      '.aic-stat{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px;}' +
      '.aic-stat b{font-size:24px;color:#1e293b;}' +
      '.aic-stat span{display:block;font-size:12px;color:#64748b;margin-top:2px;}' +
      '.aic-flywheel{display:flex;flex-wrap:wrap;align-items:center;gap:6px;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px;margin-bottom:12px;}' +
      '.aic-fw-step{border:1px solid #e2e8f0;border-radius:10px;padding:6px 12px;background:#fbfdfe;}' +
      '.aic-fw-step b{font-size:13px;display:block;}' +
      '.aic-fw-step small{display:block;font-size:11px;color:#64748b;}' +
      '.aic-fw-step.hl{border-color:#8b5cf6;background:rgba(139,92,246,.06);}' +
      '.aic-fw-step.hl b{color:#8b5cf6;}' +
      '.aic-fw-arrow{color:#8b5cf6;font-weight:700;font-size:15px;}' +
      '.aic-assets{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:16px;}' +
      '.aic-asset{background:#fff;border:1px solid #e2e8f0;border-left:3px solid #8b5cf6;border-radius:10px;padding:10px 14px;font-size:12.5px;}' +
      '.aic-asset b{display:block;font-size:13px;}' +
      '.aic-asset small{display:block;color:#64748b;margin-top:2px;font-size:11.5px;}' +
      '.aic-line{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:16px 18px;margin-bottom:14px;}' +
      '.aic-line-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:10px;border-left:4px solid;padding-left:12px;margin-bottom:4px;}' +
      '.aic-line-head h3{font-size:15.5px;}' +
      '.aic-line-goal{font-size:12.5px;color:#64748b;}' +
      '.aic-line-assets{font-size:11.5px;color:#64748b;margin:0 0 12px 16px;}' +
      '.aic-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px;}' +
      '.aic-card{border:1px solid #e2e8f0;border-radius:10px;padding:10px 12px;background:#fbfdfe;display:flex;flex-direction:column;gap:6px;}' +
      '.aic-card-top{display:flex;align-items:center;gap:8px;}' +
      '.aic-no{font-size:11px;font-weight:700;color:#64748b;background:#f1f5f9;border-radius:6px;padding:1px 6px;flex-shrink:0;}' +
      '.aic-name{font-size:13.5px;color:#1e293b;}' +
      '.aic-do{font-size:12px;color:#64748b;flex:1;}' +
      '.aic-card-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;}' +
      '.aic-back{font-size:11.5px;color:#0b9b96;background:rgba(11,155,150,.08);border-radius:6px;padding:2px 8px;text-decoration:none;cursor:pointer;}' +
      '.aic-back:hover{background:rgba(11,155,150,.16);}' +
      '.aic-owner{font-size:11px;color:#94a3b8;}' +
      '.aic-status{display:inline-block;font-size:11.5px;font-weight:600;border-radius:99px;padding:2px 10px;cursor:pointer;border:none;font-family:inherit;}' +
      '.aic-st0{background:#f1f5f9;color:#64748b;}' +
      '.aic-st1{background:rgba(59,130,246,.12);color:#3b82f6;}' +
      '.aic-st2{background:rgba(11,155,150,.12);color:#0b9b96;}' +
      '.aic-st3{background:rgba(139,92,246,.12);color:#8b5cf6;}' +
      '.aic-hint{font-size:12px;color:#64748b;background:#fbfdfe;border:1px dashed #e2e8f0;border-radius:10px;padding:8px 14px;margin-top:4px;}' +
      '.aic-hint b{color:#1e293b;}' +
      '@media (max-width:860px){.aic-stats,.aic-assets{grid-template-columns:1fr;}}' +
    '</style>';
  }

  // ── 顶部说明 ──
  html += '<div class="aic-page">' +
    '<div class="aic-hero">' +
      '<h2>🤖 人机协同驾驶舱</h2>' +
      '<p>点 → 线 → 面：AI 场景在系统外执行，成果回流既有模块落库；本舱负责派活、追踪、回收。既有模块零改动，这里是第 19 个一级入口。</p>' +
    '</div>';

  // ── 面 · 协同总览 ──
  html += '<div class="aic-layer aic-lt-face">面 · 协同总览</div>' +
    '<div class="aic-stats">' +
      '<div class="aic-stat"><b>' + rate + '%</b><span>场景点亮率（已常态化 + 已沉淀复用 ÷ 22）</span></div>' +
      '<div class="aic-stat"><b>' + normalCount + '</b><span>已常态化场景数</span></div>' +
      '<div class="aic-stat"><b>' + assetCount + '</b><span>已沉淀复用场景数（资产沉淀量）</span></div>' +
    '</div>' +
    '<div class="aic-flywheel">' +
      '<div class="aic-fw-step hl"><b>① 派活</b><small>在场景卡上选活交给 AI</small></div>' +
      '<span class="aic-fw-arrow">→</span>' +
      '<div class="aic-fw-step"><b>② AI 执行</b><small>系统外工具完成</small></div>' +
      '<span class="aic-fw-arrow">→</span>' +
      '<div class="aic-fw-step"><b>③ 成果回流</b><small>写入既有模块落库</small></div>' +
      '<span class="aic-fw-arrow">→</span>' +
      '<div class="aic-fw-step"><b>④ 资产沉淀</b><small>归入三层资产底座</small></div>' +
      '<span class="aic-fw-arrow">→</span>' +
      '<div class="aic-fw-step hl"><b>⑤ 反哺复用</b><small>资产让下一次更准更快</small></div>' +
      '<span class="aic-fw-arrow">↺</span>' +
    '</div>' +
    '<div class="aic-assets">' +
      '<div class="aic-asset"><b>📊 数据资产</b><small>看板数据、VOC 洞察、绩效档案 → 项目总览 / 运维调研 / 绩效看板</small></div>' +
      '<div class="aic-asset"><b>📚 知识资产</b><small>话术库、质检规则、风控案例 → 核心知识能量池</small></div>' +
      '<div class="aic-asset"><b>🧭 方法论资产</b><small>SOP、预案模板、带教课程、提示词库 → 承接规范 / 预案 / 知识池</small></div>' +
    '</div>';

  // ── 线 + 点 · 三条常驻分区 × 22 张场景卡 ──
  AIC_LINES.forEach(function(line){
    html += '<div class="aic-line">' +
      '<div class="aic-line-head" style="border-left-color:' + line.color + ';">' +
        '<h3 style="color:' + line.color + ';">' + aicEsc(line.name) + ' · ' + line.scenes.length + ' 点</h3>' +
        '<span class="aic-line-goal">线目标：' + aicEsc(line.goal) + '</span>' +
      '</div>' +
      '<div class="aic-line-assets">主要沉淀资产：' + aicEsc(line.assets) + '</div>' +
      '<div class="aic-cards">';
    line.scenes.forEach(function(s){
      var v = st[s.id] || 0;
      html += '<div class="aic-card">' +
        '<div class="aic-card-top"><span class="aic-no">' + (s.id < 10 ? "0" + s.id : s.id) + '</span><b class="aic-name">' + aicEsc(s.name) + '</b></div>' +
        '<div class="aic-do">' + aicEsc(s.do) + '</div>' +
        '<div class="aic-card-foot">' +
          '<a class="aic-back" href="javascript:void(0)" onclick="aicGoModule(\'' + s.back + '\')" title="成果回流模块，点击直达">→ ' + aicEsc(s.backName) + '</a>' +
          '<span class="aic-owner">频率 ' + aicEsc(s.freq) + ' · 负责人 待定</span>' +
        '</div>' +
        '<div><button type="button" class="aic-status aic-st' + v + '" onclick="aicCycleStatus(' + s.id + ', event)" title="点击切换状态：待立项 → 试用中 → 已常态化 → 已沉淀复用">' + AIC_STATUS[v] + '</button></div>' +
      '</div>';
    });
    html += '</div></div>';
  });

  // ── 操作提示 ──
  html += '<div class="aic-hint"><b>怎么用：</b>① 点击场景卡右下角状态徽章推进「待立项 → 试用中 → 已常态化 → 已沉淀复用」，总览三指标实时联动；② 点击卡片上的蓝色「→ 模块名」标签，直达成果回流模块；③ 负责人填写与 AI 工具接入为第二步内容，逐卡片点亮时再做。</div>';

  html += '</div>';
  return html;
}
