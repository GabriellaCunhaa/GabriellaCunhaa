#!/usr/bin/env node
/**
 * Generates the "o código em números" cards of the profile README:
 *   assets/stats.svg      — general GitHub statistics
 *   assets/top-langs.svg  — most used languages (by code size)
 *   assets/activity.svg   — contributions over the last 31 days
 *
 * The cards are self-hosted on purpose: the public github-readme-stats and
 * github-readme-activity-graph instances on Vercel are frequently down (503),
 * which left broken images on the profile.
 *
 * Usage:
 *   GITHUB_TOKEN=... node scripts/generate-stats.mjs            # real data
 *   node scripts/generate-stats.mjs --mock                      # sample data (preview)
 */
import { writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const USERNAME = process.env.GH_USERNAME || "GabriellaCunhaa";
const DISPLAY_NAME = "Gabriella Swarttz";
const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "assets");

const theme = {
  bg: "#0D0B14",
  border: "#4B0082",
  title: "#D4AF37",
  text: "#E6E6E6",
  muted: "#9A93AD",
  icon: "#B57BFF",
  line: "#8A2BE2",
  point: "#D4AF37",
  area: "#4B0082",
  grid: "#2A2340",
  radius: 16,
  font: "'Segoe UI', Ubuntu, 'Helvetica Neue', Arial, sans-serif",
};

/* ------------------------------------------------------------------ data */

async function graphql(query, variables) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GITHUB_TOKEN is not set");
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "profile-stats-generator",
    },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) {
    throw new Error(`GraphQL error: ${JSON.stringify(json.errors || json)}`);
  }
  return json.data;
}

async function fetchData() {
  const now = new Date();
  const from = new Date(now);
  from.setUTCDate(from.getUTCDate() - 30);
  from.setUTCHours(0, 0, 0, 0);

  const base = await graphql(
    `query ($login: String!, $from: DateTime!, $to: DateTime!) {
      user(login: $login) {
        year: contributionsCollection {
          totalCommitContributions
          restrictedContributionsCount
          contributionCalendar { totalContributions }
        }
        month: contributionsCollection(from: $from, to: $to) {
          contributionCalendar {
            weeks { contributionDays { date contributionCount } }
          }
        }
        pullRequests { totalCount }
        issues { totalCount }
        repositoriesContributedTo(
          first: 1
          contributionTypes: [COMMIT, ISSUE, PULL_REQUEST, REPOSITORY]
        ) { totalCount }
      }
    }`,
    { login: USERNAME, from: from.toISOString(), to: now.toISOString() },
  );

  const repos = [];
  let cursor = null;
  do {
    const page = await graphql(
      `query ($login: String!, $cursor: String) {
        user(login: $login) {
          repositories(
            first: 100
            after: $cursor
            ownerAffiliations: OWNER
            privacy: PUBLIC
            isFork: false
          ) {
            pageInfo { hasNextPage endCursor }
            nodes {
              stargazerCount
              languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
                edges { size node { name color } }
              }
            }
          }
        }
      }`,
      { login: USERNAME, cursor },
    );
    const conn = page.user.repositories;
    repos.push(...conn.nodes);
    cursor = conn.pageInfo.hasNextPage ? conn.pageInfo.endCursor : null;
  } while (cursor);

  const langs = new Map();
  for (const repo of repos) {
    for (const { size, node } of repo.languages.edges) {
      const cur = langs.get(node.name) || { name: node.name, color: node.color || theme.muted, size: 0 };
      cur.size += size;
      langs.set(node.name, cur);
    }
  }

  const u = base.user;
  const days = u.month.contributionCalendar.weeks
    .flatMap((w) => w.contributionDays)
    .slice(-31);

  return {
    stars: repos.reduce((sum, r) => sum + r.stargazerCount, 0),
    commits: u.year.totalCommitContributions,
    prs: u.pullRequests.totalCount,
    issues: u.issues.totalCount,
    contributedTo: u.repositoriesContributedTo.totalCount,
    yearTotal: u.year.contributionCalendar.totalContributions + u.year.restrictedContributionsCount,
    langs: [...langs.values()].sort((a, b) => b.size - a.size),
    days,
  };
}

function mockData() {
  const days = [];
  const today = new Date();
  for (let i = 30; i >= 0; i--) {
    const d = new Date(today);
    d.setUTCDate(d.getUTCDate() - i);
    days.push({ date: d.toISOString().slice(0, 10), contributionCount: Math.round(Math.abs(Math.sin(i / 3)) * 9 + (i % 4)) });
  }
  return {
    stars: 12, commits: 348, prs: 41, issues: 7, contributedTo: 5, yearTotal: 512,
    langs: [
      { name: "JavaScript", color: "#f1e05a", size: 52000 },
      { name: "HTML", color: "#e34c26", size: 31000 },
      { name: "CSS", color: "#663399", size: 22000 },
      { name: "Python", color: "#3572A5", size: 9000 },
      { name: "TypeScript", color: "#3178c6", size: 6000 },
      { name: "Shell", color: "#89e051", size: 900 },
      { name: "Other", color: "#888", size: 300 },
    ],
    days,
  };
}

