// VERSION: 20261217 - 人机协同驾驶舱升级：二级 Tab（总览/专家/技能/连接器）+ 三维度目录页
// 依据《人机协同一页纸方案》+ 2026-12-17 用户确认的 6 条优化意见搭建
// 结构：面 = 协同总览（闭环飞轮 + 三层资产底座 + 健康度指标，原样保留）
//       线 = 服务线/管理线/运营线三条常驻分区；点 = 22 张标准场景卡（新增资源挂载区）
//       二级 Tab：总览 / 专家(谁来干) / 技能(怎么干) / 连接器(用什么系统数据干)
// 原则：AI 在外执行、成果回流既有模块；本页不替代任何既有模块，既有模块零改动。
//       连接器为目录展示页（非真实 API 接入）；排序/使用量基于 localStorage 真实计数。

/* ═══ 人机协同 · 数据定义 ═══ */

var AIC_STORAGE_KEY = "chansee_ai_collab_cards";
var AIC_USAGE_KEY = "chansee_ai_collab_usage";
var AIC_ACTIONS_KEY = "chansee_ai_collab_actions";
var AIC_TAB_KEY = "chansee_ai_collab_tab";
var AIC_STATUS = ["待立项", "试用中", "已常态化", "已沉淀复用"];
var AIC_TABS = [
  { id:"face",   name:"总览",   icon:"🧭" },
  { id:"expert", name:"专家",   icon:"👤" },
  { id:"skill",  name:"技能",   icon:"⚡" },
  { id:"conn",   name:"连接器", icon:"🔗" }
];

// 三条线 + 22 张场景卡（框架结构性数据，非用户数据；负责人待第二步由用户填写）
// 资源挂载：ex=推荐专家 / sk=所需技能 / cn=所需连接器（点击跳对应维度，并累计真实调用计数）
var AIC_LINES = [
  { id:"svc", name:"服务线", color:"#0b9b96", goal:"让服务交付又快又稳",
    assets:"话术库 · 质检规则库 · 工单分类规则",
    scenes:[
      {id:1,  name:"智能排班与话务预测", do:"AI 预测话务量、自动生成排班建议", freq:"每周", back:"operation",  backName:"服务与进度追踪", ex:"排班优化专家", sk:["话务预测","排班生成"], cn:["乐卖通"]},
      {id:2,  name:"坐席实时话术辅助",   do:"会话中 AI 推荐话术、纠偏口径",     freq:"实时", back:"knowledge",  backName:"核心知识能量池", ex:"话术萃取专家", sk:["话术生成"], cn:["乐卖通"]},
      {id:3,  name:"质检自动化抽检",     do:"AI 全量质检会话，标记风险对话",   freq:"每日", back:"knowledge",  backName:"核心知识能量池", ex:"质检分析专家", sk:["质检规则生成"], cn:["乐卖通"]},
      {id:4,  name:"智能问答 / 新人随查", do:"新人随时问 AI，秒回业务问题",     freq:"实时", back:"knowledge",  backName:"核心知识能量池", ex:"SOP 文档专家", sk:["SOP 沉淀"], cn:[]},
      {id:5,  name:"工单智能分类路由",   do:"AI 自动分类、定责、路由工单",     freq:"实时", back:"operation",  backName:"服务与进度追踪", ex:"工单路由专家", sk:["工单分类路由"], cn:["淘宝/天猫","京东"]},
      {id:6,  name:"客户情绪与升级预警", do:"实时识别客户不满，提前介入止损",  freq:"实时", back:"risk",       backName:"项目风险预警池", ex:"VOC 分析专家", sk:["情绪识别"], cn:["乐卖通"]}
    ]},
  { id:"mgr", name:"管理线", color:"#3b82f6", goal:"把管人管日常的重复劳动交给 AI",
    assets:"报表模板 · 带教课程包 · 预案模板",
    scenes:[
      {id:7,  name:"日报 / 周报 / 月报生成", do:"AI 汇总数据成稿",                 freq:"每日", back:"dashboard",   backName:"项目总览看板", ex:"日报周报专家", sk:["日报生成"], cn:["腾讯文档"]},
      {id:8,  name:"会议纪要与待办跟踪",     do:"录音转纪要、自动提待办并催办",   freq:"按会", back:"issue",       backName:"问题与课题协作", ex:"日报周报专家", sk:["待办跟踪催办"], cn:["钉钉"]},
      {id:9,  name:"绩效解读与一人一策",     do:"AI 解读绩效差距、生成辅导建议",  freq:"每月", back:"performance", backName:"客服绩效看板", ex:"绩效解读专家", sk:["绩效归因"], cn:[]},
      {id:10, name:"新人带教与培训考核",     do:"AI 出题、陪练、带教进度跟踪",     freq:"持续", back:"roster",      backName:"人才盘点花名册", ex:"培训带教专家", sk:["SOP 沉淀"], cn:[]},
      {id:11, name:"员工情绪与流失预警",     do:"从沟通/数据捕捉状态信号，提前关怀", freq:"每周", back:"roster",      backName:"人才盘点花名册", ex:"绩效解读专家", sk:["绩效归因"], cn:[]},
      {id:12, name:"招聘面试辅助",           do:"JD 撰写、面试题生成、评估摘要",   freq:"按需", back:"roster",      backName:"人才盘点花名册", ex:"招聘面试专家", sk:[], cn:["钉钉"]},
      {id:13, name:"大促预案起草与演练",     do:"AI 按历史数据起草预案、模拟问答", freq:"按季", back:"eventPlan",   backName:"特殊活动预案管理", ex:"大促预案专家", sk:["预案起草"], cn:["淘宝/天猫"]},
      {id:14, name:"目标拆解与进度提醒",     do:"AI 把大目标拆到人/到周并跟踪",    freq:"每周", back:"target",      backName:"目标与权责管理", ex:"日报周报专家", sk:["待办跟踪催办"], cn:["钉钉"]}
    ]},
  { id:"ops", name:"运营线", color:"#8b5cf6", goal:"把经验变成可复用的资产",
    assets:"VOC 洞察库 · 风险案例库 · 提示词库",
    scenes:[
      {id:15, name:"VOC 客户之声分析",   do:"评价/投诉聚类成洞察",             freq:"每周", back:"satisfaction", backName:"项目运维调研", ex:"VOC 分析专家", sk:["VOC 聚类"], cn:["淘宝/天猫","抖音电商"]},
      {id:16, name:"知识资产自动沉淀",   do:"话术/SOP 自动归档、去重、过期提醒", freq:"持续", back:"knowledge",   backName:"核心知识能量池", ex:"SOP 文档专家", sk:["SOP 沉淀","知识去重"], cn:[]},
      {id:17, name:"项目风险预测解读",   do:"AI 预判项目风险并给处置建议",     freq:"每周", back:"risk",        backName:"项目风险预警池", ex:"", sk:["SOP 沉淀"], cn:[]},
      {id:18, name:"成本异常分析",       do:"AI 定位成本波动根因",             freq:"每月", back:"cost",        backName:"成本与利润管理", ex:"成本归因专家", sk:["成本归因"], cn:["淘宝/天猫"]},
      {id:19, name:"项目难度评估辅助",   do:"AI 依据档案生成评估初稿",         freq:"按需", back:"assessment",  backName:"项目难度评估", ex:"", sk:["经验萃取"], cn:[]},
      {id:20, name:"跨项目经验萃取",     do:"AI 提炼可复制打法，跨项目推广",   freq:"每月", back:"knowledge",   backName:"核心知识能量池", ex:"跨项目经验萃取专家", sk:["经验萃取"], cn:[]},
      {id:21, name:"向上汇报材料生成",   do:"按老板视角自动生成汇报摘要",      freq:"每周", back:"dashboard",   backName:"项目总览看板", ex:"日报周报专家", sk:["向上汇报撰写"], cn:["腾讯文档"]},
      {id:22, name:"AI 资产运维",        do:"提示词库、AI 工具账号、使用规范的维护", freq:"持续", back:"knowledge", backName:"核心知识能量池", ex:"提示词工程专家", sk:["知识去重"], cn:[]}
    ]}
];

