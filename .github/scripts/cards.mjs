// Generates self-hosted profile cards (no third-party stats servers):
//   dist/stats.svg     — key numbers + top languages
//   dist/activity.svg  — contributions over the last 60 days
// Runs in GitHub Actions with the built-in GITHUB_TOKEN. Usage: node cards.mjs <user> [mock.json]
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';

const [user = 'vallomar', mock] = process.argv.slice(2);
const GOLD = '#e9c46a', BG = '#0d1117', TEXT = '#c9d1d9', MUTED = '#8b949e', LINE = '#30363d';

// Repos whose code is mostly third-party (e.g. a WordPress install) are left out of the language stats.
const EXCLUDE = new Set((process.env.EXCLUDE_REPOS || 'wordpress,l2-proje-web,web').split(',').map((s) => s.trim().toLowerCase()));
// With a PROFILE_TOKEN secret (read-only access to your repos) the cards also count private repositories.
const TOKEN = process.env.PROFILE_TOKEN || process.env.GITHUB_TOKEN;
const PRIVACY = process.env.PROFILE_TOKEN ? '' : 'privacy:PUBLIC, ';

const QUERY = `query($login:String!){ user(login:$login){
  followers{totalCount}
  pullRequests{totalCount}
  issues{totalCount}
  repositories(ownerAffiliations:OWNER, ${PRIVACY}isFork:false, first:100, orderBy:{field:STARGAZERS,direction:DESC}){
    totalCount
    nodes{ name isPrivate stargazerCount languages(first:8, orderBy:{field:SIZE,direction:DESC}){ edges{ size node{ name color } } } }
  }
  contributionsCollection{
    totalCommitContributions restrictedContributionsCount
    contributionCalendar{ totalContributions weeks{ contributionDays{ date contributionCount } } }
  }
}}`;

async function load() {
  if (mock) return JSON.parse(readFileSync(mock, 'utf8'));
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${TOKEN}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-cards' },
    body: JSON.stringify({ query: QUERY, variables: { login: user } }),
  });
  const json = await res.json();
  if (json.errors) throw new Error(JSON.stringify(json.errors));
  return json.data.user;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (n) => n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : String(n);
const FONT = `font-family="'Segoe UI',Ubuntu,'Helvetica Neue',Arial,sans-serif"`;

