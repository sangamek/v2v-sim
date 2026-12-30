import { describe, expect, it } from 'vitest';
import { contrastRatio } from '../../src/ui/theme.js';
import { evaluateAll } from '../../src/experiments/hypotheses.js';
import { buildHtml, fmt, FRAMING } from '../../src/experiments/html.js';
import { esc, heatFill, heatMap, textOn } from '../../src/experiments/svgCharts.js';
import { HM_CONNECTED, HM_LOSS } from '../../src/experiments/sweep.js';
import { allSummary } from './helpers.js';

const build = (modelVersion = 'abc1234') => {
  const summary = allSummary();
  return buildHtml({ summary, hypotheses: evaluateAll([], summary), modelVersion });
};
describe('results page', () => {
  it('escapes text', () => {
    expect(esc(`<b a="1">&'`)).toBe('&lt;b a=&quot;1&quot;&gt;&amp;&#39;');
    const page = build('<script>alert(1)</script>');
    expect(page).not.toContain('<script');
    expect(page).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });
  it('includes the framing, version, title, lang, every chart and every hypothesis card', () => {
    const page = build();
    expect(page).toContain(FRAMING);
    expect(page).toContain('abc1234');
    expect(page).toContain('<html lang="en">');
    expect(page).toMatch(/<title>[^<]+<\/title>/);
    for (const id of ['s1', 's2', 's3', 's4', 's5', 'hm']) expect(page).toContain(`aria-labelledby="${id}-t ${id}-d"`);
    for (const h of ['H1', 'H2', 'H3', 'H4', 'H5']) expect(page).toContain(`<article class="card" id="${h}">`);
    expect(page.match(/<svg /g)).toHaveLength(6);
    expect(page).toContain('Collisions per 1000 cars');
    expect(page).toContain('Packet loss');
  });
  it('has no external URLs, scripts, fonts or images', () => {
    const page = build();
    expect(page).not.toMatch(/https?:|\/\/|<script|<link|<img|url\(|@import|src=/);
  });
  it('prints a numeric value in every heat-map cell and gives each cell readable text', () => {
    const rows = allSummary().filter(s => s.sweep === 'HM');
    const svg = heatMap(rows, HM_CONNECTED, HM_LOSS);
    const cellTexts = svg.match(/font-size="13" fill="#[0-9a-f]{6}">[0-9.]+</g) ?? [];
    expect(cellTexts).toHaveLength(25);
    for (const t of [0, 0.1, 0.35, 0.5, 0.75, 1]) expect(contrastRatio(textOn(heatFill(t)), heatFill(t))).toBeGreaterThanOrEqual(4.5);
  });
  it('formats CI objects as rounded intervals and never prints raw JSON', () => {
    expect(fmt({ mean: 1.4219516515080104, lo: 0.22831050228310498, hi: 2.89380108247016 })).toBe('1.42 [0.23, 2.89]');
    expect(fmt(-0.809090909091)).toBe('-0.8091');
    expect(fmt(null)).toBe('n/a');
    const summary = allSummary(), hyps = evaluateAll([], summary);
    hyps[1]!.numbers = { ...hyps[1]!.numbers, ci0: { mean: 1.4219516515080104, lo: 0.2283105, hi: 2.8938 } };
    const page = buildHtml({ summary, hypotheses: hyps, modelVersion: 'x' });
    expect(page).toContain('1.42 [0.23, 2.89]');
    expect(page).not.toMatch(/\{&quot;|\{"/);
    expect(page).toMatch(/\.card\{min-width:0/);
    expect(page).toContain('overflow-wrap:anywhere');
  });
  it('shows the per-latency CI bounds on the H4 card and the H3 note on the H3 card', () => {
    const summary = allSummary(), page = buildHtml({ summary, hypotheses: evaluateAll([], summary), modelVersion: 'x', h3Notes: ['Note about loss.'] });
    const h4 = page.slice(page.indexOf('id="H4"'), page.indexOf('id="H5"'));
    expect(h4).toContain('CI lower bound');
    for (const t of [0, 50, 100, 200, 300, 500, 1000]) expect(h4).toContain(`<td>${t}</td>`);
    expect(h4).toContain('largest latency swept is 1000 ms');
    expect(page.slice(page.indexOf('id="H3"'), page.indexOf('id="H4"'))).toContain('Note about loss.');
  });
  it('says in every line-chart caption that points are evenly spaced, not to scale', () => {
    expect(build().match(/Points are evenly spaced, not drawn to scale\./g)).toHaveLength(5);
  });
});