/* ═══ 人机协同 · 专家维度（谁来干 · 按三线分类，2026-12-17 用户确认清单） ═══ */

var AIC_EXPERTS = [
  // 服务线
  {line:"svc", name:"排班优化专家",       desc:"按话务预测生成排班草案，平衡人效与服务时效",     tags:["话务预测","排班生成","人效平衡"],   scenes:[1]},
  {line:"svc", name:"质检分析专家",       desc:"全量会话质检与风险标记，输出违规根因分析",       tags:["质检规则","风险标记","根因分析"],   scenes:[3]},
  {line:"svc", name:"话术萃取专家",       desc:"从优秀会话中萃取高转化话术并沉淀入库",           tags:["话术萃取","知识沉淀","口径统一"],   scenes:[2,16]},
  {line:"svc", name:"工单路由专家",       desc:"工单自动分类定责与路由规则持续优化",             tags:["工单分类","自动路由","规则优化"],   scenes:[5]},
  // 管理线
  {line:"mgr", name:"日报周报专家",       desc:"汇总多模块数据生成日报/周报/月报成稿",           tags:["数据汇总","报表成稿","周期报告"],   scenes:[7,8,14,21]},
  {line:"mgr", name:"绩效解读专家",       desc:"解读绩效差距并生成一人一策辅导建议",             tags:["绩效归因","一人一策","辅导建议"],   scenes:[9,11]},
  {line:"mgr", name:"招聘面试专家",       desc:"JD 撰写、面试题生成与候选人评估摘要",            tags:["JD 撰写","面试题库","评估摘要"],    scenes:[12]},
  {line:"mgr", name:"培训带教专家",       desc:"新人带教课程生成、AI 陪练与考核出题",            tags:["课程生成","陪练考核","带教跟踪"],   scenes:[10]},
  {line:"mgr", name:"大促预案专家",       desc:"按历史大促数据起草预案并模拟演练问答",           tags:["预案起草","演练问答","资源测算"],   scenes:[13]},
  // 运营线
  {line:"ops", name:"VOC 分析专家",       desc:"评价与投诉聚类成洞察，定位改进优先级",           tags:["VOC 聚类","洞察提炼","优先级排序"], scenes:[6,15]},
  {line:"ops", name:"成本归因专家",       desc:"定位成本波动根因并给出优化建议",                 tags:["成本归因","波动定位","优化建议"],   scenes:[18]},
  {line:"ops", name:"SOP 文档专家",       desc:"流程文档自动生成、更新提醒与版本管理",           tags:["SOP 生成","文档更新","版本管理"],   scenes:[4,16]},
  {line:"ops", name:"提示词工程专家",     desc:"维护各场景提示词库，持续优化指令效果",           tags:["提示词库","指令优化","效果评测"],   scenes:[22]},
  {line:"ops", name:"跨项目经验萃取专家", desc:"提炼可复制打法，跨项目推广复用",                 tags:["经验萃取","打法复制","跨项目推广"], scenes:[20]}
];