function statsCard(u) {
  const repos = u.repositories.nodes;
  const langRepos = repos.filter((r) => !EXCLUDE.has(r.name.toLowerCase()));
  const stars = repos.filter((r) => !r.isPrivate).reduce((a, r) => a + r.stargazerCount, 0);
  const cc = u.contributionsCollection;
  const items = [
    ['★', 'Stars earned', stars],
    ['⎇', 'Commits (last year)', cc.totalCommitContributions + cc.restrictedContributionsCount],
    ['⇄', 'Pull requests', u.pullRequests.totalCount],
    ['◎', 'Issues', u.issues.totalCount],
    ['▣', process.env.PROFILE_TOKEN ? 'Repositories' : 'Public repos', u.repositories.totalCount],
    ['♥', 'Followers', u.followers.totalCount],
  ];
  // languages by total bytes
  // Programming languages only: markup/docs (HTML, CSS, TeX…) are not counted,
  // and Jupyter notebooks are counted as the Python they contain.
  const MARKUP = new Set(['HTML', 'CSS', 'SCSS', 'Sass', 'Less', 'TeX', 'Markdown', 'Roff', 'Makefile', 'Procfile']);
  const ALIAS = { 'Jupyter Notebook': 'Python' };
  const COLORS = { Python: '#3572A5' };
  const langs = new Map();
  for (const r of langRepos) for (const e of r.languages.edges) {
    if (MARKUP.has(e.node.name)) continue;
    const name = ALIAS[e.node.name] || e.node.name;
    const cur = langs.get(name) || { size: 0, color: COLORS[name] || e.node.color || MUTED };
    cur.size += e.size; langs.set(name, cur);
  }
  const top = [...langs.entries()].sort((a, b) => b[1].size - a[1].size).slice(0, 6);
  const total = top.reduce((a, [, v]) => a + v.size, 0) || 1;

  const W = 840, H = 230;
  let x = 30, bar = '';
  for (const [, v] of top) { const w = (v.size / total) * 380; bar += `<rect x="${x.toFixed(1)}" y="0" width="${Math.max(w, 1).toFixed(1)}" height="10" fill="${v.color}"/>`; x += w; }
  const legend = top.map(([name, v], i) => {
    const lx = 30 + (i % 2) * 195, ly = 135 + Math.floor(i / 2) * 26;
    return `<circle cx="${lx + 5}" cy="${ly - 4}" r="5" fill="${v.color}"/><text x="${lx + 16}" y="${ly}" fill="${TEXT}" font-size="14">${esc(name)} <tspan fill="${MUTED}">${((v.size / total) * 100).toFixed(1)}%</tspan></text>`;
  }).join('');
  const stats = items.map(([icon, label, val], i) => {
    const sx = 470 + (i % 2) * 185, sy = 70 + Math.floor(i / 2) * 52;
    return `<text x="${sx}" y="${sy}" fill="${GOLD}" font-size="13">${icon} ${esc(label)}</text><text x="${sx}" y="${sy + 26}" fill="#ffffff" font-size="24" font-weight="700">${fmt(val)}</text>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ${FONT}>
<rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="14" fill="${BG}" stroke="${LINE}"/>
<text x="30" y="42" fill="${GOLD}" font-size="18" font-weight="700">${process.env.PROFILE_TOKEN ? 'Programming languages · all repos' : 'Programming languages'}</text>
<text x="470" y="42" fill="${GOLD}" font-size="18" font-weight="700">GitHub stats</text>
<line x1="440" y1="30" x2="440" y2="${H - 30}" stroke="${LINE}"/>
<g transform="translate(0 70)"><clipPath id="c"><rect x="30" y="0" width="380" height="10" rx="5"/></clipPath><g clip-path="url(#c)">${bar}</g></g>
${legend}${stats}
</svg>`;
}

function activityCard(u) {
  const days = u.contributionsCollection.contributionCalendar.weeks.flatMap((w) => w.contributionDays).slice(-60);
  const W = 840, H = 260, L = 50, R = 20, T = 60, B = 40;
  const max = Math.max(4, ...days.map((d) => d.contributionCount));
  const px = (i) => L + (i / (days.length - 1)) * (W - L - R);
  const py = (v) => T + (1 - v / max) * (H - T - B);
  const pts = days.map((d, i) => [px(i), py(d.contributionCount)]);
  const line = pts.map(([a, b], i) => `${i ? 'L' : 'M'}${a.toFixed(1)} ${b.toFixed(1)}`).join('');
  const area = `${line}L${px(days.length - 1).toFixed(1)} ${H - B}L${L} ${H - B}Z`;
  const grid = [0, .25, .5, .75, 1].map((f) => { const y = T + f * (H - T - B); return `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" stroke="${LINE}" stroke-dasharray="3 5"/><text x="${L - 10}" y="${y + 4}" fill="${MUTED}" font-size="11" text-anchor="end">${Math.round(max * (1 - f))}</text>`; }).join('');
  const labels = days.map((d, i) => i % 10 === 0 || i === days.length - 1
    ? `<text x="${px(i)}" y="${H - 16}" fill="${MUTED}" font-size="11" text-anchor="middle">${d.date.slice(5)}</text>` : '').join('');
  const dots = pts.map(([a, b], i) => days[i].contributionCount ? `<circle cx="${a.toFixed(1)}" cy="${b.toFixed(1)}" r="2.6" fill="#fff"/>` : '').join('');
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  len = Math.ceil(len) + 10;
  const total = days.reduce((a, d) => a + d.contributionCount, 0);
  const active = days.filter((d) => d.contributionCount).length;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ${FONT}>
<defs><linearGradient id="a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${GOLD}" stop-opacity=".45"/><stop offset="1" stop-color="${GOLD}" stop-opacity="0"/></linearGradient>
<style>.l{stroke-dasharray:${len};stroke-dashoffset:${len};animation:d 2.5s ease-out forwards}@keyframes d{to{stroke-dashoffset:0}}</style></defs>
<rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="14" fill="${BG}" stroke="${LINE}"/>
<text x="30" y="38" fill="${GOLD}" font-size="18" font-weight="700">Contributions · last 60 days</text>
<text x="${W - 30}" y="38" fill="${TEXT}" font-size="14" text-anchor="end"><tspan fill="#fff" font-weight="700">${total}</tspan> contributions · <tspan fill="#fff" font-weight="700">${active}</tspan> active days</text>
${grid}<path d="${area}" fill="url(#a)"/><path class="l" d="${line}" fill="none" stroke="${GOLD}" stroke-width="2.5" stroke-linejoin="round"/>${dots}${labels}
</svg>`;
}

const u = await load();
mkdirSync('dist', { recursive: true });
writeFileSync('dist/stats.svg', statsCard(u));
writeFileSync('dist/activity.svg', activityCard(u));
console.log('cards written');
