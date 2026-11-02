/* js/app.js — Shared utilities */
"use strict";

// ——— DATE IN TOPBAR ———
(function () {
  const el = document.getElementById("topbar-date");
  if (el) {
    el.textContent = new Date().toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  }
})();

// ——— SIDEBAR TOGGLE ———
function toggleSidebar() {
  document.getElementById("sidebar").classList.toggle("open");
}

// ——— TOAST ———
function showToast(msg, type = "success") {
  const t = document.createElement("div");
  t.className = "toast" + (type === "error" ? " error" : "");
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3200);
}

function iconSvg(name) {
  const paths = {
    box: '<path d="m21 8-9-5-9 5 9 5 9-5Z"/><path d="m3 8 9 5 9-5"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
  };
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.box}</svg>`;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function safeImageSource(value) {
  if (typeof value !== "string") return "";
  if (/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(value)) return value;
  try {
    const url = new URL(value, window.location.href);
    return url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}

// ——— ITEM CARD BUILDER ———
function buildItemCard(item, onclick) {
  const ch = calcChange(item.purchaseCost, item.presentValue);
  const card = document.createElement("div");
  card.className = "item-card";
  card.onclick = onclick;
  card.setAttribute("role", "button");
  card.tabIndex = 0;
  card.setAttribute("aria-label", `View ${item.name}`);
  card.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onclick?.();
    }
  });

  const imgWrap = document.createElement("div");
  imgWrap.className = "item-card-img" + (item.image ? "" : " placeholder-img");

  const imageSource = safeImageSource(item.image);
  if (imageSource) {
    const img = document.createElement("img");
    img.src = imageSource;
    img.alt = item.name;
    imgWrap.appendChild(img);
  } else {
    imgWrap.innerHTML = iconSvg("box");
  }

  const body = document.createElement("div");
  body.className = "item-card-body";

  const dirColor =
    ch.dir === "up"
      ? "var(--accent)"
      : ch.dir === "down"
        ? "var(--accent-pink)"
        : "var(--text3)";
  const dirIcon = ch.dir === "up" ? "↑" : ch.dir === "down" ? "↓" : "→";

  const category = document.createElement("div");
  category.className = "item-cat-badge";
  category.textContent = item.category || "Uncategorized";
  const name = document.createElement("div");
  name.className = "item-card-name";
  name.textContent = item.name;
  const value = document.createElement("div");
  value.className = "item-card-value";
  value.textContent = fmtCurrency(item.presentValue);
  const cost = document.createElement("div");
  cost.className = "item-card-cost";
  cost.textContent = fmtCurrency(item.purchaseCost);
  const change = document.createElement("div");
  change.className = "item-card-change";
  change.style.color = dirColor;
  change.textContent = `${dirIcon} ${ch.pct}%`;
  body.append(category, name, value, cost, change);

  card.appendChild(imgWrap);
  card.appendChild(body);
  return card;
}

if (typeof window.Chart === "undefined") {
  function LocalChart(canvas, config) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    const width = 680;
    const height = 260;
    const labels = config.data.labels || [];
    const datasets = config.data.datasets || [];
    const type = config.type;
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", canvas.getAttribute("aria-label") || "Inventory chart");
    if (canvas.id) svg.id = canvas.id;
    svg.classList.add("local-chart");

    function node(tag, attrs, text) {
      const element = document.createElementNS(ns, tag);
      Object.entries(attrs || {}).forEach(([key, value]) => element.setAttribute(key, value));
      if (text) element.textContent = text;
      return element;
    }

    svg.appendChild(node("title", {}, svg.getAttribute("aria-label")));
    if (type === "doughnut") {
      const data = (datasets[0]?.data || []).map((value) => Math.max(0, Number(value) || 0));
      const total = data.reduce((sum, value) => sum + value, 0) || 1;
      const radius = 78;
      const circumference = 2 * Math.PI * radius;
      let offset = 0;
      data.forEach((value, index) => {
        const segment = (value / total) * circumference;
        const color = datasets[0]?.backgroundColor?.[index] || CHART_COLORS[index % CHART_COLORS.length];
        svg.appendChild(node("circle", {
          cx: 250, cy: 115, r: radius, fill: "none", stroke: color, "stroke-width": 34,
          "stroke-dasharray": `${segment} ${circumference - segment}`,
          "stroke-dashoffset": -offset, transform: "rotate(-90 250 115)",
        }));
        offset += segment;
        const y = 36 + index * 26;
        svg.appendChild(node("circle", { cx: 430, cy: y - 4, r: 5, fill: color }));
        svg.appendChild(node("text", { x: 444, y, fill: "currentColor", "font-size": 12 }, labels[index] || ""));
      });
    } else {
      const horizontal = config.options?.indexAxis === "y";
      const plot = { left: horizontal ? 145 : 48, top: 22, width: horizontal ? 490 : 610, height: 190 };
      const values = datasets.flatMap((dataset) => dataset.data || []).map((value) => Number(value) || 0);
      const max = Math.max(1, ...values.map(Math.abs));
      [0, 0.5, 1].forEach((fraction) => {
        const y = plot.top + plot.height * fraction;
        svg.appendChild(node("line", { x1: plot.left, y1: y, x2: plot.left + plot.width, y2: y, stroke: "var(--border)", "stroke-width": 1 }));
      });
      if (type === "line") {
        datasets.forEach((dataset, index) => {
          const points = (dataset.data || []).map((value, pointIndex) => {
            const x = plot.left + (labels.length < 2 ? plot.width / 2 : (pointIndex / (labels.length - 1)) * plot.width);
            const y = plot.top + plot.height - ((Number(value) || 0) / max) * plot.height;
            return `${x},${y}`;
          });
          svg.appendChild(node("polyline", { points: points.join(" "), fill: "none", stroke: dataset.borderColor || CHART_COLORS[index], "stroke-width": 3 }));
        });
      } else {
        const groupSize = (horizontal ? plot.height : plot.width) / Math.max(labels.length, 1);
        labels.forEach((label, index) => {
          datasets.forEach((dataset, datasetIndex) => {
            const value = Number(dataset.data?.[index]) || 0;
            const color = Array.isArray(dataset.backgroundColor)
              ? dataset.backgroundColor[index % dataset.backgroundColor.length]
              : dataset.backgroundColor || CHART_COLORS[datasetIndex % CHART_COLORS.length];
            if (horizontal) {
              const barHeight = Math.max(3, groupSize * 0.62 / Math.max(datasets.length, 1));
              const y = plot.top + index * groupSize + datasetIndex * barHeight;
              svg.appendChild(node("rect", { x: plot.left, y, width: Math.max(0, (value / max) * plot.width), height: barHeight - 2, rx: 3, fill: color }));
              if (datasetIndex === 0) svg.appendChild(node("text", { x: 4, y: plot.top + (index + 0.62) * groupSize, fill: "currentColor", "font-size": 10 }, String(label).slice(0, 22)));
            } else {
              const barWidth = Math.max(2, groupSize * 0.68 / Math.max(datasets.length, 1));
              const barHeight = Math.max(0, (value / max) * plot.height);
              const x = plot.left + index * groupSize + groupSize * 0.16 + datasetIndex * barWidth;
              svg.appendChild(node("rect", { x, y: plot.top + plot.height - barHeight, width: barWidth - 2, height: barHeight, rx: 3, fill: color }));
            }
          });
          if (!horizontal) {
            const x = plot.left + (index + 0.5) * groupSize;
            svg.appendChild(node("text", { x, y: plot.top + plot.height + 20, fill: "currentColor", "font-size": 10, "text-anchor": "middle" }, String(label).slice(0, 16)));
          }
        });
      }
    }
    canvas.replaceWith(svg);
  }
  LocalChart.defaults = { color: "currentColor", borderColor: "var(--border)", font: {} };
  window.Chart = LocalChart;
}

// ——— CHART DEFAULTS ———
if (typeof Chart !== "undefined") {
  Chart.defaults.color = "#9da0a8";
  Chart.defaults.borderColor = "#2a2d32";
  Chart.defaults.font.family = "'DM Mono', monospace";
  Chart.defaults.font.size = 11;
}

const CHART_COLORS = [
  "#c8f060",
  "#60c8f0",
  "#f0c860",
  "#f06090",
  "#a78bfa",
  "#34d399",
  "#fb923c",
  "#e879f9",
];

const AUTH_TOKEN_KEY = "otarafiles_token";
const AUTH_USER_KEY = "otarafiles_user";
const AUTH_API_BASE =
  window.OTARAFILES_API_BASE ||
  (location.hostname === "localhost" && location.port === "8000"
    ? "http://localhost:4000/api"
    : "/api");

async function ensureAuthenticated() {
  const token = localStorage.getItem(AUTH_TOKEN_KEY);
  if (!token) {
    window.location.replace("./auth.html");
    return false;
  }
  if (token.startsWith("local-")) return true;

  try {
    const res = await fetch(`${AUTH_API_BASE}/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      localStorage.removeItem(AUTH_TOKEN_KEY);
      localStorage.removeItem(AUTH_USER_KEY);
      window.location.replace("./auth.html");
      return false;
    }
    return true;
  } catch {
    return true;
  }
}

