// The signed commands against the numbers in Tesla's own specification (pkg/protocol/protocol.md in
// github.com/teslamotors/vehicle-command, 2026-12-07): its two test keys, its handshake and its worked AES-GCM example —
// not against this repo's own reading of them, which would agree with itself. The keys are the specification's, published
// for this; no car has them.
import assert from 'node:assert/strict';
import { createCipheriv, createHash, createHmac } from 'node:crypto';
import { test } from 'node:test';
import {
  answersTo,
  COMMANDS,
  commandRefused,
  DOMAIN,
  helloMessage,
  metadata,
  openReply,
  ownKey,
  pack,
  readReply,
  readSession,
  sharedKey,
  signCommand,
  unpack,
} from '../server/car/signed.mjs';

const hex = text => Buffer.from(text, 'hex');
const VIN = '5YJ30123456789ABC';
const EPOCH = '4c463f9cc0d3d26906e982ed224adde6';

const CLIENT_PEM = `-----BEGIN EC PRIVATE KEY-----
MHcCAQEEICU4zcKal8GcHpmmN9bPT4yXDBGLVu3h5jI+bRYsSzDboAoGCCqGSM49
AwEHoUQDQgAEsra8aMLaBmXOZWgVWUmWxiOU7di+qQX+eBp1T+aoRacUMwkC8iXp
Jp1GbgWzSZgf2p2FzCPG+0RKpztikQXcbg==
-----END EC PRIVATE KEY-----
`;

const CLIENT_PUBLIC =
  '04b2b6bc68c2da0665ce656815594996c62394edd8bea905fe781a754fe6a845a714330902f225e9269d466e05b349981fda9d85cc23c6fb444aa73b629105dc6e';

const CAR_PUBLIC =
  '04c7a1f47138486aa4729971494878d33b1a24e39571f748a6e16c5955b3d877d3a6aaa0e955166474af5d32c410f439a2234137ad1bb085fd4e8813c958f11d97';

const SHARED = '1b2fce19967b79db696f909cff89ea9a';
const UUID = hex('1588d5a30eabc6f8fc9a951b11f6fd11');
const FROM = hex('2c907bd76c640d360b3027dc7404efde');

const SESSION_INFO =
  '0806124104c7a1f47138486aa4729971494878d33b1a24e39571f748a6e16c5955b3d877d3a6aaa0e955166474af5d32c410f439a2234137ad1bb085fd4e8813c958f11d971a104c463f9cc0d3d26906e982ed224adde6255a0a0000';

const SESSION_TAG = '996c1fe38331be138f8039c194b14db2198846ed7d8251e6749284d7b32ea002';

/** The handshake's answer as the specification writes it out. */
const helloReply = (info = SESSION_INFO, tag = SESSION_TAG) =>
  pack(
    [6, pack([2, FROM])],
    [7, pack([1, DOMAIN.infotainment])],
    [13, pack([6, pack([1, hex(tag)])])],
    [15, hex(info)],
    [50, UUID],
  );

const own = ownKey(CLIENT_PEM);
const NOW = 1_700_000_000_000;

const sessionNow = () => readSession({ reply: readReply(helloReply()), own, vin: VIN, asked: UUID, now: NOW });

test('the app’s public key and the shared key are the specification’s', () => {
  assert.equal(own.publicKey.toString('hex'), CLIENT_PUBLIC);
  assert.equal(sharedKey(own, hex(CAR_PUBLIC)).toString('hex'), SHARED);
});

test('the metadata is serialized as its examples are', () => {
  const counter = Buffer.from([0, 0, 0, 100]);

  assert.equal(
    metadata([
      [2, Buffer.from('abc')],
      [5, counter],
    ]).toString('hex'),
    '0203616263050400000064ff',
  );
});

test('the handshake’s request is the example’s message', () => {
  const fields = unpack(helloMessage({ domain: DOMAIN.infotainment, own, uuid: UUID, from: FROM }));

  assert.equal(unpack(fields.get(6)).get(1), 3);
  assert.deepEqual(unpack(fields.get(7)).get(2), FROM);
  assert.equal(unpack(fields.get(14)).get(1).toString('hex'), CLIENT_PUBLIC);
  assert.deepEqual(fields.get(51), UUID);
});

test('the handshake’s answer: the tag holds, and the session is the car’s', () => {
  const session = sessionNow();

  assert.equal(session.carPublic.toString('hex'), CAR_PUBLIC);
  assert.equal(session.secret.toString('hex'), SHARED);
  assert.equal(session.epoch.toString('hex'), EPOCH);
  assert.equal(session.counter, 6);
  assert.equal(session.clock, 2650);
  assert.equal(session.zeroAt, NOW - 2650_000);
  assert.equal(session.detached, false);
});

test('an answer changed on its way, or to another question, is no session', () => {
  const said = { own, vin: VIN, asked: UUID, now: NOW };
  const moved = readReply(helloReply(SESSION_INFO.replace('0806', '0807')));

  assert.equal(readSession({ ...said, reply: moved }), null);
  assert.equal(readSession({ ...said, reply: readReply(helloReply()), asked: hex('00'.repeat(16)) }), null);
  assert.equal(readSession({ ...said, reply: readReply(helloReply()), vin: '5YJ30123456789ABD' }), null);
  assert.equal(readSession({ ...said, reply: readReply(helloReply(SESSION_INFO, '00')) }), null);
});