/* ----------------------------------------------------------- rendering */

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);

const fmt = (n) => new Intl.NumberFormat("pt-BR").format(n);

function frame(width, height, title, body, label) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">
  <title>${esc(label)}</title>
  <style>
    .title { font: 600 18px ${theme.font}; fill: ${theme.title}; }
    .label { font: 400 14px ${theme.font}; fill: ${theme.text}; }
    .value { font: 700 14px ${theme.font}; fill: ${theme.text}; }
    .small { font: 400 12px ${theme.font}; fill: ${theme.muted}; }
    .big   { font: 700 26px ${theme.font}; fill: ${theme.title}; }
  </style>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="${theme.radius}" fill="${theme.bg}" stroke="${theme.border}"/>
  <text x="25" y="38" class="title">${esc(title)}</text>
${body}
</svg>
`;
}

const ICONS = {
  star: "M8 .25a.75.75 0 01.673.418l1.882 3.815 4.21.612a.75.75 0 01.416 1.279l-3.046 2.97.719 4.192a.75.75 0 01-1.088.791L8 12.347l-3.766 1.98a.75.75 0 01-1.088-.79l.72-4.194L.818 6.374a.75.75 0 01.416-1.28l4.21-.611L7.327.668A.75.75 0 018 .25zm0 2.445L6.615 5.5a.75.75 0 01-.564.41l-3.097.45 2.24 2.184a.75.75 0 01.216.664l-.528 3.084 2.769-1.456a.75.75 0 01.698 0l2.77 1.456-.53-3.084a.75.75 0 01.216-.664l2.24-2.183-3.096-.45a.75.75 0 01-.564-.41L8 2.694v.001z",
  commit: "M1.643 3.143L.427 1.927A.25.25 0 000 2.104V5.75c0 .138.112.25.25.25h3.646a.25.25 0 00.177-.427L2.715 4.215a6.5 6.5 0 11-1.18 4.458.75.75 0 10-1.493.154 8.001 8.001 0 101.6-5.684zM7.75 4a.75.75 0 01.75.75v2.992l2.028.812a.75.75 0 01-.557 1.392l-2.5-1A.75.75 0 017 8.25v-3.5A.75.75 0 017.75 4z",
  pr: "M7.177 3.073L9.573.677A.25.25 0 0110 .854v4.792a.25.25 0 01-.427.177L7.177 3.427a.25.25 0 010-.354zM3.75 2.5a.75.75 0 100 1.5.75.75 0 000-1.5zm-2.25.75a2.25 2.25 0 113 2.122v5.256a2.251 2.251 0 11-1.5 0V5.372A2.25 2.25 0 011.5 3.25zM11 2.5h-1V4h1a1 1 0 011 1v5.628a2.251 2.251 0 101.5 0V5A2.5 2.5 0 0011 2.5zm1 10.25a.75.75 0 111.5 0 .75.75 0 01-1.5 0zM3.75 12a.75.75 0 100 1.5.75.75 0 000-1.5z",
  issue: "M8 9.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM8 0a8 8 0 100 16A8 8 0 008 0zM1.5 8a6.5 6.5 0 1113 0 6.5 6.5 0 01-13 0z",
  repo: "M2 2.5A2.5 2.5 0 014.5 0h8.75a.75.75 0 01.75.75v12.5a.75.75 0 01-.75.75h-2.5a.75.75 0 110-1.5h1.75v-2h-8a1 1 0 00-.714 1.7.75.75 0 01-1.072 1.05A2.495 2.495 0 012 11.5v-9zm10.5-1V9h-8c-.356 0-.694.074-1 .208V2.5a1 1 0 011-1h8zM5 12.25v3.25a.25.25 0 00.4.2l1.45-1.087a.25.25 0 01.3 0L8.6 15.7a.25.25 0 00.4-.2v-3.25a.25.25 0 00-.25-.25h-3.5a.25.25 0 00-.25.25z",
};

function renderStats(d) {
  const year = new Date().getUTCFullYear();
  const rows = [
    ["star", "Estrelas recebidas", d.stars],
    ["commit", "Commits (últimos 12 meses)", d.commits],
    ["pr", "Pull requests", d.prs],
    ["issue", "Issues", d.issues],
    ["repo", "Contribuiu em (repositórios)", d.contributedTo],
  ];
  const list = rows
    .map(([icon, label, value], i) => {
      const y = 72 + i * 25;
      return `  <g transform="translate(25, ${y})">
    <path transform="translate(0, -12)" fill="${theme.icon}" d="${ICONS[icon]}"/>
    <text x="26" y="0" class="label">${esc(label)}:</text>
    <text x="250" y="0" class="value">${fmt(value)}</text>
  </g>`;
    })
    .join("\n");

  // ring with the yearly contributions
  const cx = 375, cy = 110, r = 44;
  const ring = `  <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${theme.grid}" stroke-width="9"/>
  <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${theme.line}" stroke-width="3"/>
  <text x="${cx}" y="${cy + 6}" text-anchor="middle" class="big">${fmt(d.yearTotal)}</text>
  <text x="${cx}" y="${cy + r + 26}" text-anchor="middle" class="small">contribuições no ano</text>`;

  return frame(
    460, 195,
    `${DISPLAY_NAME} no GitHub`,
    `${list}\n${ring}`,
    `Estatísticas do GitHub de ${DISPLAY_NAME} (${year})`,
  );
}

function renderLangs(d) {
  const top = d.langs.slice(0, 6);
  const total = top.reduce((s, l) => s + l.size, 0) || 1;
  const barX = 25, barY = 58, barW = 250, barH = 8;

  let x = barX;
  const segments = top
    .map((l) => {
      const w = (l.size / total) * barW;
      const seg = `<rect x="${x.toFixed(2)}" y="${barY}" width="${w.toFixed(2)}" height="${barH}" fill="${l.color}"/>`;
      x += w;
      return seg;
    })
    .join("");

  const items = top
    .map((l, i) => {
      const col = i % 2, row = Math.floor(i / 2);
      const ix = 25 + col * 130, iy = 98 + row * 30;
      const pct = ((l.size / total) * 100).toFixed(1).replace(".", ",");
      return `  <g transform="translate(${ix}, ${iy})">
    <circle cx="5" cy="-5" r="5" fill="${l.color}"/>
    <text x="16" y="0" class="label">${esc(l.name)} <tspan class="small">${pct}%</tspan></text>
  </g>`;
    })
    .join("\n");

  const body = `  <clipPath id="bar"><rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="4"/></clipPath>
  <g clip-path="url(#bar)">${segments}</g>
