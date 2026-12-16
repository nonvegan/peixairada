// Your Tesla on the page where things cross (2026-12-16), against a fake one with two cars. What this checks: a question
// and a limit not sent yet go with the car they were of when another is picked, and nothing of them is sent to either;
// the log and the days are the new one's; a drag taken away sets no limit; what was asked and not read yet is said as
// asked; a press with the board's server gone is refused there and then, and not sent when it is back; *Sign out* is
// there before the last step is done, and the car's settings say what each changes alone.
import { waitFor } from '../../lib/testserver.mjs';
import { setUpApp, signIn } from '../../lib/testcar.mjs';
import { startFakeTesla } from '../fakes/faketesla.mjs';

const tesla = await startFakeTesla({ cars: 2 });

export const meta = { server: true, fixture: 'auto', env: { ...tesla.env, CAR_MIN_MS: '1000' } };

export default async function (ctx) {
  const out = {};
  const { assert, server } = ctx;
  const find = css => `document.querySelector(${JSON.stringify(css)})`;
  const click = sel => ctx.evaluate(`${find(sel)}.click()`);
  const text = sel => ctx.evaluate(`${find(sel)}?.innerText.replace(/\\s+/g, ' ').trim() ?? null`);
  const sent = () => [...tesla.did, ...tesla.second.did];

  const shown = (sel, words, what) =>
    ctx.waitFor(`(${find(sel)}?.textContent || '').includes(${JSON.stringify(words)})`, { what });

  const ready = `${find('#carp [data-do="climateOn"], #carp [data-do="climateOff"]')}?.disabled === false`;

  const rect = sel =>
    ctx.evaluate(
      `(r => ({ x: r.left, y: r.top, width: r.width, height: r.height }))(${find(sel)}.getBoundingClientRect())`,
    );

  const card = async name => {
    await ctx.settle();
    await ctx.shot(name, await rect('#carp'));
  };

  try {
    tesla.second.car.charge_state.battery_level = 44;
    const poll = { open: 1440, shut: 1440, charging: 1440, driving: 1440 };

    await setUpApp(server, tesla, { poll, controls: { doors: 'use', unlock: true, windows: 'use' } });
    await signIn(server);

    const { cars } = await waitFor(
      async () => {
        const { app } = (await server.api('/api/car')).body;

        return app.cars.length === 2 && app;
      },
      { what: 'the cars' },
    );

    const pick = index => server.post('/api/car/pick', { id: cars[index].id });

    await pick(0);
    await ctx.waitFor(`${find('#sbCar b')}?.innerText.includes('71')`, { what: 'the first car on the bar' });

    // ---- a question, and the car it was of
    await click('#sbCar');
    await ctx.waitFor(ready, { what: 'its buttons' });
    await click('#carp [data-do="unlock"]');
    assert.equal(await text('#carp .ugraph span'), 'Unlock it?');
    await pick(1);
    await shown('#carp .uhd', 'Carapau', 'the second car on the card');
    assert.equal(await ctx.evaluate(`!!${find('#carp [data-car="yes"]')}`), false, 'the question went with its car');

    // ---- a limit let go of, its wait not over
    await ctx.waitFor(`${ready} && ${find('#carp .climit')}?.disabled === false`, { what: 'the second one’s buttons' });

    const slide = value =>
      ctx.evaluate(
        `(() => { const el = ${find('#carp .climit')}; el.value = ${value}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`,
      );

    await slide(90);
    assert.equal(await text('#carp .clim'), 'limit 90%');
    await pick(0);
    await shown('#carp .uhd', 'Sardinha', 'the first one again');
    await ctx.sleep(1000); // past the wait a limit is sent after
    assert.deepEqual(sent(), [], 'nothing was sent to either');
    await ctx.waitFor(`${ready} && ${find('#carp .climit')}?.disabled === false`, { what: 'its buttons' });
    assert.equal(await text('#carp .clim'), 'limit 80%');

    // ---- a drag taken away
    await ctx.evaluate(`${find('#carp .climit')}.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);

    await slide(60);
    assert.equal(await text('#carp .clim'), 'limit 60%');
    await ctx.evaluate(`dispatchEvent(new PointerEvent('pointercancel'))`);
    assert.equal(await text('#carp .clim'), 'limit 80%');
    assert.equal(await ctx.evaluate(`${find('#carp .climit')}.value`), '80');
    await ctx.sleep(1000);
    assert.deepEqual(sent(), []);

    // ---- asked, and not read yet
    tesla.broken.set('GET vehicle_data', { status: 503, text: '{}' });
    tesla.set({ vehicle_state: { locked: true } });
    await click('#carp [data-do="unlock"]');
    await click('#carp [data-car="yes"]');
    await shown('#carp .cpress', 'Asked to unlock', 'what was asked');
    out.asked = await text('#carp .uverd');
    assert.doesNotMatch(out.asked, /locked/i, 'neither way till the car says');
    await card('01-asked');
    tesla.broken.clear();
    await click('#carp [data-car="read"]');
    await shown('#carp .cpress', 'Unlocked', 'its own word');
    assert.deepEqual(sent(), ['unlock']);

    // ---- the log is this car's
    await click('#carp [data-car="more"]');
    await click('#carDays [data-side="log"]');
    await ctx.waitFor(`document.querySelectorAll('#carDays .clog li').length === 1`, { what: 'its one command' });
    await pick(1);
    await shown('#carDays .uhd', 'Carapau', 'the second one’s log');
    await shown('#carDays', 'Nothing yet', 'and nothing in it');
    await ctx.settle();
    await ctx.shot('02-log', await rect('#carDlg'));
    await ctx.evaluate(`${find('#carDlg')}.close()`);

    // ---- signing out, with the fifth step not done
    tesla.paired = false;
    await server.post('/api/car/pair');
    await click('#sbCar');

    await ctx.waitFor(`${ready.replace('=== false', '!== undefined')} || !!${find('#carp .utrack button')}`, {
      what: 'the card',
    });

    await click('#carp [data-car="set"]');
    await ctx.waitFor(`${find('#settings')}.open`, { what: 'the settings' });

    if (!(await ctx.evaluate(`${find('#carSignOut')}.offsetHeight`))) {
      await click('#carSetup [data-phase="link"] .cphh button');
    }

    await ctx.waitFor(`${find('#carSignOut')}.offsetHeight > 0 && !${find('#carSignOut')}.disabled`, {
      what: 'Sign out in its step',
    });

    await ctx.evaluate(`${find('#carSignRow')}.scrollIntoView({ block: 'center' })`);
    await ctx.settle();
    await ctx.shot('03-signout', await rect('#settings'));
    await ctx.evaluate(`${find('#settings')}.close()`);
    tesla.paired = true;
    await server.post('/api/car/pair');

    // ---- the server gone: no press is kept for later
    if (await ctx.evaluate(`${find('#carp')}.hidden`)) await click('#sbCar');
    await ctx.waitFor(ready, { what: 'the buttons again' });

    await server.restart(async () => {
      await ctx.waitFor(`document.querySelector('#rail .rlogo')?.dataset.link !== 'on'`, {
        what: 'the link lost',
      });

      await click('#carp [data-do="climateOn"], #carp [data-do="climateOff"]');
      await ctx.waitFor(`${find('#carp .uerr')}`, { what: 'why not' });
      out.gone = await text('#carp .uerr');
      assert.match(out.gone, /not connected: nothing was sent/);
      await card('04-gone');
    });

    await ctx.sleep(3000);
    assert.deepEqual(sent(), ['unlock'], 'not sent when it is back');

    // ---- a limit set while the car was at something else, and then the server gone
    await ctx.waitFor(`${ready} && ${find('#carp .climit')}?.disabled === false`, { what: 'the buttons once more' });
    const gate = tesla.hold('POST signed_command');

    await click('#carp [data-do="climateOn"], #carp [data-do="climateOff"]');
    await gate.reached;
    await slide(95);
    await ctx.sleep(800); // it waits for that one

    await server.restart(async () => {
      await shown('#carp .uerr', 'look at the car first', 'what is known of the command');
      assert.equal(await text('#carp .clim'), 'limit 80%', 'the limit let go of');
      await card('05-went');
      await slide(90); // set with no server there
      await shown('#carp .uerr', 'not connected: nothing was sent', 'that it was not set');
      assert.equal(await text('#carp .clim'), 'limit 80%');
      assert.equal(await ctx.evaluate(`${find('#carp .climit')}.value`), '80');
    });

    gate.go();
    await ctx.sleep(3000);
    assert.ok(!sent().includes('chargeLimit'), 'nor is it sent to the server that came back');
  } finally {
    await tesla.close();
  }

  return out;
}