test('a later answer never takes the counter or the clock back in one epoch', () => {
  const session = sessionNow();

  session.counter = 40;

  const again = readSession({
    reply: readReply(helloReply()),
    own,
    vin: VIN,
    asked: UUID,
    now: NOW + 5000,
    was: session,
  });

  assert.equal(again.counter, 40);
  assert.equal(again.zeroAt, session.zeroAt, 'said five seconds late: the car’s clock did not stand still');

  const told = readSession({
    reply: readReply(helloReply()),
    own,
    vin: VIN,
    asked: UUID,
    now: NOW + 5000,
    was: session,
    anew: true,
  });

  assert.equal(told.zeroAt, session.zeroAt + 5000, 'the car said this clock was off');
  session.clock = 9999;

  assert.equal(
    readSession({ reply: readReply(helloReply()), own, vin: VIN, asked: UUID, now: NOW + 5000, was: session }),
    session,
  );
});

test('a reply is to this request, or to none', () => {
  const from = hex('11'.repeat(16));
  const [uuid, other] = [UUID, hex('22'.repeat(16))];

  const to = (address, asked, domain = 3) =>
    readReply(pack([6, pack([2, address])], [7, pack([1, domain])], [10, Buffer.alloc(0)], [50, asked]));

  const is = (reply, domain = DOMAIN.infotainment) => answersTo(reply, { from, uuid, domain });

  assert.ok(is(to(from, uuid)));
  assert.ok(!is(to(other, uuid)));
  assert.ok(!is(to(from, other)));
  assert.ok(!is(to(from, uuid, 2)), 'from another subsystem');
  assert.ok(is(to(from, other, 2), DOMAIN.locks), 'the locks’ uuid is not heeded');
  assert.ok(to(from, uuid).said, 'nothing in it, and said all the same');
  assert.ok(!readReply(pack([50, uuid])).said);
});

test('a key the car does not know is said so', () => {
  const reply = readReply(pack([7, pack([1, 3])], [15, pack([5, 1])]));

  assert.deepEqual(readSession({ reply, own, vin: VIN, asked: UUID, now: NOW }), { unknown: true });
});

test('climate on is the specification’s bytes, and the AES-GCM example’s sealing is node’s', () => {
  assert.equal(COMMANDS.climateOn().bytes.toString('hex'), '120452020801');
  assert.equal(COMMANDS.climateOff().bytes.toString('hex'), '12025200'); // the prefix of climate on, alone

  // the worked example: the metadata's string, its SHA-256 as the AAD, the ciphertext and the tag
  const beside = metadata([
    [0, Buffer.from([5])],
    [1, Buffer.from([3])],
    [2, Buffer.from(VIN)],
    [3, hex(EPOCH)],
    [4, hex('00000a5f')],
    [5, hex('00000007')],
    [7, hex('00000002')],
  ]);

  assert.equal(
    beside.toString('hex'),
    '000105010103021135594a333031323334353637383941424303104c463f9cc0d3d26906e982ed224adde6040400000a5f050400000007070400000002ff',
  );

  const cipher = createCipheriv('aes-128-gcm', hex(SHARED), hex('dbf79447fa156674dae1caed'));

  cipher.setAAD(createHash('sha256').update(beside).digest());
  assert.equal(Buffer.concat([cipher.update(hex('120452020801')), cipher.final()]).toString('hex'), '38038e8c0f2e');
  assert.equal(cipher.getAuthTag().toString('hex'), 'c228e0ff64991481db3a7bbc133696c5');
});

test('a command signed with HMAC: the counter after the car’s, ten seconds of life, the tag over both', () => {
  const session = sessionNow();

  const { bytes, request } = signCommand({
    session,
    own,
    vin: VIN,
    domain: DOMAIN.locks,
    command: COMMANDS.lock().bytes,
    uuid: UUID,
    from: FROM,
    nonce: null,
    now: NOW + 2000,
  });

  const message = unpack(bytes);
  const signature = unpack(message.get(13));
  const signed = unpack(signature.get(8));

  assert.equal(message.get(10).toString('hex'), '1001'); // UnsignedMessage { RKEAction: LOCK }
  assert.equal(message.get(52), 2);
  assert.equal(unpack(signature.get(1)).get(1).toString('hex'), CLIENT_PUBLIC);
  assert.equal(signed.get(2), 7);
  assert.equal(signed.get(3), 2650 + 2 + 10);

  const beside = hex(
    `000108010102021135594a33303132333435363738394142430310${EPOCH}040400000a66050400000007070400000002ff`,
  );

  const secret = createHmac('sha256', hex(SHARED)).update('authenticated command').digest();

  assert.deepEqual(signed.get(4), createHmac('sha256', secret).update(beside).update(hex('1001')).digest());
  assert.equal(request.length, 17); // the locks keep 16 bytes of the tag
  assert.equal(session.counter, 7);
});

