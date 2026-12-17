const state = {
  data: null,
  status: null,
  filters: {
    date: "latest",
    platform: "all",
    field: "all",
    creator: "all",
  },
  sort: { key: "registered", direction: "desc" },
};

const PUBLIC_MODE =
  document.querySelector('meta[name="dashboard-mode"]')?.content === "public";
const PROTECTED_MODE =
  document.querySelector('meta[name="dashboard-mode"]')?.content === "protected";
const STATIC_MODE = PUBLIC_MODE || PROTECTED_MODE;
const DATA_URL = PUBLIC_MODE ? "./data/dashboard.json" : "/api/data";
const STATUS_URL = STATIC_MODE ? null : "/api/status";
const ACCESS_STORAGE_KEY = "experthub-dashboard-access";

const OFFICIAL_FIELDS = [
  "金融与会计",
  "法律与合规",
  "医学",
  "生命科学",
  "化学与材料",
  "物理与工程",
  "数学",
  "计算机与软件工程",
  "教育与学科基础",
  "文创",
  "政务与公共政策",
  "能源与环境",
  "建筑与地产",
  "影视与艺术创作",
  "人文社科",
  "商业与管理",
  "数字媒体设计",
  "游戏与互动娱乐",
];

const $ = (id) => document.getElementById(id);
const PLATFORM_COLLATOR = new Intl.Collator("zh-CN-u-co-pinyin", {
  sensitivity: "base",
  numeric: true,
});

function formatNumber(value) {
  return Number.isFinite(value) ? new Intl.NumberFormat("zh-CN").format(value) : "—";
}

function formatPercent(value) {
  return Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : "—";
}

