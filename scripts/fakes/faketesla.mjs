// A stand-in for Tesla (2026-12-07): its accounts page, its token service, the Fleet API's calls the board makes, the
// page that publishes the app's key, and a car behind them that checks what is signed for it — on one loopback port, for
// the tests and the scenarios. Nothing here is anybody's car: the VIN is a made-up one.
//   import { startFakeTesla } from './faketesla.mjs';
//   const tesla = await startFakeTesla();
//   … TESLA_API = TESLA_ACCOUNTS = TESLA_TOKENS = TESLA_KEYS = tesla.url,
//     setup.car = { region: 'eu', clientId: tesla.clientId, domain: 'car.example.dev' }, POST /api/car/secret …
//   await tesla.close();
// `/oauth2/v3/authorize` answers as you signed in who says yes (`deny` no): a 302 to the redirect. A refresh token works
// once. The car is `car`, in Tesla's own words and units (miles); `set(change)` changes it by blocks, and Tesla's copy
// is what it said last: `report()` has it say so now, a read of the car too. Knobs: `asleep` (its calls are a 408, a wake
// wakes it after `naps` looks), `noCopy` (a 404), `copyState` (the copy says the car's state: true, or leaves it out),
// `fullCopy` (it has the odometer, the windows and the tyres' pressures too, which a real car's has not),
// `grant` (the scopes given whatever was asked), `signed` (the car wants its commands signed: a plain one is a 403),
// `paired` (it knows the app's key; else the handshake says so), `detached` and `sealed` (a newer car: parameters sealed
// apart, answers too), `faults` (what the next signed commands come to), `refuse` (what it says no to, and how), `limit(s)`
// (the next call a 429), `down` (nothing answers), `revoke()`, `published` (the key's page, as a PEM or null), `billing`
// (false: a 402), `who` (whose account signs in), `cars` (how many it has). `calls` counts `METHOD path` by its last word, `did`
// lists the commands the car did. The second car is `second`, as the first is the fake itself: {car, copy, did}. On its way:
// `lose` (so many commands done, their answers never sent), `garble` (what is answered instead, once, the thing done),
// `reply(message)` (the car's next signed answer changed), `broken` a Map of `METHOD path` → {status, text}, and
// `hold('METHOD path')`, the next such call kept waiting: `await gate.reached`, then `gate.go()`.
import {
  createCipheriv,
  createDecipheriv,
  createECDH,
  createHash,
  createHmac,
  createPublicKey,
  randomBytes,
} from 'node:crypto';
import { createServer } from 'node:http';
import { metadata, pack, unpack } from '../../server/car/signed.mjs';

export const VIN = '5YJ3E7EB0FF000000';
export const SECOND_VIN = '5YJYE7EB0FF000001';

const MILE = 1.609344;
const four = value => Buffer.from([value >>> 24, value >>> 16, value >>> 8, value].map(byte => byte & 255));
const sha256 = bytes => createHash('sha256').update(bytes).digest();

const parked = () => ({
  charge_state: {
    battery_level: 71,
    battery_range: 381 / MILE,
    charge_limit_soc: 80,
    charge_limit_soc_min: 50,
    charge_limit_soc_max: 100,
    charging_state: 'Disconnected',
    charger_power: 0,
    minutes_to_full_charge: 0,
    charge_energy_added: 12.4,
  },
  climate_state: {
    inside_temp: 14.2,
    outside_temp: 9,
    is_climate_on: false,
    driver_temp_setting: 21,
    passenger_temp_setting: 21,
    min_avail_temp: 15,
    max_avail_temp: 28,
  },
  vehicle_state: {
    vehicle_name: 'Sardinha',
    locked: true,
    df: 0,
    pf: 0,
    dr: 0,
    pr: 0,
    ft: 0,
    rt: 0,
    fd_window: 0,
    fp_window: 0,
    rd_window: 0,
    rp_window: 0,
    odometer: 41_230 / MILE,
    car_version: '2026.38.5 abcdef',
    is_user_present: false,
    tpms_pressure_fl: 2.9,
    tpms_pressure_fr: 2.9,
    tpms_pressure_rl: 2.9,
    tpms_pressure_rr: 2.8,
  },
  drive_state: { shift_state: null, speed: null, latitude: 10, longitude: 10 }, // out at sea
  gui_settings: { gui_distance_units: 'km/hr', gui_temperature_units: 'C', gui_tirepressure_units: 'Bar' },
});

