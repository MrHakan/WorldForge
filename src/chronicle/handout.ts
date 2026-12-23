import { plain, type Chronicle } from './chronicle.ts';
import type { Quest } from './quests.ts';
import { depthOf, originOf, roomsOf, type Site } from './sites.ts';

/** A quest as a document for whoever is running it. */
export function questText(c: Chronicle, q: Quest, year: number): string {
  const title = (id: string) => q.scenes.find((s) => s.id === id)?.title ?? id;
  const out = [`# ${q.title}`, '', `*${c.w.name}, year ${year}*`, '', plain(q.hook), '', '## Who is asking', '', `${plain(q.patron.who)}.`, ''];
  for (const t of q.talk) out.push(`**${t.ask}** ${plain(t.answer)}`, '');
  if (q.route && q.route.stops.length > 1) out.push('## The way there', '', `${q.route.stops.map((p) => c.place(p, year).text).join(', ')}. About ${q.route.days} ${q.route.days === 1 ? 'day' : 'days'}${q.route.bySea ? ', partly by sea' : ''}.`, '');
  if (q.cast.length) out.push('## Cast', '', ...q.cast.map((x) => `- **${plain(x.who)}**: ${x.what}`), '');
  out.push('## Scenes', '');
  for (const s of q.scenes) {
    out.push(`### ${s.title}`, '', plain(s.text), '');
    for (const k of s.if ?? []) out.push(`*If they ${{ late: 'took the slow way', bold: 'took the hard way', knowing: 'asked around first', shared: 'made a bargain below', mended: 'cut the letter' }[k.mark] ?? k.mark}:* ${plain(k.text)}`, '');
    for (const k of s.choices) out.push(`- ${k.text} → *${title(k.to)}*`);
    if (s.choices.length) out.push('');
    else out.push(`*An ending.${s.end?.name ? ` In history: ${s.end.name}.` : ''}*`, '');
  }
  if (q.site >= 0) out.push(siteText(c, c.sites[q.site], year, 2));
  return `${out.join('\n').trimEnd()}\n`;
}

/** The key to a ruin, room by room. */
export function siteText(c: Chronicle, s: Site, year: number, level = 1): string {
  const h = '#'.repeat(level);
  const name = plain([c.site(s.id)]);
  const origin = originOf(c, s, year);
  const out = [`${h} ${name.charAt(0).toUpperCase()}${name.slice(1)}`, '', plain(origin.text), '', `**There now:** ${origin.now}`, ''];
  const depth = depthOf(c, s, year);
  for (let k = 0; k < depth; k++) {
    if (depth > 1) out.push(`${h}# Level ${k + 1}`, '');
    const { plan, chambers } = roomsOf(c, s, year, k);
    chambers.forEach((x, i) => out.push(`${i + 1}. **${x.name}.** ${plain(x.text)}`));
    const secret = plan.passages.filter((p) => p.door === 'secret').map((p) => [plan.rooms[p.a].n + 1, plan.rooms[p.b].n + 1].sort((a, b) => a - b).join(' and '));
    out.push('', ...(secret.length ? [`Hidden ways: between ${secret.join('; between ')}.`, ''] : []));
  }
  return `${out.join('\n').trimEnd()}\n`;
}