/* ═══ 人机协同 · 技能维度（怎么干 · 按动作类型分类，2026-12-17 用户确认清单） ═══ */

var AIC_SKILL_CATS = [
  { id:"gen",  name:"文本生成" },
  { id:"ana",  name:"分析洞察" },
  { id:"knw",  name:"知识处理" },
  { id:"auto", name:"流程自动化" }
];

var AIC_SKILLS = [
  // 文本生成
  {cat:"gen",  name:"日报生成",     scene:"7 · 日报/周报/月报生成",  input:"当日运营数据",      output:"结构化日报初稿",   since:"2026-12"},
  {cat:"gen",  name:"话术生成",     scene:"2 · 坐席实时话术辅助",    input:"业务问题/场景",     output:"标准话术与口径",   since:"2026-12"},
  {cat:"gen",  name:"预案起草",     scene:"13 · 大促预案起草与演练", input:"历史大促数据",      output:"预案文档初稿",     since:"2026-12"},
  {cat:"gen",  name:"向上汇报撰写", scene:"21 · 向上汇报材料生成",   input:"周期经营数据",      output:"老板视角汇报摘要", since:"2026-12"},
  // 分析洞察
  {cat:"ana",  name:"话务预测",     scene:"1 · 智能排班与话务预测",  input:"历史话务量",        output:"话务预测与排班建议", since:"2026-12"},
  {cat:"ana",  name:"情绪识别",     scene:"6 · 客户情绪与升级预警",  input:"会话文本",          output:"情绪信号与升级预警", since:"2026-12"},
  {cat:"ana",  name:"VOC 聚类",     scene:"15 · VOC 客户之声分析",   input:"评价/投诉原文",     output:"问题聚类与洞察",   since:"2026-12"},
  {cat:"ana",  name:"成本归因",     scene:"18 · 成本异常分析",       input:"成本流水数据",      output:"波动根因与建议",   since:"2026-12"},
  {cat:"ana",  name:"绩效归因",     scene:"9 · 绩效解读与一人一策",  input:"绩效数据",          output:"差距归因与辅导策略", since:"2026-12"},
  // 知识处理
  {cat:"knw",  name:"质检规则生成", scene:"3 · 质检自动化抽检",      input:"违规案例",          output:"质检规则条目",     since:"2026-12"},
  {cat:"knw",  name:"SOP 沉淀",     scene:"16 · 知识资产自动沉淀",   input:"流程讨论/文档",     output:"结构化 SOP 文档",  since:"2026-12"},
  {cat:"knw",  name:"知识去重",     scene:"22 · AI 资产运维",        input:"知识库条目",        output:"去重合并与过期提醒", since:"2026-12"},
  {cat:"knw",  name:"经验萃取",     scene:"20 · 跨项目经验萃取",     input:"项目复盘记录",      output:"可复制打法清单",   since:"2026-12"},
  // 流程自动化
  {cat:"auto", name:"工单分类路由", scene:"5 · 工单智能分类路由",    input:"工单原文",          output:"分类定责与路由结果", since:"2026-12"},
  {cat:"auto", name:"待办跟踪催办", scene:"8 · 会议纪要与待办跟踪",  input:"纪要/待办清单",     output:"待办状态与催办提醒", since:"2026-12"},
  {cat:"auto", name:"排班生成",     scene:"1 · 智能排班与话务预测",  input:"话务预测+人员档案", output:"排班草案",         since:"2026-12"}
];

/* ═══ 人机协同 · 连接器维度（用什么系统数据干 · 目录展示，非真实 API 接入） ═══ */
// 状态标记（市场惯例）：on=已连接(绿) / ready=可接入(蓝) / later=暂缓(灰)

var AIC_CONN_GROUPS = [
  { id:"shop", name:"电商平台" },
  { id:"cs",   name:"客服系统" },
  { id:"im",   name:"IM 协作" },
  { id:"doc",  name:"文档报表" },
  { id:"base", name:"数据底座" }
];