export async function startFakeTesla({ asleep = false, deny = false, grant = null, cars = 1 } = {}) {
  const clientId = 'a1b2c3d4-0000-4000-8000-000000000001';
  const secret = `ta-secret.${randomBytes(8).toString('hex')}`;
  const codes = new Map(); // code → {redirect, scopes}
  const refreshes = new Map(); // token → scopes
  const access = new Map();
  const holds = [];
  const broken = new Map();

  /** One car's own: its key, and each subsystem's epoch and counter. */
  const inside = () => {
    const carKey = createECDH('prime256v1');

    carKey.generateKeys();
    return { carKey, epochs: { 2: randomBytes(16), 3: randomBytes(16) }, counters: { 2: 0, 3: 0 } };
  };

  const insides = { [VIN]: inside(), [SECOND_VIN]: inside() };
  const began = Date.now() - 2650_000;

  const fake = {
    url: '',
    clientId,
    secret,
    vin: VIN,
    calls: {},
    did: [],
    asked: [], // each authorize's query
    car: parked(),
    copy: null,
    asleep,
    naps: 1,
    waking: 0,
    deny,
    grant,
    noCopy: false,
    copyState: true,
    fullCopy: false,
    signed: true,
    paired: true,
    detached: true,
    sealed: true,
    faults: [],
    refuse: {},
    limitNext: 0,
    down: false,
    billing: true,
    who: 'account-one',
    cars,
    lose: 0,
    garble: null,
    reply: null,
    broken,
    second: { car: parked(), copy: null, did: [] },
    registered: null,
    published: null,
    set(change) {
      for (const [block, fields] of Object.entries(change)) fake.car[block] = { ...fake.car[block], ...fields };
    },
    report(at = Date.now()) {
      fake.copy = { at, car: structuredClone(fake.car) };
    },
    limit(seconds) {
      fake.limitNext = seconds;
    },
    revoke() {
      refreshes.clear();
      access.clear();
    },
    /** The car's clock starts over: what was signed for the epoch before is stale. */
    reboot() {
      const { epochs, counters } = insides[VIN];

      for (const domain of [2, 3]) {
        epochs[domain] = randomBytes(16);
        counters[domain] = 0;
      }
    },
    hold(what) {
      let came;
      let go;
      const reached = new Promise(resolve => (came = resolve));
      const open = new Promise(resolve => (go = resolve));

      holds.push({ what, came, open });
      return { reached, go };
    },
    get refreshes() {
      return [...refreshes.keys()];
    },
    close: () => new Promise(resolve => server.close(resolve) && server.closeAllConnections()),
  };

  fake.report();
  fake.second.car.vehicle_state.vehicle_name = 'Carapau';
  fake.second.copy = { at: Date.now(), car: structuredClone(fake.second.car) };
  const carOf = vin => (vin === VIN ? fake : fake.second);

  // ---- the car ------------------------------------------------------------------------------------------------------------
  /** What it does, whoever asked and however: null, or its refusal's words. */
  const act = (one, what, value) => {
    if (fake.refuse[what]) return fake.refuse[what];
    const { charge_state: charge, climate_state: climate, vehicle_state: body } = one.car;

    if (what === 'climateOn' || what === 'climateOff') climate.is_climate_on = what === 'climateOn';
    if (what === 'temperature') climate.driver_temp_setting = climate.passenger_temp_setting = value;
    if (what === 'chargeLimit') charge.charge_limit_soc = value;

    if (what === 'chargeStart') {
      if (charge.charging_state === 'Disconnected') return 'disconnected';
      Object.assign(charge, { charging_state: 'Charging', charger_power: 11, minutes_to_full_charge: 38 });
    }

    if (what === 'chargeStop') {
      if (charge.charging_state !== 'Charging') return 'not_charging';
      Object.assign(charge, { charging_state: 'Stopped', charger_power: 0, minutes_to_full_charge: 0 });
    }

    if (what === 'windowsVent' || what === 'windowsClose') {
      for (const name of ['fd', 'fp', 'rd', 'rp']) body[`${name}_window`] = what === 'windowsVent' ? 1 : 0;
    }

    if (what === 'lock') body.locked = true;
    if (what === 'unlock') body.locked = false;
    one.did.push(value === undefined ? what : `${what} ${value}`);
    return null;
  };

  const floatOf = number => {
    const bytes = Buffer.alloc(4);

    bytes.writeUInt32LE(number);
    return bytes.readFloatLE();
  };

  /** The command in a signed message's plain bytes. */
  const readCommand = (domain, bytes) => {
    const fields = unpack(bytes);

    if (domain === 2) return [{ 0: 'unlock', 1: 'lock' }[fields.get(2)] || 'unknown'];
    const [[field, body]] = unpack(fields.get(2));
    const said = unpack(body);

    if (field === 10) return [said.get(1) === 1 ? 'climateOn' : 'climateOff'];
    if (field === 14) return ['temperature', floatOf(said.get(6))];
    if (field === 6) return [said.has(2) ? 'chargeStart' : 'chargeStop'];
    if (field === 5) return ['chargeLimit', said.get(1)];
    if (field === 34) return [said.has(3) ? 'windowsVent' : said.has(4) ? 'windowsClose' : 'unknown'];
    return ['unknown'];
  };

  const clockNow = () => Math.floor((Date.now() - began) / 1000);

  /** What the car answers to a signed message, checked as the specification has a car check it. */
  function carAnswers(vin, bytes) {
    const { carKey, epochs, counters } = insides[vin];
    const message = unpack(bytes);
    const domain = unpack(message.get(6)).get(1);
    const uuid = message.get(51);
    const out = [[6, message.get(7)], [7, pack([1, domain])], [50, uuid]]; // prettier-ignore
    const hello = message.has(14) ? unpack(message.get(14)) : null;
    const signature = message.has(13) ? unpack(message.get(13)) : null;
    const appKey = hello ? hello.get(1) : unpack(signature.get(1)).get(1);
    const known = fake.paired && fake.published && pointOf(fake.published).equals(appKey);

    if (!known) return pack(...out, [15, pack([5, 1])], ...(hello ? [] : [[12, pack([1, 2], [2, 3])]]));
    const key = createHash('sha1').update(carKey.computeSecret(appKey)).digest().subarray(0, 16);

    const session = () => {
      const info = pack(
        [1, counters[domain]],
        [2, carKey.getPublicKey()],
        [3, epochs[domain]],
        [4, { fixed32: clockNow() }],
        [7, fake.detached ? 1 : 0],
      );

      const tag = createHmac('sha256', createHmac('sha256', key).update('session info').digest())
        .update(
          metadata([
            [0, Buffer.from([6])],
            [2, Buffer.from(vin)],
            [6, uuid],
          ]),
        ) // prettier-ignore
        .update(info)
        .digest();

      return [[13, pack([6, pack([1, tag])])], [15, info]]; // prettier-ignore
    };

    if (hello) return pack(...out, ...session());

    const fault = number =>
      pack(...out, [12, pack([1, 2], [2, number])], ...([5, 6, 15, 17].includes(number) ? session() : []));

    if (fake.faults.length) return fault(fake.faults.shift());
    const flags = message.get(52) || 0;
    const type = signature.has(10) ? 10 : 8;
    const signed = unpack(signature.get(type));
    const counter = signed.get(2);
    const expires = signed.get(3);

    const beside = [
      [0, Buffer.from([type])],
      [1, Buffer.from([domain])],
      [2, Buffer.from(vin)],
      [3, epochs[domain]],
      [4, four(expires)],
      [5, four(counter)],
      [7, four(flags)],
    ];

    let command;
    let tag;

    if (type === 10) {
      if (domain !== 3 || !fake.detached) return fault(5);
      const decipher = createDecipheriv('aes-128-gcm', key, signed.get(1));

      tag = signed.get(4);
      decipher.setAAD(sha256(metadata([...beside, [10, signed.get(5)]])));
      decipher.setAuthTag(tag);

      try {
        const parameters = Buffer.concat([decipher.update(message.get(10)), decipher.final()]);
        const [[outer, within]] = unpack(signed.get(5));
        const [[inside]] = unpack(within);

        command = pack([outer, pack([inside, parameters])]);
      } catch {
        return fault(5); // signed for another epoch, another car, or changed on its way
      }
    } else {
      tag = signed.get(4);

      const own = createHmac('sha256', createHmac('sha256', key).update('authenticated command').digest())
        .update(metadata(beside))
        .update(message.get(10))
        .digest();

      if (!signed.get(1).equals(epochs[domain])) return fault(15);
      if (!own.equals(tag)) return fault(5);
      command = message.get(10);
    }

    if (counter <= counters[domain]) return fault(6);
    if (expires < clockNow() || expires > clockNow() + 30) return fault(17);
    counters[domain] = counter;
    const no = act(carOf(vin), ...readCommand(domain, command));

    const plain = !no
      ? Buffer.alloc(0)
      : domain === 3
        ? pack([1, pack([1, 1], [2, pack([1, Buffer.from(no)])])])
        : pack([46, pack([1, 2])]);

    if (!fake.sealed || !(flags & 2)) return pack(...out, [10, plain]);
    const nonce = randomBytes(12);

    const aad = sha256(
      metadata([
        [0, Buffer.from([9])],
        [1, Buffer.from([domain])],
        [2, Buffer.from(vin)],
        [5, four(1)],
        [7, four(0)],
        [8, Buffer.concat([Buffer.from([type]), domain === 2 ? tag.subarray(0, 16) : tag])],
        [9, four(0)],
      ]),
    );

    const cipher = createCipheriv('aes-128-gcm', key, nonce);

    cipher.setAAD(aad);
    const sealed = Buffer.concat([cipher.update(plain), cipher.final()]);

    return pack(...out, [10, sealed], [13, pack([9, pack([1, nonce], [2, 1], [3, cipher.getAuthTag()])])]);
  }

  /** A command done, and its answer never sent, or something else in its place. */
  const lost = (req, res) => {
    if (fake.garble != null) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(fake.garble);
      fake.garble = null;
      return true;
    }

    if (!fake.lose) return false;
    fake.lose--;
    req.socket.destroy();
    return true;
  };

  const pointOf = pem => {
    const { x, y } = createPublicKey(pem).export({ format: 'jwk' });

    return Buffer.concat([Buffer.from([4]), Buffer.from(x, 'base64url'), Buffer.from(y, 'base64url')]);
  };

  // ---- tokens -------------------------------------------------------------------------------------------------------------
  const tokensFor = scopes => {
    const claims = Buffer.from(JSON.stringify({ scp: scopes, sub: fake.who })).toString('base64url');
    const token = `e30.${claims}.${randomBytes(8).toString('hex')}`;
    const refresh = randomBytes(12).toString('hex');

    access.set(token, scopes);
    refreshes.set(refresh, scopes);
    return { access_token: token, refresh_token: refresh, expires_in: 28_800, token_type: 'Bearer' };
  };

  const PLAIN = {
    auto_conditioning_start: () => ['climateOn'],
    auto_conditioning_stop: () => ['climateOff'],
    set_temps: body => ['temperature', body.driver_temp],
    charge_start: () => ['chargeStart'],
    charge_stop: () => ['chargeStop'],
    set_charge_limit: body => ['chargeLimit', body.percent],
    window_control: body => [{ vent: 'windowsVent', close: 'windowsClose' }[body.command] || 'unknown'],
    door_lock: () => ['lock'],
    door_unlock: () => ['unlock'],
  };

  const bodyOf = async req => {
    let text = '';

    for await (const chunk of req) text += chunk;
    return text;
  };

  async function answer(req, res) {
    const url = new URL(req.url, fake.url);
    const path = url.pathname;
    const name = `${req.method} ${[VIN, SECOND_VIN].includes(path.split('/').at(-1)) ? 'vehicle' : path.split('/').at(-1)}`;

    const say = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(typeof body === 'string' ? body : JSON.stringify(body));
    };

    const no = (status, error, words = '') => say(status, { response: null, error, error_description: words });

    fake.calls[name] = (fake.calls[name] || 0) + 1;
    const gate = holds.findIndex(hold => hold.what === name);

    if (gate >= 0) {
      const [hold] = holds.splice(gate, 1);

      hold.came();
      await hold.open;
    }

    if (broken.has(name)) {
      const { status, text, headers = {} } = broken.get(name);

      return say(status, text, headers);
    }

    if (fake.down) return req.socket.destroy();

    if (path === '/.well-known/appspecific/com.tesla.3p.public-key.pem') {
      return fake.published ? say(200, fake.published, { 'content-type': 'application/x-pem-file' }) : say(404, 'none');
    }

    if (path === '/oauth2/v3/authorize') {
      const query = url.searchParams;
      const back = new URL(query.get('redirect_uri'));

      fake.asked.push(Object.fromEntries(query));
      back.searchParams.set('state', query.get('state'));

      if (fake.deny) back.searchParams.set('error', 'access_denied');
      else {
        const code = randomBytes(12).toString('hex');

        codes.set(code, { redirect: query.get('redirect_uri'), scopes: fake.grant || query.get('scope').split(' ') });
        back.searchParams.set('code', code);
      }

      res.writeHead(302, { location: back.href });
      return res.end();
    }

    if (path === '/oauth2/v3/token') {
      const form = new URLSearchParams(await bodyOf(req));
      const kind = form.get('grant_type');

      if (form.get('client_id') !== clientId) return say(401, { error: 'invalid_client' });

      if (kind === 'refresh_token') {
        const scopes = refreshes.get(form.get('refresh_token'));

        if (!scopes) return say(401, { error: 'login_required', error_description: 'The refresh token is used up' });
        refreshes.delete(form.get('refresh_token'));
        return say(200, tokensFor(scopes));
      }

      if (form.get('client_secret') !== secret) {
        return say(401, { error: 'invalid_client', error_description: 'The client secret is not this app’s' });
      }

      if (!/^https:\/\/fleet-api\.prd\.(eu|na)\./.test(form.get('audience') || '')) {
        return say(400, { error: 'audience' });
      }

      if (kind === 'client_credentials') {
        return say(200, { ...tokensFor(form.get('scope').split(' ')), refresh_token: undefined });
      }

      const code = codes.get(form.get('code'));

      codes.delete(form.get('code'));
      if (!code || code.redirect !== form.get('redirect_uri')) return say(400, { error: 'invalid_grant' });
      return say(200, tokensFor(code.scopes));
    }

    const scopes = access.get((req.headers.authorization || '').slice(7));

    if (!scopes) return no(401, 'token expired (401)');

    if (fake.limitNext) {
      const seconds = fake.limitNext;

      fake.limitNext = 0;
      return say(429, { error: 'Too many requests' }, { 'retry-after': String(seconds) });
    }

    if (path === '/api/1/partner_accounts') {
      const { domain } = JSON.parse(await bodyOf(req));

      if (!fake.published) return no(424, 'Could not fetch the public key');
      fake.registered = { domain, pem: fake.published };
      return say(200, { response: { client_id: clientId, domain } });
    }

    if (path === '/api/1/partner_accounts/public_key') {
      if (!scopes.includes('vehicle_device_data')) return no(403, 'Unauthorized missing scopes');
      if (!fake.registered) return no(404, 'not_found');
      return say(200, { response: { public_key: pointOf(fake.registered.pem).toString('hex') } });
    }

    if (!fake.registered) return no(412, `Account ${clientId} must be registered in the current region.`);
    if (!fake.billing) return no(402, 'Payment required');
    const has = scope => scopes.includes(scope);

    if (path === '/api/1/vehicles') {
      const all = [
        { vin: VIN, display_name: 'Sardinha', state: fake.asleep ? 'asleep' : 'online' },
        { vin: SECOND_VIN, display_name: 'Carapau', state: 'asleep' },
      ];

      return say(200, { response: all.slice(0, fake.cars), count: fake.cars });
    }

    if (path === '/api/1/vehicles/fleet_status') {
      return say(200, {
        response: {
          key_paired_vins: fake.paired ? [VIN, SECOND_VIN] : [],
          unpaired_vins: fake.paired ? [] : [VIN, SECOND_VIN],
          vehicle_info: Object.fromEntries(
            [VIN, SECOND_VIN].map(vin => [vin, { vehicle_command_protocol_required: fake.signed }]),
          ),
        },
      });
    }

    const [, vin, rest] = /^\/api\/1\/vehicles\/([^/]+)(\/.*)?$/.exec(path) || [];

    if (![VIN, SECOND_VIN].includes(vin)) return no(404, 'not_found');
    const one = carOf(vin);
    const head = { vin, display_name: vin === VIN ? 'Sardinha' : 'Carapau' };

    if (!rest) {
      if (fake.waking && --fake.waking === 0) fake.asleep = false;
      return say(200, { response: { ...head, state: fake.asleep ? 'asleep' : 'online' } });
    }

    if (rest === '/wake_up') {
      fake.waking = fake.naps;
      if (!fake.naps) fake.asleep = false;
      return say(200, { response: { ...head, state: fake.asleep ? 'asleep' : 'online' } });
    }

    const stamped = (car, at) =>
      Object.fromEntries(Object.entries(car).map(([block, fields]) => [block, { ...fields, timestamp: at }]));

    if (rest === '/vehicle_data_cached') {
      if (!has('vehicle_device_data')) return no(403, 'Unauthorized missing scopes');
      if (fake.noCopy) return no(404, 'not_found');
      const { drive_state: _drive, ...blocks } = one.copy.car;

      if (!fake.fullCopy) {
        blocks.vehicle_state = Object.fromEntries(
          Object.entries(blocks.vehicle_state).filter(([name]) => !/^odometer$|^tpms_pressure|_window$/.test(name)),
        );
      }

      return say(200, {
        response: {
          ...head,
          ...(fake.copyState && { state: fake.asleep ? 'asleep' : 'online' }),
          ...stamped(blocks, one.copy.at),
        },
      });
    }

    if (fake.asleep) return no(408, 'vehicle unavailable: vehicle is offline or asleep');

    if (rest === '/vehicle_data') {
      if (!has('vehicle_device_data')) return no(403, 'Unauthorized missing scopes');
      const place = (url.searchParams.get('endpoints') || '').split(';').includes('location_data');
      const car = structuredClone(one.car);

      if (place && !has('vehicle_location')) return no(403, 'Unauthorized missing scopes');

      if (!place) {
        delete car.drive_state.latitude;
        delete car.drive_state.longitude;
      }

      one.copy = { at: Date.now(), car: structuredClone(one.car) };
      return say(200, { response: { ...head, state: 'online', ...stamped(car, Date.now()) } });
    }

    const body = JSON.parse((await bodyOf(req)) || '{}');

    if (!has('vehicle_cmds') && !has('vehicle_charging_cmds')) return no(403, 'Unauthorized missing scopes');

    if (rest === '/signed_command') {
      if (!fake.signed) return no(422, 'Vehicle does not support the command protocol');
      const before = one.did.length;
      let bytes = carAnswers(vin, Buffer.from(body.routable_message, 'base64'));

      if (one.did.length > before && lost(req, res)) return;

      if (fake.reply && !unpack(Buffer.from(body.routable_message, 'base64')).has(14)) {
        bytes = fake.reply(bytes);
        fake.reply = null;
      }

      return say(200, { response: bytes.toString('base64') });
    }

    const plain = PLAIN[rest.replace('/command/', '')];

    if (!plain) return no(404, 'not_found');
    if (fake.signed) return no(403, 'Tesla Vehicle Command Protocol required');
    const reason = act(one, ...plain(body));

    if (!reason && lost(req, res)) return;

    return say(200, { response: { result: !reason, reason: reason || '' } });
  }

  const server = createServer((req, res) =>
    answer(req, res).catch(error => {
      console.error('[faketesla]', error);
      res.headersSent || res.writeHead(500);
      res.end();
    }),
  );

  await /** @type {Promise<void>} */ (new Promise(resolve => server.listen(0, '127.0.0.1', resolve)));
  fake.url = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`;

  fake.env = {
    TESLA_API: fake.url,
    TESLA_ACCOUNTS: fake.url,
    TESLA_TOKENS: fake.url,
    TESLA_KEYS: fake.url,
  };

  return fake;
}