function attachGlobalInteractions() {
  const toggle = document.querySelector(".sidebar-toggle");
  const sidebar = document.getElementById("sidebar");
  const notifBtn = document.querySelector(".notif-btn");
  const topbarRight = document.querySelector(".topbar-right");

  if (toggle) {
    toggle.addEventListener("click", (event) => {
      event.preventDefault();
      toggleSidebar();
    });
  }

  if (notifBtn) {
    notifBtn.addEventListener("click", () => {
      showToast("You’re all caught up.");
    });
  }

  if (topbarRight && !document.getElementById("sync-status")) {
    const syncStatus = document.createElement("span");
    syncStatus.id = "sync-status";
    syncStatus.className = "sync-status";
    syncStatus.dataset.state = navigator.onLine ? "local" : "offline";
    syncStatus.textContent = navigator.onLine ? "Local-only workspace" : "Offline · saved on this device";
    syncStatus.setAttribute("role", "status");
    syncStatus.setAttribute("aria-live", "polite");
    topbarRight.prepend(syncStatus);
  }

  if (topbarRight && !document.getElementById("theme-toggle")) {
    const themeButton = document.createElement("button");
    themeButton.type = "button";
    themeButton.id = "theme-toggle";
    themeButton.className = "theme-toggle";
    themeButton.setAttribute("aria-label", "Change color theme");
    const themes = ["auto", "light", "dark"];
    const current = localStorage.getItem("otarafiles_theme") || "auto";
    document.documentElement.dataset.theme = current;
    themeButton.textContent = `Theme: ${current}`;
    themeButton.addEventListener("click", () => {
      const next = themes[(themes.indexOf(document.documentElement.dataset.theme) + 1) % themes.length];
      document.documentElement.dataset.theme = next;
      localStorage.setItem("otarafiles_theme", next);
      themeButton.textContent = `Theme: ${next}`;
    });
    topbarRight.prepend(themeButton);
  }

  document.querySelectorAll(".nav-item").forEach((item) => {
    item.addEventListener("click", () => {
      if (window.innerWidth < 900 && sidebar) {
        sidebar.classList.remove("open");
      }
    });
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && typeof window.closeModal === "function") {
      window.closeModal();
    }
  });

  const footer = document.querySelector(".sidebar-footer-info");
  if (footer && !footer.querySelector(".logout-btn")) {
    const logoutBtn = document.createElement("button");
    logoutBtn.type = "button";
    logoutBtn.className = "btn-outline logout-btn";
    logoutBtn.textContent = "Logout";
    logoutBtn.addEventListener("click", async () => {
      const token = localStorage.getItem(AUTH_TOKEN_KEY);
      if (token && !token.startsWith("local-")) {
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 3000);
        try {
          const response = await fetch(`${AUTH_API_BASE}/auth/logout`, {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          });
          if (!response.ok) console.warn("Server session could not be revoked.");
        } catch (error) {
          console.warn("Server session could not be revoked.", error);
        } finally {
          window.clearTimeout(timeout);
        }
      }
      localStorage.removeItem(AUTH_TOKEN_KEY);
      localStorage.removeItem(AUTH_USER_KEY);
      window.location.replace("./auth.html");
    });
    footer.appendChild(logoutBtn);
  }

  const pageFooter = document.querySelector(".page-footer");
  if (pageFooter && !pageFooter.querySelector(".support-links")) {
    const support = document.createElement("div");
    support.className = "support-links";
    const email = document.createElement("a");
    email.href = "mailto:skypro1@atomicmail.io";
    email.textContent = "skypro1@atomicmail.io";
    const phone = document.createElement("a");
    phone.href = "tel:+254705995775";
    phone.textContent = "+254 705 995 775";
    support.append(email, phone);
    pageFooter.appendChild(support);
  }

  const userName = document.querySelector(".user-name");
  const userRole = document.querySelector(".user-role");
  const dashboardUserName = document.getElementById("dashboard-user-name");
  const reportAccountName = document.getElementById("report-account-name");
  const userAvatar = document.querySelector(".user-avatar");
  document.querySelectorAll(".current-year").forEach((year) => {
    year.textContent = String(new Date().getFullYear());
  });
  if (userName || userRole || dashboardUserName || userAvatar) {
    const savedUser = localStorage.getItem(AUTH_USER_KEY);
    if (savedUser) {
      try {
        const parsed = JSON.parse(savedUser);
        if (parsed?.name) {
          if (userName) userName.textContent = parsed.name;
          if (dashboardUserName) dashboardUserName.textContent = parsed.name;
          if (reportAccountName) reportAccountName.textContent = parsed.name;
          if (userAvatar) {
            userAvatar.textContent = parsed.name.trim().split(/\s+/).slice(0, 2)
              .map((part) => part[0]?.toUpperCase() || "").join("");
          }
          if (userRole) {
            const role = parsed?.role || "Member";
            userRole.textContent = role.charAt(0).toUpperCase() + role.slice(1);
          }
        }
      } catch (error) {
        console.error("Saved account profile could not be read.", error);
      }
    }
  }
}

if (window.location.pathname.endsWith("auth.html")) {
  const token = localStorage.getItem(AUTH_TOKEN_KEY);
  if (token) window.location.replace("./index.html");
} else {
  ensureAuthenticated();
}

window.addEventListener("DOMContentLoaded", () => {
  attachGlobalInteractions();
  if (typeof window.dbSyncFromApi === "function") {
    window.dbSyncFromApi();
  }
  if (navigator.serviceWorker) {
    navigator.serviceWorker.addEventListener("message", (event) => {
      if (event.data?.type === "otarafiles:sync-requested") {
        void window.dbSyncFromApi?.();
      }
    });
  }
});

window.addEventListener("online", () => {
  if (typeof window.startRealtimeSync === "function") {
    void window.startRealtimeSync();
  }
});

// ——— PWA / MOBILE INSTALL SUPPORT ———
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch((error) => {
      console.error("Service worker registration failed.", error);
      showToast("Offline app shell could not be installed.", "error");
    });
  });
}