function localTime(value) {
  if (!value) return "未知";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString("zh-CN", { hour12: false });
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function historyPlatformValue(record, platform, key) {
  const values = record?.[key] || {};
  const aliases = {
    "GameRes 游资网": ["GameRes 游资网", "游资网", "GameRes"],
    boss: ["boss", "BOSS", "BOSS直聘"],
    "新片场（视频号）": ["新片场（视频号）", "新片场"],
  };
  for (const name of aliases[platform] || [platform]) {
    if (Number.isFinite(values[name])) return values[name];
  }
  return null;
}

function selectedHistory() {
  const history = state.data?.history || [];
  if (!history.length) return null;
  if (state.filters.date === "latest") return history.at(-1);
  return history.find((item) => item.date === state.filters.date) || history.at(-1);
}

function derivedRows() {
  const history = selectedHistory();
  const fieldMode = state.filters.field !== "all";
  return (state.data?.platforms || [])
    .map((row) => {
      const historicalQuality =
        state.filters.date !== "latest"
          ? state.data?.qualityHistory?.[state.filters.date]?.[row.platform]
          : null;
      const fields = historicalQuality?.fields || row.fields || [];
      const grades = historicalQuality?.grades || row.grades || {};
      let registered = row.registered;
      if (history && state.filters.date !== "latest") {
        registered = historyPlatformValue(history, row.platform, "registrations");
      }
      if (state.filters.creator !== "all") {
        registered = row.creators?.[state.filters.creator];
      }
      const selectedField = fieldMode
        ? fields.find((field) => field.name === state.filters.field)
        : null;
      let experts = fieldMode ? selectedField?.people ?? 0 : row.experts;
      if (history && state.filters.date !== "latest" && !fieldMode) {
        experts = historyPlatformValue(history, row.platform, "experts");
      }
      if (fieldMode) registered = null;
      return {
        ...row,
        fields,
        grades,
        qualityAsOf: historicalQuality?.qualityAsOf || row.qualityAsOf,
        registered,
        experts,
        conversionRate:
          Number.isFinite(registered) && registered > 0 && Number.isFinite(experts)
            ? experts / registered
            : null,
      };
    })
    .filter((row) => {
      if (
        !fieldMode &&
        (!Number.isFinite(row.registered) || row.registered <= 1)
      ) {
        return false;
      }
      if (
        state.filters.platform !== "all" &&
        row.platform !== state.filters.platform
      ) {
        return false;
      }
      if (
        state.filters.field !== "all" &&
        !row.fields.some((field) => field.name === state.filters.field)
      ) {
        return false;
      }
      if (
        state.filters.creator !== "all" &&
        !Number.isFinite(row.creators?.[state.filters.creator])
      ) {
        return false;
      }
      return true;
    });
}

function populateFilters() {
  const dates = state.data.history || [];
  const activePlatforms = state.data.platforms
    .filter((item) => Number.isFinite(item.registered) && item.registered > 1)
    .slice()
    .sort((left, right) =>
      PLATFORM_COLLATOR.compare(left.platform, right.platform),
    );
  $("dateFilter").innerHTML = [
    '<option value="latest">最新统计</option>',
    ...dates
      .slice()
      .reverse()
      .map(
        (item) =>
          `<option value="${escapeHtml(item.date)}">${escapeHtml(item.date)}</option>`,
      ),
  ].join("");

  $("platformFilter").innerHTML = [
    '<option value="all">全部平台</option>',
    ...activePlatforms.map(
      (item) =>
        `<option value="${escapeHtml(item.platform)}">${escapeHtml(item.platform)}</option>`,
    ),
  ].join("");

  $("fieldFilter").innerHTML = [
    '<option value="all">全部一级领域</option>',
    ...OFFICIAL_FIELDS.map(
      (field) => `<option value="${escapeHtml(field)}">${escapeHtml(field)}</option>`,
    ),
  ].join("");
}

function renderStatus() {
  const banner = $("statusBanner");
  const source = state.data.sourceStatus || {};
  const tlabel = source.tlabel;
  const messages = [];
  if (tlabel === "login_required") {
    messages.push("TLabel登录已失效：请运行“登录TLabel.cmd”，登录后点击“立即更新”。");
  } else if (tlabel === "error") {
    messages.push("TLabel抓取失败，当前保留上一版后台数据。");
  } else if (tlabel === "skipped") {
    messages.push("当前仅载入Excel数据；完成TLabel登录后可生成完整转化漏斗。");
  }
  for (const warning of source.warnings || []) messages.push(warning);
  banner.hidden = !messages.length;
  banner.classList.toggle("error", tlabel === "error" || tlabel === "login_required");
  banner.textContent = messages.join(" ");
  $("freshness").textContent = `看板生成：${localTime(state.data.generatedAt)}`;
}

function renderKpis(rows) {
  const fieldMode = state.filters.field !== "all";
  const registered = fieldMode
    ? null
    : rows.reduce(
        (sum, row) =>
          sum + (Number.isFinite(row.registered) ? row.registered : 0),
        0,
      );
  const hasExperts = rows.some((row) => Number.isFinite(row.experts));
  const experts = hasExperts
    ? rows.reduce((sum, row) => sum + (Number.isFinite(row.experts) ? row.experts : 0), 0)
    : null;
  const conversion = registered > 0 && Number.isFinite(experts) ? experts / registered : null;
  const history = selectedHistory();
  let daily = null;
  if (history && !fieldMode) {
    if (state.filters.platform === "all") {
      daily = Object.values(history.dailyRegistrations || {}).reduce(
        (sum, value) => sum + (Number.isFinite(value) ? value : 0),
        0,
      );
    } else {
      daily = historyPlatformValue(
        history,
        state.filters.platform,
        "dailyRegistrations",
      );
    }
  }

  $("registeredKpi").textContent = formatNumber(registered);
  $("expertsKpi").textContent = formatNumber(experts);
  $("conversionKpi").textContent = formatPercent(conversion);
  $("dailyKpi").textContent = formatNumber(daily);
  $("registeredKpiCaption").textContent = fieldMode
    ? "注册数据不含领域维度"
    : "所选平台累计注册";
  $("expertsKpiCaption").textContent = fieldMode
    ? `${state.filters.field}领域去重人数`
    : "人员总览去重人数";
  $("conversionKpiCaption").textContent = fieldMode
    ? "领域筛选下不计算转化率"
    : "渠道推荐专家 ÷ 推荐码注册";
  $("dailyKpiCaption").textContent = fieldMode
    ? "注册数据不含领域维度"
    : history?.date || "暂无统计日期";
}

function trendSeries() {
  const rows = state.data.history || [];
  return rows.map((record) => {
    let cumulative = 0;
    let daily = 0;
    if (state.filters.platform === "all") {
      cumulative = Object.values(record.registrations || {}).reduce(
        (sum, value) => sum + (Number.isFinite(value) ? value : 0),
        0,
      );
      daily = Object.values(record.dailyRegistrations || {}).reduce(
        (sum, value) => sum + (Number.isFinite(value) ? value : 0),
        0,
      );
    } else {
      cumulative =
        historyPlatformValue(record, state.filters.platform, "registrations") || 0;
      daily =
        historyPlatformValue(record, state.filters.platform, "dailyRegistrations") || 0;
    }
    return { date: record.date, cumulative, daily };
  });
}

function renderTrend() {
  if (state.filters.field !== "all") {
    $("trendChart").innerHTML =
      '<div class="empty-state">推荐码注册数据不含领域维度，无法生成该领域注册趋势</div>';
    $("trendNote").textContent =
      "领域筛选仅统计该领域的渠道推荐专家人数。";
    return;
  }
  $("trendNote").textContent =
    "来源：每日“立即更新”生成的TLabel注册快照；同一天重复更新会覆盖当天数据。";
  const values = trendSeries();
  if (!values.length) {
    $("trendChart").innerHTML = '<div class="empty-state">暂无趋势数据</div>';
    return;
  }
  const width = 760;
  const height = 260;
  const padding = { left: 48, right: 18, top: 18, bottom: 42 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const maxCumulative = Math.max(...values.map((item) => item.cumulative), 1);
  const maxDaily = Math.max(...values.map((item) => item.daily), 1);
  const x = (index) =>
    padding.left + (values.length === 1 ? plotWidth / 2 : (index / (values.length - 1)) * plotWidth);
  const y = (value) => padding.top + plotHeight - (value / maxCumulative) * plotHeight;
  const barWidth = Math.max(6, Math.min(22, plotWidth / values.length / 2));
  const line = values.map((item, index) => `${x(index)},${y(item.cumulative)}`).join(" ");
  const bars = values
    .map((item, index) => {
      const barHeight = (item.daily / maxDaily) * (plotHeight * 0.42);
      return `<rect x="${x(index) - barWidth / 2}" y="${
        padding.top + plotHeight - barHeight
      }" width="${barWidth}" height="${barHeight}" rx="2" fill="#359e87" opacity="0.55"/>`;
    })
    .join("");
  const labels = values
    .map((item, index) => {
      if (values.length > 8 && index % Math.ceil(values.length / 7) !== 0 && index !== values.length - 1) return "";
      return `<text x="${x(index)}" y="${height - 14}" text-anchor="middle" fill="#7b8da0" font-size="10">${escapeHtml(
        item.date.slice(5),
      )}</text>`;
    })
    .join("");
  const grid = [0, 0.5, 1]
    .map((ratio) => {
      const gridY = padding.top + plotHeight * (1 - ratio);
      return `<line x1="${padding.left}" x2="${width - padding.right}" y1="${gridY}" y2="${gridY}" stroke="#d5e1e6"/>
      <text x="${padding.left - 8}" y="${gridY + 3}" text-anchor="end" fill="#7b8da0" font-size="10">${formatNumber(
        Math.round(maxCumulative * ratio),
      )}</text>`;
    })
    .join("");

  $("trendChart").innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="累计注册与每日新增趋势">
    ${grid}${bars}
    <polyline points="${line}" fill="none" stroke="#278fad" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
    ${values
      .map(
        (item, index) =>
          `<circle cx="${x(index)}" cy="${y(item.cumulative)}" r="3.2" fill="#278fad"><title>${escapeHtml(
            item.date,
          )}：累计${item.cumulative}，新增${item.daily}</title></circle>`,
      )
      .join("")}
    ${labels}
  </svg>`;
}

function renderRanking(rows) {
  if (state.filters.field !== "all") {
    $("rankingChart").innerHTML =
      '<div class="empty-state">领域筛选下不计算注册转化率</div>';
    $("rankingNote").textContent =
      "推荐码注册数据不含一级领域，无法计算该领域转化率。";
    return;
  }
  $("rankingNote").textContent =
    "仅展示同时存在注册分母和人员数据的平台。";
  const ranked = rows
    .filter((row) => Number.isFinite(row.conversionRate))
    .sort((a, b) => b.conversionRate - a.conversionRate)
    .slice(0, 8);
  if (!ranked.length) {
    $("rankingChart").innerHTML =
      '<div class="empty-state">完成TLabel取数后显示转化率排行</div>';
    return;
  }
  const max = Math.max(...ranked.map((item) => item.conversionRate), 0.01);
  $("rankingChart").innerHTML = ranked
    .map(
      (item) => `<div class="rank-row">
        <span class="rank-label" title="${escapeHtml(item.platform)}">${escapeHtml(
          item.platform,
        )}</span>
        <div class="rank-track"><div class="rank-fill" style="width:${
          (item.conversionRate / max) * 100
        }%"></div></div>
        <strong>${formatPercent(item.conversionRate)}</strong>
      </div>`,
    )
    .join("");
}

function gradeBadges(grades) {
  return ["S", "A", "B", "C"]
    .map(
      (grade) =>
        `<span class="badge badge-${grade.toLowerCase()}">${grade} ${formatNumber(
          grades?.[grade] || 0,
        )}</span>`,
    )
    .join("");
}

function sortRows(rows) {
  const { key, direction } = state.sort;
  const multiplier = direction === "asc" ? 1 : -1;
  return rows.slice().sort((a, b) => {
    const left = a[key];
    const right = b[key];
    if (typeof left === "string" || typeof right === "string") {
      return PLATFORM_COLLATOR.compare(
        String(left || ""),
        String(right || ""),
      ) * multiplier;
    }
    const leftNumber = Number.isFinite(left) ? left : -Infinity;
    const rightNumber = Number.isFinite(right) ? right : -Infinity;
    return (leftNumber - rightNumber) * multiplier;
  });
}

function renderTable(rows) {
  const sorted = sortRows(rows);
  const fieldMode = state.filters.field !== "all";
  $("registeredColumnHeader").textContent = fieldMode
    ? "推荐码注册（无领域维度）"
    : "推荐码注册";
  $("expertsColumnHeader").textContent = fieldMode
    ? `${state.filters.field}领域专家`
    : "渠道推荐专家";
  $("tableCount").textContent = `共 ${sorted.length} 个平台`;
  $("platformTableBody").innerHTML = sorted
    .map((row) => {
      const visibleFields = fieldMode
        ? row.fields.filter((field) => field.name === state.filters.field)
        : row.fields;
      const fields = visibleFields
        .slice(0, 3)
        .map(
          (field) =>
            `<span class="field-tag">${escapeHtml(field.name)} ${field.people}</span>`,
        )
        .join("");
      const remainingFields = Math.max(0, visibleFields.length - 3);
      const fieldSummary = remainingFields
        ? `${fields}<span class="field-more">另有${remainingFields}个领域</span>`
        : fields;
      return `<tr>
        <td><span class="platform-name">${escapeHtml(row.platform)}</span><br><span class="muted">${escapeHtml(
          row.referralCode || "无渠道码",
        )}</span></td>
        <td>${escapeHtml(row.fieldDirection || "—")}</td>
        <td class="numeric">${formatNumber(row.registered)}</td>
        <td class="numeric">${formatNumber(row.experts)}</td>
        <td class="numeric"><strong>${formatPercent(row.conversionRate)}</strong></td>
        <td><div class="grade-badges">${gradeBadges(row.grades)}</div></td>
        <td><div class="field-tags">${fieldSummary || '<span class="muted">暂无</span>'}</div></td>
        <td><button class="text-button detail-button" data-platform="${escapeHtml(
          row.platform,
        )}" type="button">查看</button></td>
      </tr>`;
    })
    .join("");

  document.querySelectorAll(".detail-button").forEach((button) => {
    button.addEventListener("click", () => showDetail(button.dataset.platform));
  });
}

function showDetail(platformName) {
  const row = derivedRows().find((item) => item.platform === platformName);
  if (!row) return;
  $("detailPanel").hidden = false;
  $("detailTitle").textContent =
    `${row.platform} · 领域与评分等级（按领域计次）`;
  const maxPeople = Math.max(...row.fields.map((field) => field.people), 1);
  $("fieldBreakdown").innerHTML = row.fields.length
    ? row.fields
        .map(
          (field) => `<div class="field-row">
            <span>${escapeHtml(field.name)}</span>
            <div class="field-track"><div class="field-fill" style="width:${
              (field.people / maxPeople) * 100
            }%"></div></div>
            <strong>${formatNumber(field.people)}人</strong>
            <span>${formatPercent(field.share)}</span>
          </div>`,
        )
        .join("")
    : '<div class="empty-state">暂无领域数据</div>';

  const gradeTotal = ["S", "A", "B", "C"].reduce(
    (sum, grade) => sum + (row.grades?.[grade] || 0),
    0,
  );
  $("gradeBreakdown").innerHTML = ["S", "A", "B", "C"]
    .map((grade) => {
      const count = row.grades?.[grade] || 0;
      return `<div class="grade-block">
        <strong>${grade}</strong>
        <div class="grade-track"><div class="grade-fill grade-fill-${grade.toLowerCase()}" style="width:${
          gradeTotal ? (count / gradeTotal) * 100 : 0
        }%"></div></div>
        <span>${formatNumber(count)}</span>
      </div>`;
    })
    .join("");
  $("detailPanel").scrollIntoView({ behavior: "smooth", block: "start" });
}

function render() {
  const rows = derivedRows();
  renderStatus();
  renderKpis(rows);
  renderTrend();
  renderRanking(rows);
  renderTable(rows);
}

function exportCsv() {
  const headers = [
    "平台",
    "平台方向",
    "推荐码",
    "推荐码注册",
    "渠道推荐专家",
    "转化率",
    "S等级领域计次",
    "A等级领域计次",
    "B等级领域计次",
    "C等级领域计次",
    "一级领域",
  ];
  const lines = derivedRows().map((row) => [
    row.platform,
    row.fieldDirection,
    row.referralCode,
    row.registered ?? "",
    row.experts ?? "",
    Number.isFinite(row.conversionRate) ? (row.conversionRate * 100).toFixed(2) + "%" : "",
    row.grades?.S || 0,
    row.grades?.A || 0,
    row.grades?.B || 0,
    row.grades?.C || 0,
    row.fields.map((field) => `${field.name}:${field.people}`).join("；"),
  ]);
  const csv = [headers, ...lines]
    .map((line) => line.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(","))
    .join("\r\n");
  const blob = new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `渠道转化率明细_${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

async function refreshData() {
  const button = $("refreshButton");
  button.disabled = true;
  button.textContent = "正在更新";
  try {
    const response = await fetch("/api/update", { method: "POST" });
    if (!response.ok) throw new Error(await response.text());
    for (let attempt = 0; attempt < 120; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      const status = await fetch("/api/status", { cache: "no-store" }).then((value) =>
        value.json(),
      );
      if (status.state !== "running") {
        await loadData();
        break;
      }
    }
  } catch (error) {
    alert(`更新失败：${error.message}`);
  } finally {
    button.disabled = false;
    button.textContent = "立即更新";
  }
}

function decodeBase64(value) {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function decryptDashboard(password) {
  const payload = await fetch("./data/dashboard.enc.json", {
    cache: "no-store",
  }).then((response) => {
    if (!response.ok) throw new Error("加密数据尚未生成");
    return response.json();
  });
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  const key = await crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: decodeBase64(payload.salt),
      iterations: payload.iterations,
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"],
  );
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: decodeBase64(payload.iv) },
    key,
    decodeBase64(payload.ciphertext),
  );
  return JSON.parse(new TextDecoder().decode(plaintext));
}

