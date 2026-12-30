import { describe, expect, it } from 'vitest';
import { contrastRatio } from '../../src/ui/theme.js';
import { evaluateAll } from '../../src/experiments/hypotheses.js';
import { buildHtml, FRAMING } from '../../src/experiments/html.js';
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
});
