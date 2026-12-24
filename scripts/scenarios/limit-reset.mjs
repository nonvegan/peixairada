// The plan's free limit reset in the usage panel (2026-12-05): quiet most of the month — a line at the foot, above the
// credits —; loud when it would help — a window at 90 % or past, or the reset within two days of going unused —, in the
// verdict, with a mark on the bar's usage, and the foot's line gone (one place at a time); pressed, its confirm in place
// — each window it clears, now and after, the week's reset day, Keep it the way back —; used, what Anthropic said, in
// that place; refused, the words and claude.ai. /api/usage and /api/usage/reset are answered by the page itself (the
// test server runs with USAGE=off): what is checked is the page's half; the server's is usage-reset.test.mjs.
export const meta = { server: true, fixture: 'auto' };

const STUB = `(() => {
  const real = window.fetch, soon = h => new Date(Date.now() + h * 3600e3).toISOString();
  const answer = body => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
  window.__rz = { posts: [] };
  const mode = () => sessionStorage.getItem('rzMode') || 'quiet';
  const grant = more => ({ id: 'full-reset-2611', label: 'One full limit reset (November 2026)', type: 'full', left: 1, total: 1,
    startsAt: soon(-600), endsAt: soon(mode() === 'ending' ? 30 : 120), clears: ['five_hour', 'seven_day', 'seven_day_overage_included'],
    usableNow: true, needsLimit: false, paused: false, why: null, ...more });
  window.fetch = (u, o) => {
    if (String(u).includes('/api/usage/reset')) {
      __rz.posts.push(JSON.parse(o.body));
      if (sessionStorage.getItem('rzClaim') === 'unavailable') return answer({ result: 'unavailable', reason: 'unavailable', left: null, cleared: [], weekResetsAt: null });
      sessionStorage.setItem('rzMode', 'used');
      return answer({ result: 'reset', reason: null, left: 0, cleared: ['five_hour', 'seven_day'], weekResetsAt: soon(40) });
    }
    if (String(u).includes('/api/tokens')) return answer({ ready: true, since: soon(-100), chats: {}, about: {} });
    if (String(u).includes('/api/usage/history')) return answer({ windows: [] });
    if (!String(u).includes('/api/usage')) return real(u, o);
    const used = mode() === 'used';
    const week = { quiet: 60, ending: 40, loud: 97, used: 0 }[mode()];
    return answer({ windows: [
      { key: 'five_hour', label: 'session', percent: used ? 0 : 29, resetsAt: soon(3), severity: 'normal', active: false },
      { key: 'seven_day', label: 'week · all models', percent: week, resetsAt: soon(40), severity: week >= 90 ? 'critical' : 'normal', active: true },
    ], other: [], products: null, credits: { enabled: false, used: 0, limit: null, balance: null, currency: 'USD' },
    samples: {}, fetchedAt: new Date().toISOString(),
    resets: { eligible: true, why: null, atLimit: false, next: 'full-reset-2611', weekResetsAt: soon(40), cooldownUntil: null,
      grants: [grant(used ? { left: 0, usableNow: false } : {})], askedAt: new Date().toISOString() } });
  };
})()`;

const look = ctx =>
  ctx
    .evaluate(
      `JSON.stringify((() => {
  const panel = document.querySelector('#sbar .upan'), verd = panel?.querySelector('.uverd');
  const kids = panel ? [...panel.children].map(kid => kid.className) : [];
  return { mark: document.querySelector('#sbar .us .urzm')?.textContent || null,
    foot: panel?.querySelector(':scope > .urz')?.textContent || null, footAt: kids.indexOf('urz'), ends: kids.indexOf('ufoot'),
    call: verd?.querySelector('.urzb')?.textContent || null, said: panel?.querySelector('.urz.said')?.textContent || null,
    saidTop: !!verd?.querySelector('.urz.said'), confirm: panel?.querySelector('.urzf') ? {
      head: panel.querySelector('.urzf b').textContent, rows: [...panel.querySelectorAll('.urzf .gv span, .urzf .gv em')].map(n => n.textContent),
      words: panel.querySelector('.urzf > span').textContent, buttons: [...panel.querySelectorAll('.urzf button')].map(b => b.textContent) } : null,
    web: !!panel?.querySelector('.urz.said [data-urz="web"]'), tip: (el => el?.dataset.tip ?? el?.title ?? '')(document.querySelector('#sbar .us')) };
})())`,
    )
    .then(JSON.parse);

const panelRect = `(r => ({ x: r.left - 6, y: r.top - 6, width: r.width + 12, height: r.height + 12 }))(document.querySelector('#sbar .upan').getBoundingClientRect())`;