async function loadData(data = null) {
  state.data =
    data ||
    (await fetch(DATA_URL, { cache: "no-store" }).then((response) => {
      if (!response.ok) throw new Error("看板数据尚未生成");
      return response.json();
    }));
  if (STATUS_URL) {
    try {
      state.status = await fetch(STATUS_URL, { cache: "no-store" }).then((response) =>
        response.json(),
      );
    } catch {
      state.status = null;
    }
  } else {
    state.status = null;
  }
  populateFilters();
  render();
}

function bindEvents() {
  if (STATIC_MODE) {
    $("refreshButton").hidden = true;
    if ($("creatorFilter")) $("creatorFilter").closest("label").hidden = true;
  }
  [
    ["dateFilter", "date"],
    ["platformFilter", "platform"],
    ["fieldFilter", "field"],
    ["creatorFilter", "creator"],
  ].forEach(([elementId, key]) => {
    const element = $(elementId);
    if (!element || (STATIC_MODE && elementId === "creatorFilter")) return;
    element.addEventListener("change", (event) => {
      state.filters[key] = event.target.value;
      render();
    });
  });
  $("resetFilters").addEventListener("click", () => {
    state.filters = { date: "latest", platform: "all", field: "all", creator: "all" };
    ["dateFilter", "platformFilter", "fieldFilter", "creatorFilter"].forEach(
      (id) => {
        if ($(id)) $(id).value = "all";
      },
    );
    $("dateFilter").value = "latest";
    render();
  });
  $("exportCsv").addEventListener("click", exportCsv);
  if (!STATIC_MODE) $("refreshButton").addEventListener("click", refreshData);
  $("closeDetail").addEventListener("click", () => {
    $("detailPanel").hidden = true;
  });
  document.querySelectorAll("th[data-sort]").forEach((header) => {
    header.addEventListener("click", () => {
      const key = header.dataset.sort;
      if (state.sort.key === key) {
        state.sort.direction = state.sort.direction === "asc" ? "desc" : "asc";
      } else {
        state.sort = { key, direction: key === "platform" ? "asc" : "desc" };
      }
      renderTable(derivedRows());
    });
  });
}