test('a command sealed apart from its name: the prefix plain, the parameters not', () => {
  const session = { ...sessionNow(), detached: true };
  const nonce = hex('dbf79447fa156674dae1caed');

  const { bytes, request } = signCommand({
    session,
    own,
    vin: VIN,
    domain: DOMAIN.infotainment,
    command: COMMANDS.climateOn().bytes,
    uuid: UUID,
    from: FROM,
    nonce,
    now: NOW,
  });

  const message = unpack(bytes);
  const signed = unpack(unpack(message.get(13)).get(10));

  assert.equal(signed.get(5).toString('hex'), '12025200'); // the specification's prefix for it
  assert.equal(message.get(10).length, 2); // its payload, 0801, sealed

  const beside = hex(
    `00010a010103021135594a33303132333435363738394142430310${EPOCH}040400000a640504000000070704000000020a0412025200ff`,
  );

  const cipher = createCipheriv('aes-128-gcm', hex(SHARED), nonce);

  cipher.setAAD(createHash('sha256').update(beside).digest());
  assert.deepEqual(message.get(10), Buffer.concat([cipher.update(hex('0801')), cipher.final()]));
  assert.deepEqual(signed.get(4), cipher.getAuthTag());
  assert.equal(request[0], 10);
  assert.equal(request.length, 17);
});

test('a reply is to a request only when it says the address it was sent from', () => {
  const from = hex('22'.repeat(16));
  const asked = { from, uuid: UUID, domain: DOMAIN.locks };
  const reply = (...to) => readReply(pack(...to, [7, pack([1, DOMAIN.locks])]));

  assert.equal(answersTo(reply([6, pack([2, from])]), asked), true);
  assert.equal(answersTo(reply([6, pack([2, hex('33'.repeat(16))])]), asked), false);
  assert.equal(answersTo(reply(), asked), false);
});

test('the car’s sealed answer opens against its own request alone', () => {
  const session = sessionNow();
  const request = Buffer.concat([Buffer.from([8]), Buffer.alloc(32, 7)]);
  const nonce = Buffer.alloc(12, 1);

  const beside = metadata([
    [0, Buffer.from([9])],
    [1, Buffer.from([3])],
    [2, Buffer.from(VIN)],
    [5, hex('00000001')],
    [7, hex('00000000')],
    [8, request],
    [9, hex('00000000')],
  ]);

  const cipher = createCipheriv('aes-128-gcm', session.secret, nonce);

  cipher.setAAD(createHash('sha256').update(beside).digest());
  const plain = pack([1, pack([1, 1], [2, pack([1, Buffer.from('not_charging')])])]);
  const sealed = Buffer.concat([cipher.update(plain), cipher.final()]);

  const reply = readReply(
    pack([7, pack([1, 3])], [10, sealed], [13, pack([9, pack([1, nonce], [2, 1], [3, cipher.getAuthTag()])])]),
  );

  const opened = openReply({ reply, session, vin: VIN, request });

  assert.equal(commandRefused(DOMAIN.infotainment, opened), 'it is not charging');
  assert.throws(() => openReply({ reply, session, vin: VIN, request: Buffer.alloc(33) }));
});

test('what the car says of a command: done, refused in its words, busy', () => {
  assert.equal(commandRefused(DOMAIN.infotainment, Buffer.alloc(0)), null);
  assert.equal(commandRefused(DOMAIN.infotainment, pack([1, pack([1, 0])])), null);
  assert.equal(commandRefused(DOMAIN.locks, Buffer.alloc(0)), null);
  assert.equal(commandRefused(DOMAIN.locks, pack([46, pack([1, 2])])), 'something is open');
  assert.equal(commandRefused(DOMAIN.locks, pack([4, pack([1, 1])])), 'the car is busy');
});

test('every command is in its domain, byte for byte', () => {
  assert.equal(COMMANDS.chargeLimit({ percent: 80 }).bytes.toString('hex'), '12042a020850');
  assert.equal(COMMANDS.chargeStart().bytes.toString('hex'), '120432021200');
  assert.equal(COMMANDS.chargeStop().bytes.toString('hex'), '120432022a00');
  assert.equal(COMMANDS.windowsVent().bytes.toString('hex'), '12059202021a00');
  assert.equal(COMMANDS.windowsClose().bytes.toString('hex'), '12059202022200');
  assert.equal(COMMANDS.lock().bytes.toString('hex'), '1001');
  assert.equal(COMMANDS.unlock().bytes.toString('hex'), '1000'); // RKE_ACTION_UNLOCK is 0, and is there all the same

  // { level { TEMP_MAX {} }, driver_temp_celsius: 21, passenger_temp_celsius: 21 }
  assert.equal(
    COMMANDS.temperature({ celsius: 21 }).bytes.toString('hex'),
    '121072' + '0e2a021a00350000a8413d0000a841',
  );
});

test('what is no message is refused, not read past its end', () => {
  assert.throws(() => unpack(hex('0a05ff')));
  assert.throws(() => unpack(hex('ffffffffffffffffffffff')));
  assert.throws(() => unpack(hex('0f')));
});