var AIC_CONNECTORS = [
  // 电商平台
  {group:"shop", name:"淘宝/天猫",        data:"订单 / 售后 / 评价数据",          scenes:[5,15,18], status:"ready"},
  {group:"shop", name:"京东",             data:"订单 / 售后 / 评价数据",          scenes:[5,15,18], status:"ready"},
  {group:"shop", name:"拼多多",           data:"订单 / 售后 / 评价数据",          scenes:[5,15,18], status:"ready"},
  {group:"shop", name:"抖音电商",         data:"订单 / 售后 / 评价数据",          scenes:[15],      status:"ready"},
  // 客服系统（2026-12-17 用户确认：乐卖通 + 示例清单）
  {group:"cs",   name:"乐卖通",           data:"会话 / 质检数据",                 scenes:[1,2,3,6], status:"ready"},
  {group:"cs",   name:"晓多",             data:"会话 / 机器人数据",               scenes:[2,4],     status:"ready"},
  {group:"cs",   name:"京麦客服",         data:"京东会话数据",                    scenes:[5],       status:"ready"},
  {group:"cs",   name:"网易七鱼",         data:"会话 / 工单数据",                 scenes:[5,6],     status:"ready"},
  // IM 协作
  {group:"im",   name:"钉钉",             data:"群通知 / 待办 / 审批",            scenes:[8,12,14], status:"ready"},
  {group:"im",   name:"企业微信",         data:"群通知 / 客户联系",               scenes:[8],       status:"ready"},
  // 文档报表
  {group:"doc",  name:"腾讯文档",         data:"在线表格 / 报表落库",             scenes:[7,21],    status:"ready"},
  {group:"doc",  name:"金山文档",         data:"在线表格 / 报表落库",             scenes:[7],       status:"ready"},
  {group:"doc",  name:"飞书",             data:"多维表格 / 审批流",               scenes:[14],      status:"ready"},
  // 数据底座（自家云同步，已连接）
  {group:"base", name:"腾讯云 CloudBase", data:"全模块数据云端同步（自动探测）",  scenes:[],        status:"on"}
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

// 资源真实调用计数（localStorage；排序"最热"与卡片使用量展示共用此数据）
function aicLoadUsage(){
  try {
    var raw = localStorage.getItem(AIC_USAGE_KEY);
    if (raw) return JSON.parse(raw) || {};
  } catch(e){}
  return {};
}

function aicBumpUsage(name){
  if (!name) return;
  var u = aicLoadUsage();
  u[name] = (u[name] || 0) + 1;
  try { localStorage.setItem(AIC_USAGE_KEY, JSON.stringify(u)); } catch(e){}
}

// 召唤/安装启用意向（localStorage；专家"已召唤"/技能"已安装"，首次点击计入真实调用）
function aicLoadActions(){
  try {
    var raw = localStorage.getItem(AIC_ACTIONS_KEY);
    if (raw) return JSON.parse(raw) || {};
  } catch(e){}
  return {};
}

function aicMark(kind, name, ev){
  if (ev && ev.stopPropagation) ev.stopPropagation();
  if (!name) return;
  var m = aicLoadActions();
  if (!m[name]) {
    m[name] = true;
    try { localStorage.setItem(AIC_ACTIONS_KEY, JSON.stringify(m)); } catch(e){}
    aicBumpUsage(name);
  }
  try { if (typeof _moduleCache !== "undefined" && _moduleCache) _moduleCache["aiCollab"] = null; } catch(e){}
  renderModule("aiCollab");
}

// 总览三线大卡：展开/收起场景清单（会话级状态，不落库）
var aicOpenLine = null;
function aicToggleLine(lineId){
  aicOpenLine = (aicOpenLine === lineId) ? null : lineId;
  try { if (typeof _moduleCache !== "undefined" && _moduleCache) _moduleCache["aiCollab"] = null; } catch(e){}
  renderModule("aiCollab");
}

// 连接器连接/断开（localStorage；首次连接计入真实调用；CloudBase 数据层默认已连接）
function aicConnect(name, ev){
  if (ev && ev.stopPropagation) ev.stopPropagation();
  if (!name) return;
  var m = aicLoadActions();
  if (m[name]) { delete m[name]; }
  else { m[name] = true; aicBumpUsage(name); }
  try { localStorage.setItem(AIC_ACTIONS_KEY, JSON.stringify(m)); } catch(e){}
  try { if (typeof _moduleCache !== "undefined" && _moduleCache) _moduleCache["aiCollab"] = null; } catch(e){}
  renderModule("aiCollab");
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

/* ═══ 人机协同 · 二级 Tab 与筛选状态 ═══ */

var aicCurTab = "face";      // 当前二级 Tab（渲染时会从 localStorage 恢复）
var aicExpFilter = "all";    // 专家维度：三线筛选
var aicSkillFilter = "all";  // 技能维度：动作类型筛选
var aicConnFilter = "all";   // 连接器维度：系统类型筛选
var aicSortMode = "comp";    // 排序：comp=综合 / hot=最热(真实调用计数) / new=最新(上架时间)

function aicLoadTab(){
  try {
    var t = localStorage.getItem(AIC_TAB_KEY);
    if (t && AIC_TABS.some(function(x){ return x.id === t; })) return t;
  } catch(e){}
  return "face";
}

function aicSetTab(t){
  aicCurTab = t;
  try { localStorage.setItem(AIC_TAB_KEY, t); } catch(e){}
  try { if (typeof _moduleCache !== "undefined" && _moduleCache) _moduleCache["aiCollab"] = null; } catch(e){}
  renderModule("aiCollab");
}

function aicSetFilter(type, val, ev){
  if (ev && ev.stopPropagation) ev.stopPropagation();
  if (type === "expert") aicExpFilter = val;
  else if (type === "skill") aicSkillFilter = val;
  else if (type === "conn") aicConnFilter = val;
  try { if (typeof _moduleCache !== "undefined" && _moduleCache) _moduleCache["aiCollab"] = null; } catch(e){}
  renderModule("aiCollab");
}

function aicSetSort(mode, ev){
  if (ev && ev.stopPropagation) ev.stopPropagation();
  aicSortMode = mode;
  try { if (typeof _moduleCache !== "undefined" && _moduleCache) _moduleCache["aiCollab"] = null; } catch(e){}
  renderModule("aiCollab");
}

// 从场景卡资源挂载区跳转：切 Tab + 预选该资源所属分类 + 累计真实调用计数
function aicGoResource(type, name, ev){
  if (ev && ev.stopPropagation) ev.stopPropagation();
  aicBumpUsage(name);
  if (type === "expert") {
    for (var i = 0; i < AIC_EXPERTS.length; i++) {
      if (AIC_EXPERTS[i].name === name) { aicExpFilter = AIC_EXPERTS[i].line; break; }
    }
  } else if (type === "skill") {
    for (var j = 0; j < AIC_SKILLS.length; j++) {
      if (AIC_SKILLS[j].name === name) { aicSkillFilter = AIC_SKILLS[j].cat; break; }
    }
  } else if (type === "conn") {
    for (var k = 0; k < AIC_CONNECTORS.length; k++) {
      if (AIC_CONNECTORS[k].name === name) { aicConnFilter = AIC_CONNECTORS[k].group; break; }
    }
  }
  aicSetTab(type);
}

function aicUsageOf(name){
  return aicLoadUsage()[name] || 0;
}

// 排序：comp=综合(目录默认顺序) / hot=最热(真实调用计数降序) / new=最新(上架时间降序)
function aicSortList(list){
  var u = aicLoadUsage();
  if (aicSortMode === "hot") {
    return list.slice().sort(function(a, b){ return (u[b.name] || 0) - (u[a.name] || 0); });
  }
  if (aicSortMode === "new") {
    return list.slice().sort(function(a, b){ return String(b.since || "").localeCompare(String(a.since || "")); });
  }
  return list;
}

/* ═══ 人机协同 · 页面渲染 ═══ */

// 样式注入：挂到 <head>（幂等）。不能拼进模块 HTML——模块容器 innerHTML 整体替换时
// 会把旧的 <style> 一并销毁，而重渲染时 getElementById 又恰好还能找到它，导致样式丢失（12-17 修复）
function aicEnsureStyle(){
  if (document.getElementById("aic-style")) return;
  var s = document.createElement("style");
  s.id = "aic-style";
  s.textContent =
      '.aic-page{max-width:1200px;margin:0 auto;}' +
      '.aic-hero{background:linear-gradient(135deg,#0b9b96 0%,#3b82f6 55%,#8b5cf6 100%);border-radius:14px;padding:20px 24px;color:#fff;margin-bottom:12px;}' +
      '.aic-hero h2{font-size:19px;margin-bottom:4px;}' +
      '.aic-hero p{font-size:12.5px;opacity:.92;}' +
      '.aic-tabs{display:flex;gap:6px;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:6px;margin-bottom:16px;flex-wrap:wrap;}' +
      '.aic-tab{border:none;background:transparent;font-family:inherit;font-size:13.5px;color:#64748b;border-radius:9px;padding:7px 16px;cursor:pointer;font-weight:600;}' +
      '.aic-tab:hover{background:#f1f5f9;color:#1e293b;}' +
      '.aic-tab.on{background:linear-gradient(135deg,#0b9b96,#3b82f6);color:#fff;}' +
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
      '.aic-mount{display:flex;flex-wrap:wrap;gap:4px;}' +
      '.aic-mchip{font-size:11px;border:1px solid #e2e8f0;background:#fff;color:#475569;border-radius:6px;padding:1px 7px;cursor:pointer;}' +
      '.aic-mchip:hover{border-color:#8b5cf6;color:#8b5cf6;}' +
      '.aic-card-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;}' +
      '.aic-back{font-size:11.5px;color:#0b9b96;background:rgba(11,155,150,.08);border-radius:6px;padding:2px 8px;text-decoration:none;cursor:pointer;}' +
      '.aic-back:hover{background:rgba(11,155,150,.16);}' +
      '.aic-owner{font-size:11px;color:#94a3b8;}' +
      '.aic-status{display:inline-block;font-size:11.5px;font-weight:600;border-radius:99px;padding:2px 10px;cursor:pointer;border:none;font-family:inherit;}' +
      '.aic-st0{background:#f1f5f9;color:#64748b;}' +
      '.aic-st1{background:rgba(59,130,246,.12);color:#3b82f6;}' +
      '.aic-st2{background:rgba(11,155,150,.12);color:#0b9b96;}' +
      '.aic-st3{background:rgba(139,92,246,.12);color:#8b5cf6;}' +
      '.aic-filterbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:12px;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:8px 12px;}' +
      '.aic-ftag{border:1px solid #e2e8f0;background:#fff;color:#475569;font-family:inherit;font-size:12px;border-radius:99px;padding:3px 12px;cursor:pointer;}' +
      '.aic-ftag:hover{border-color:#3b82f6;color:#3b82f6;}' +
      '.aic-ftag.on{background:#3b82f6;border-color:#3b82f6;color:#fff;}' +
      '.aic-sortbar{margin-left:auto;display:flex;gap:6px;}' +
      '.aic-sortbtn{border:1px solid #e2e8f0;background:#fff;color:#475569;font-family:inherit;font-size:12px;border-radius:99px;padding:3px 12px;cursor:pointer;}' +
      '.aic-sortbtn.on{background:#8b5cf6;border-color:#8b5cf6;color:#fff;}' +
      '.aic-xcard{background:#fbfdfe;border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:6px;position:relative;}' +
      '.aic-xcard b.xn{font-size:14.5px;color:#1e293b;padding-right:64px;}' +
      '.aic-xcard .xd{font-size:12.5px;color:#64748b;}' +
      '.aic-xtags{display:flex;flex-wrap:wrap;gap:5px;}' +
      '.aic-xtag{font-size:11.5px;color:#64748b;background:#f1f5f9;border-radius:6px;padding:2px 8px;}' +
      '.aic-xmeta{display:flex;align-items:center;gap:6px;font-size:11.5px;color:#94a3b8;flex-wrap:wrap;}' +
      '.aic-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:4px;vertical-align:middle;}' +
      '.aic-dot.on{background:#16a34a;}' +
      '.aic-dot.ready{background:#3b82f6;}' +
      '.aic-dot.later{background:#94a3b8;}' +
      '.aic-use{color:#8b5cf6;}' +
      '.aic-act{position:absolute;top:10px;right:12px;opacity:0;transition:opacity .15s;border:none;font-family:inherit;font-weight:700;font-size:12px;border-radius:99px;padding:4px 14px;cursor:pointer;}' +
      '.aic-act.summon{background:#0b9b96;color:#fff;}' +
      '.aic-act.install{background:#3b82f6;color:#fff;}' +
      '.aic-act.done{background:#e2e8f0;color:#64748b;cursor:default;}' +
      '.aic-xcard:hover .aic-act{opacity:1;}' +
      '.aic-srows{display:flex;flex-direction:column;gap:6px;}' +
      '.aic-srow{display:flex;align-items:center;gap:8px;background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:7px 12px;}' +
      '.aic-srow:hover{border-color:#c7d2fe;}' +
      '.aic-sno{font-size:11px;font-weight:700;color:#64748b;background:#f1f5f9;border-radius:6px;padding:1px 6px;flex-shrink:0;}' +
      '.aic-sname{font-size:13px;color:#1e293b;}' +
      '.aic-sback{font-size:11.5px;flex-shrink:0;}' +
      '.aic-lprog{font-size:11.5px;color:#64748b;margin-left:auto;}' +
      '.aic-cncard{background:#fbfdfe;border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:6px;position:relative;}' +
      '.aic-cncard b.cn{font-size:14px;color:#1e293b;display:flex;align-items:center;gap:6px;padding-right:64px;}' +
      '.aic-cncard .cd{font-size:12px;color:#64748b;}' +
      '.aic-cncard:hover .aic-act{opacity:1;}' +
      '.aic-act.connect{background:#16a34a;color:#fff;}' +
      '.aic-lcard{background:#fff;border:1px solid #e2e8f0;border-radius:14px;margin-bottom:12px;overflow:hidden;}' +
      '.aic-lchead{display:flex;align-items:center;gap:12px;padding:14px 18px;cursor:pointer;border-left:4px solid;flex-wrap:wrap;}' +
      '.aic-lchead:hover{background:#fbfdfe;}' +
      '.aic-lcno{font-size:13px;font-weight:700;color:#fff;border-radius:8px;padding:3px 12px;flex-shrink:0;}' +
      '.aic-lcgoal{font-size:13px;color:#334155;}' +
      '.aic-lcstat{margin-left:auto;display:flex;flex-direction:column;align-items:flex-end;gap:4px;}' +
      '.aic-pbar{width:170px;height:6px;background:#f1f5f9;border-radius:99px;overflow:hidden;}' +
      '.aic-pfill{display:block;height:100%;border-radius:99px;}' +
      '.aic-lcnum{font-size:11.5px;color:#64748b;}' +
      '.aic-ltoggle{font-size:12px;color:#3b82f6;font-weight:600;flex-shrink:0;}' +
      '.aic-lcbody{padding:0 18px 14px 22px;}' +
      '.aic-hint{font-size:12px;color:#64748b;background:#fbfdfe;border:1px dashed #e2e8f0;border-radius:10px;padding:8px 14px;margin-top:4px;}' +
      '.aic-hint b{color:#1e293b;}' +
      '@media (max-width:860px){.aic-stats,.aic-assets{grid-template-columns:1fr;}}';
  document.head.appendChild(s);
}

function renderAiCollab(){
  aicCurTab = aicLoadTab();
  aicEnsureStyle();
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

  html += '<div class="aic-page">';

  // ── 顶部说明 ──
  html += '<div class="aic-hero">' +
    '<h2>🤖 人机协同驾驶舱</h2>' +
    '<p>点 → 线 → 面：AI 场景在系统外执行，成果回流既有模块落库；专家=谁来干、技能=怎么干、连接器=用什么系统数据干。既有模块零改动，这里是第 19 个一级入口。</p>' +
  '</div>';

  // ── 二级 Tab ──
  html += '<div class="aic-tabs">';
  AIC_TABS.forEach(function(t){
    html += '<button type="button" class="aic-tab' + (aicCurTab === t.id ? " on" : "") + '" onclick="aicSetTab(\'' + t.id + '\')">' + t.icon + ' ' + aicEsc(t.name) + '</button>';
  });
  html += '</div>';

  if (aicCurTab === "face") {
    html += aicRenderFace(st, rate, normalCount, assetCount, total);
  } else if (aicCurTab === "expert") {
    html += aicRenderExperts();
  } else if (aicCurTab === "skill") {
    html += aicRenderSkills();
  } else if (aicCurTab === "conn") {
    html += aicRenderConnectors();
  }

  html += '</div>';
  return html;
}

/* ── 总览 Tab：面 + 线 + 点（2026-12-08 骨架原样保留，仅场景卡新增资源挂载区） ── */

function aicRenderFace(st, rate, normalCount, assetCount, total){
  var html = "";

  // 面 · 协同总览
  html += '<div class="aic-layer aic-lt-face">面 · 协同总览</div>' +
    '<div class="aic-stats">' +
      '<div class="aic-stat"><b>' + rate + '%</b><span>场景点亮率（已常态化 + 已沉淀复用 ÷ ' + total + '）</span></div>' +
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

  // 线 + 点 · 三条业务主线大卡（默认收起=总览只看逻辑；点击展开该线场景清单）
  AIC_LINES.forEach(function(line){
    var ln = 0, la = 0;
    line.scenes.forEach(function(s){
      var v = st[s.id] || 0;
      if (v >= 2) ln++;
      if (v >= 3) la++;
    });
    var pct = line.scenes.length ? Math.round((ln / line.scenes.length) * 100) : 0;
    var open = aicOpenLine === line.id;
    var rows = "";
    line.scenes.forEach(function(s){
      var v = st[s.id] || 0;
      rows += '<div class="aic-srow">' +
        '<span class="aic-sno">' + (s.id < 10 ? "0" + s.id : s.id) + '</span>' +
        '<b class="aic-sname">' + aicEsc(s.name) + '</b>' +
        '<a class="aic-back aic-sback" href="javascript:void(0)" onclick="aicGoModule(\'' + s.back + '\')" title="成果回流模块，点击直达">→ ' + aicEsc(s.backName) + '</a>' +
        '<button type="button" class="aic-status aic-st' + v + '" style="margin-left:auto;" onclick="aicCycleStatus(' + s.id + ', event)" title="点击切换状态：待立项 → 试用中 → 已常态化 → 已沉淀复用">' + AIC_STATUS[v] + '</button>' +
      '</div>';
    });
    html += '<div class="aic-lcard">' +
      '<div class="aic-lchead" style="border-left-color:' + line.color + ';" onclick="aicToggleLine(\'' + line.id + '\')" title="点击' + (open ? "收起" : "展开") + '该线场景清单">' +
        '<span class="aic-lcno" style="background:' + line.color + ';">' + aicEsc(line.name) + '</span>' +
        '<span class="aic-lcgoal">' + aicEsc(line.goal) + '</span>' +
        '<span class="aic-lcstat">' +
          '<span class="aic-pbar"><span class="aic-pfill" style="width:' + pct + '%;background:' + line.color + ';"></span></span>' +
          '<span class="aic-lcnum">' + line.scenes.length + ' 个场景 · 已常态化 ' + ln + ' · 已沉淀复用 ' + la + '</span>' +
        '</span>' +
        '<span class="aic-ltoggle">' + (open ? "收起清单 ▴" : "展开清单 ▾") + '</span>' +
      '</div>' +
      (open ? '<div class="aic-lcbody"><div class="aic-line-assets">主要沉淀资产：' + aicEsc(line.assets) + '</div><div class="aic-srows">' + rows + '</div></div>' : '') +
    '</div>';
  });

  // 操作提示：讲清"点线面"逻辑
  html += '<div class="aic-hint"><b>怎么读懂这页（点 → 线 → 面）：</b>① <b>点</b>=清单里的每一行，一个 AI 提效场景，状态徽章点击流转「待立项 → 试用中 → 已常态化 → 已沉淀复用」，「→ 模块名」直达成果回流模块；② <b>线</b>=三张大卡，服务/管理/运营三条业务主线，默认收起只看进度，干活时点开清单；③ <b>面</b>=顶部的三指标、闭环飞轮、三层资产底座，是全部场景汇成的协同全景；④ 明细看对应页签：专家=谁来干、技能=怎么干、连接器=用什么系统数据干。</div>';
  return html;
}

/* ── 专家 Tab：谁来干（三线分类筛选 + 综合/最热/最新排序） ── */

var AIC_LINE_NAMES = { svc:"服务线", mgr:"管理线", ops:"运营线" };

function aicRenderExperts(){
  var html = '<div class="aic-layer aic-lt-line">专家 · 谁来干（按三线分类）</div>' + aicRenderFilterBar("expert",
    [{v:"all", n:"全部"}, {v:"svc", n:"服务线"}, {v:"mgr", n:"管理线"}, {v:"ops", n:"运营线"}], aicExpFilter);
  var list = AIC_EXPERTS.filter(function(x){ return aicExpFilter === "all" || x.line === aicExpFilter; });
  list = aicSortList(list);
  html += '<div class="aic-cards">';
  if (!list.length) html += '<div class="aic-hint">该分类下暂无专家，请切换分类。</div>';
  list.forEach(function(x){
    var use = aicUsageOf(x.name);
    var done = !!aicLoadActions()[x.name];
    var scenesTxt = x.scenes.length ? x.scenes.map(function(id){ return id < 10 ? "0" + id : id; }).join("、") : "—";
    html += '<div class="aic-xcard">' +
      '<button type="button" class="aic-act summon' + (done ? " done" : "") + '" onclick="aicMark(\'x\',\'' + aicEsc(x.name) + '\',event)" title="召唤该专家（记录启用意向并计入真实调用）">' + (done ? "已召唤" : "召唤") + '</button>' +
      '<b class="xn">👤 ' + aicEsc(x.name) + '</b>' +
      '<div class="xd">' + aicEsc(x.desc) + '</div>' +
      '<div class="aic-xtags">' + x.tags.map(function(t){ return '<span class="aic-xtag">' + aicEsc(t) + '</span>'; }).join("") + '</div>' +
      '<div class="aic-xmeta"><span>挂载场景：' + aicEsc(scenesTxt) + '</span>' +
        (use > 0 ? '<span class="aic-use">· 已被调用 ' + use + ' 次</span>' : '') +
        '<span style="margin-left:auto;">' + aicEsc(AIC_LINE_NAMES[x.line] || "") + '</span></div>' +
    '</div>';
  });
  html += '</div><div class="aic-hint" style="margin-top:12px;"><b>说明：</b>专家 = AI 扮演的职能角色（提示词角色包）；鼠标悬停卡片出现「召唤」按钮，点击记录启用意向并计入真实调用（再次点击不变）；提示词角色包绑定真实 AI 工具为第二步内容，逐场景点亮时启用。</div>';
  return html;
}

/* ── 技能 Tab：怎么干（动作类型筛选 + 排序） ── */

function aicRenderSkills(){
  var html = '<div class="aic-layer aic-lt-line">技能 · 怎么干（按动作类型分类）</div>' + aicRenderFilterBar("skill",
    [{v:"all", n:"全部"}].concat(AIC_SKILL_CATS.map(function(c){ return {v:c.id, n:c.name}; })), aicSkillFilter);
  var list = AIC_SKILLS.filter(function(x){ return aicSkillFilter === "all" || x.cat === aicSkillFilter; });
  list = aicSortList(list);
  html += '<div class="aic-cards">';
  if (!list.length) html += '<div class="aic-hint">该分类下暂无技能，请切换分类。</div>';
  list.forEach(function(x){
    var use = aicUsageOf(x.name);
    var done = !!aicLoadActions()[x.name];
    var catName = "";
    AIC_SKILL_CATS.forEach(function(c){ if (c.id === x.cat) catName = c.name; });
    html += '<div class="aic-xcard">' +
      '<button type="button" class="aic-act install' + (done ? " done" : "") + '" onclick="aicMark(\'s\',\'' + aicEsc(x.name) + '\',event)" title="安装该技能（记录启用意向并计入真实调用）">' + (done ? "已安装" : "安装") + '</button>' +
      '<b class="xn">⚡ ' + aicEsc(x.name) + '</b>' +
      '<div class="xd">适用场景：' + aicEsc(x.scene) + '</div>' +
      '<div class="xd">输入 ' + aicEsc(x.input) + ' → 输出 ' + aicEsc(x.output) + '</div>' +
      '<div class="aic-xmeta"><span>提示词模板：待第二步接入</span>' +
        (use > 0 ? '<span class="aic-use">· 已被调用 ' + use + ' 次</span>' : '') +
        '<span style="margin-left:auto;">' + aicEsc(catName) + '</span></div>' +
    '</div>';
  });
  html += '</div><div class="aic-hint" style="margin-top:12px;"><b>说明：</b>技能 = AI 干活的标准化能力包；鼠标悬停卡片出现「安装」按钮，点击记录启用意向并计入真实调用（再次点击不变）；提示词模板入口第二步启用。</div>';
  return html;
}

/* ── 连接器 Tab：用什么系统数据干（系统类型筛选 + 状态圆点；目录展示，非真实接入） ── */

function aicRenderConnectors(){
  var html = '<div class="aic-layer aic-lt-line">连接器 · 用什么系统数据干（目录展示）</div>' + aicRenderFilterBar("conn",
    [{v:"all", n:"全部"}].concat(AIC_CONN_GROUPS.map(function(g){ return {v:g.id, n:g.name}; })), aicConnFilter);
  var list = AIC_CONNECTORS.filter(function(x){ return aicConnFilter === "all" || x.group === aicConnFilter; });
  html += '<div class="aic-cards">';
  var actions = aicLoadActions();
  list.forEach(function(x){
    var groupName = "";
    AIC_CONN_GROUPS.forEach(function(g){ if (g.id === x.group) groupName = g.name; });
    var scenesTxt = x.scenes.length ? x.scenes.map(function(id){ return id < 10 ? "0" + id : id; }).join("、") : "—";
    var connected = x.status === "on" || !!actions[x.name];
    html += '<div class="aic-cncard">' +
      '<button type="button" class="aic-act connect' + (connected ? " done" : "") + '" onclick="aicConnect(\'' + aicEsc(x.name) + '\',event)" title="' + (connected ? "点击断开连接" : "连接该系统（记录连接状态并计入真实调用）") + '">' + (connected ? "已连接" : "连接") + '</button>' +
      '<b class="cn"><span class="aic-dot ' + (connected ? "on" : x.status) + '"></span>' + aicEsc(x.name) + '</b>' +
      '<div class="cd">' + aicEsc(x.data) + '</div>' +
      '<div class="aic-xmeta"><span>可驱动场景：' + aicEsc(scenesTxt) + '</span><span style="margin-left:auto;">' + aicEsc(groupName) + '</span></div>' +
    '</div>';
  });
  html += '</div><div class="aic-hint" style="margin-top:12px;"><b>说明：</b>鼠标悬停卡片出现「连接」按钮——点击记录该系统接入状态（圆点变🟢，再次点击断开），真实接入配置在第二步逐个进行；🟢 绿点=已连接、🔵 蓝点=可接入（平台支持但尚未开通）、⚪ 灰点=暂缓。腾讯云 CloudBase 为系统自带云同步、默认已连接。</div>';
  return html;
}

/* ── 筛选栏 + 排序按钮（专家/技能/连接器共用） ── */

function aicRenderFilterBar(type, options, cur){
  var html = '<div class="aic-filterbar">';
  options.forEach(function(o){
    html += '<button type="button" class="aic-ftag' + (cur === o.v ? " on" : "") + '" onclick="aicSetFilter(\'' + type + '\',\'' + o.v + '\',event)">' + aicEsc(o.n) + '</button>';
  });
  html += '<span class="aic-sortbar">' +
    '<button type="button" class="aic-sortbtn' + (aicSortMode === "comp" ? " on" : "") + '" onclick="aicSetSort(\'comp\',event)">综合</button>' +
    '<button type="button" class="aic-sortbtn' + (aicSortMode === "hot" ? " on" : "") + '" onclick="aicSetSort(\'hot\',event)">最热</button>' +
    '<button type="button" class="aic-sortbtn' + (aicSortMode === "new" ? " on" : "") + '" onclick="aicSetSort(\'new\',event)">最新</button>' +
  '</span>';
  html += '</div>';
  return html;
}