bindEvents();
async function unlockProtectedDashboard(password) {
  const data = await decryptDashboard(password);
  await loadData(data);
  $("accessPassword").value = "";
  $("authGate").hidden = true;
  document.body.classList.remove("protected-locked");
}

async function setupProtectedMode() {
  document.body.classList.add("protected-locked");
  const rememberedPassword = localStorage.getItem(ACCESS_STORAGE_KEY);
  if (rememberedPassword) {
    try {
      await unlockProtectedDashboard(rememberedPassword);
      return;
    } catch {
      localStorage.removeItem(ACCESS_STORAGE_KEY);
    }
  }

  $("authGate").hidden = false;
  $("authForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = $("unlockButton");
    const error = $("authError");
    button.disabled = true;
    button.textContent = "正在验证";
    error.hidden = true;
    try {
      const password = $("accessPassword").value;
      await unlockProtectedDashboard(password);
      localStorage.setItem(ACCESS_STORAGE_KEY, password);
    } catch {
      error.textContent = "密码错误或数据加载失败，请重试。";
      error.hidden = false;
      $("accessPassword").select();
    } finally {
      button.disabled = false;
      button.textContent = "查看看板";
    }
  });
  $("accessPassword").focus();
}

if (PROTECTED_MODE) {
  setupProtectedMode();
} else {
  loadData().catch((error) => {
    $("statusBanner").hidden = false;
    $("statusBanner").classList.add("error");
    $("statusBanner").textContent = PUBLIC_MODE
      ? `加载失败：${error.message}。`
      : `加载失败：${error.message}。请运行“启动看板.cmd”。`;
  });
}