export default async function (ctx) {
  const out = {};

  const open = async mode => {
    await ctx.evaluate(`sessionStorage.setItem('rzMode', ${JSON.stringify(mode)})`);
    await ctx.reload();

    await ctx.waitFor(`!!document.querySelector('#sbar .us') && !!document.querySelector('#sbar .clock')`, {
      what: 'the bar',
    });

    await ctx.evaluate(`document.querySelector('#sbar .us').click()`);
    await ctx.waitFor(`!!document.querySelector('#sbar .upan .ucred')`, { what: 'the panel' });
    await ctx.settle();
  };

  await ctx.send('Page.addScriptToEvaluateOnNewDocument', { source: STUB });

  // quiet: the week at 60 %, the reset five days from its end — a line at the foot, above the credits, and no more
  await open('quiet');
  out.quiet = await look(ctx);
  ctx.assert.match(out.quiet.foot, /Full reset · 1 left · use by/);
  ctx.assert.equal(out.quiet.footAt, out.quiet.ends - 1, 'just above the foot, the credits in it');
  ctx.assert.equal(out.quiet.call, null, 'not in the verdict');
  ctx.assert.equal(out.quiet.mark, null, 'no mark on the bar');
  ctx.assert.match(out.quiet.tip, /Full reset: 1 left, use by/, 'the bar’s tooltip says it');
  await ctx.shot('1-quiet', await ctx.evaluate(panelRect));

  // the reset within two days of its end: loud, though no window is full
  await open('ending');
  out.ending = await look(ctx);
  ctx.assert.match(out.ending.call || '', /You have a full reset\. It clears the session and the week\./);
  ctx.assert.equal(out.ending.foot, null, 'one place at a time');

  // the week at 97 %: in the verdict, the bar's mark
  await open('loud');
  out.loud = await look(ctx);

  ctx.assert.match(
    out.loud.call || '',
    /You have a full reset\. It clears the session and the week\.Use it by .+ left/,
  );

  ctx.assert.equal(out.loud.foot, null);
  ctx.assert.match(out.loud.mark || '', /^1, a free full reset to use$/);
  await ctx.shot('2-loud', await ctx.evaluate(panelRect));

  // pressed: the confirm in its place; Keep it, back
  await ctx.evaluate(`document.querySelector('#sbar .urzb [data-urz="use"]').click()`);
  out.confirm = (await look(ctx)).confirm;
  ctx.assert.equal(out.confirm.head, 'Use your full reset now?');
  ctx.assert.deepEqual(out.confirm.rows, ['session', '29%', '→ 0%', 'week · all models', '97%', '→ 0%']);

  ctx.assert.match(
    out.confirm.words,
    /^You haven't reached a limit yet\. Your week still resets .+\. None left after this\.$/,
  );

  ctx.assert.deepEqual(out.confirm.buttons, ['On claude.ai', 'Keep it', 'Use my reset']);
  await ctx.shot('3-confirm', await ctx.evaluate(panelRect));
  await ctx.evaluate(`document.querySelector('#sbar .urzf [data-urz="keep"]').click()`);
  ctx.assert.equal((await look(ctx)).confirm, null, 'kept');
  ctx.assert.equal(await ctx.evaluate(`__rz.posts.length`), 0, 'nothing sent');

  // used: one POST with the grant, what was said in the verdict's place, the numbers read again
  await ctx.evaluate(`document.querySelector('#sbar .urzb [data-urz="use"]').click()`);
  await ctx.evaluate(`document.querySelector('#sbar .urzf [data-urz="go"]').click()`);
  await ctx.waitFor(`!!document.querySelector('#sbar .urz.said')`, { what: 'what was said' });

  ctx.assert.deepEqual(await ctx.evaluate(`JSON.stringify(__rz.posts)`).then(JSON.parse), [
    { grant: 'full-reset-2611' },
  ]);

  out.used = await look(ctx);
  ctx.assert.match(out.used.said, /^Limits reset · your week still resets .+ · 0 left$/);
  ctx.assert.equal(out.used.saidTop, true, 'in the verdict, where it was asked');
  ctx.assert.equal(out.used.web, false);
  ctx.assert.equal(out.used.mark, null, 'used up: no mark');

  ctx.assert.equal(
    await ctx.evaluate(`document.querySelector('#sbar .uw .l1 .p').textContent`),
    '0%',
    'the session read again',
  );

  await ctx.shot('4-used', await ctx.evaluate(panelRect));

  // refused: the words, nothing used, and claude.ai
  await ctx.evaluate(`sessionStorage.setItem('rzClaim', 'unavailable')`);
  await open('loud');
  await ctx.evaluate(`document.querySelector('#sbar .urzb [data-urz="use"]').click()`);
  await ctx.evaluate(`document.querySelector('#sbar .urzf [data-urz="go"]').click()`);
  await ctx.waitFor(`!!document.querySelector('#sbar .urz.said')`, { what: 'the refusal' });
  out.refused = await look(ctx);
  ctx.assert.match(out.refused.said, /^Couldn't reset your limits · nothing was used · try again in a moment/);
  ctx.assert.equal(out.refused.web, true, 'claude.ai beside it');
  await ctx.shot('5-refused', await ctx.evaluate(panelRect));

  // the keys stay on it over a redraw, as on the panel's other buttons
  await open('quiet');
  await ctx.evaluate(`document.querySelector('#sbar .urz [data-urz="use"]').focus()`);
  await ctx.evaluate(`document.querySelector('#sbar .urz [data-urz="use"]').click()`);
  await ctx.waitFor(`!!document.querySelector('#sbar .urzf')`, { what: 'the confirm at the foot' });
  await ctx.settle();
  await ctx.shot('6-confirm-foot', await ctx.evaluate(panelRect));

  return out;
}