${items}`;
  return frame(300, 195, "Linguagens mais usadas", body, "Linguagens mais usadas nos repositórios públicos");
}

function renderActivity(d) {
  const W = 1000, H = 300;
  const left = 60, right = 30, top = 70, bottom = 50;
  const plotW = W - left - right, plotH = H - top - bottom;
  const counts = d.days.map((x) => x.contributionCount);
  const max = Math.max(4, ...counts);
  const step = Math.ceil(max / 4);
  const yMax = step * 4;

  const px = (i) => left + (d.days.length === 1 ? 0 : (i / (d.days.length - 1)) * plotW);
  const py = (v) => top + plotH - (v / yMax) * plotH;

  const grid = [0, 1, 2, 3, 4]
    .map((k) => {
      const v = k * step, y = py(v).toFixed(1);
      return `  <line x1="${left}" y1="${y}" x2="${W - right}" y2="${y}" stroke="${theme.grid}" stroke-dasharray="${k === 0 ? "0" : "4 4"}"/>
  <text x="${left - 12}" y="${(+y + 4).toFixed(1)}" text-anchor="end" class="small">${v}</text>`;
    })
    .join("\n");

  const pts = d.days.map((day, i) => [px(i), py(day.contributionCount)]);
  // smooth curve (Catmull-Rom -> cubic Bézier), clamped so it never dips below zero
  const floor = py(0);
  let path = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, Math.min(floor, p1[1] + (p2[1] - p0[1]) / 6)];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, Math.min(floor, p2[1] - (p3[1] - p1[1]) / 6)];
    path += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  const area = `${path} L${pts.at(-1)[0].toFixed(1)},${floor.toFixed(1)} L${pts[0][0].toFixed(1)},${floor.toFixed(1)} Z`;

  const dots = pts
    .map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" fill="${theme.point}" stroke="${theme.bg}" stroke-width="1.5"/>`)
    .join("");

  const labels = d.days
    .map((day, i) => (i % 3 === 0 || i === d.days.length - 1)
      ? `<text x="${px(i).toFixed(1)}" y="${H - bottom + 22}" text-anchor="middle" class="small">${day.date.slice(8, 10)}/${day.date.slice(5, 7)}</text>`
      : "")
    .join("");

  const total = counts.reduce((a, b) => a + b, 0);
  const body = `  <defs>
    <linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${theme.area}" stop-opacity="0.85"/>
      <stop offset="1" stop-color="${theme.area}" stop-opacity="0.05"/>
    </linearGradient>
  </defs>
  <text x="${W - 25}" y="38" text-anchor="end" class="small">${fmt(total)} contribuições no período</text>
${grid}
  <path d="${area}" fill="url(#fill)"/>
  <path d="${path}" fill="none" stroke="${theme.line}" stroke-width="3" stroke-linejoin="round"/>
  ${dots}
  ${labels}`;
  return frame(W, H, "Contribuições nos últimos 31 dias", body, "Gráfico de contribuições nos últimos 31 dias");
}

/* ---------------------------------------------------------------- main */

const data = process.argv.includes("--mock") ? mockData() : await fetchData();
await mkdir(OUT_DIR, { recursive: true });
await Promise.all([
  writeFile(join(OUT_DIR, "stats.svg"), renderStats(data)),
  writeFile(join(OUT_DIR, "top-langs.svg"), renderLangs(data)),
  writeFile(join(OUT_DIR, "activity.svg"), renderActivity(data)),
]);
console.log("Cards updated:", { ...data, langs: data.langs.slice(0, 6).map((l) => l.name), days: data.days.length });
