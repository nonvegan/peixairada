// A command the car itself checks (2026-12-07): Tesla's Vehicle Command Protocol, written here with node:crypto rather
// than run beside the server as Tesla's own proxy, a Go program. The app's private key and the car's public one make a
// shared key (ECDH on P-256); a handshake gives the car's clock and its counter for this key; a command is then signed
// for that car, that subsystem (its *domain*), that second and that counter, so nothing on its way — Tesla's servers
// included — can change it, send it twice or send it to another car. Pure: bytes in, bytes out, the clock and the
// randomness handed in, so the specification's own worked examples hold it (test/car-signed.test.mjs). The messages are
// protobuf, of which this writes and reads only the few fields it needs (`pack`, `unpack`). The specification is
// pkg/protocol/protocol.md in github.com/teslamotors/vehicle-command; the field numbers are its .proto files'.
import {
  createCipheriv,
  createDecipheriv,
  createECDH,
  createHash,
  createHmac,
  createPrivateKey,
  timingSafeEqual,
} from 'node:crypto';
import { reasonOf } from './said.mjs';

export const DOMAIN = { locks: 2, infotainment: 3 }; // VEHICLE_SECURITY, INFOTAINMENT: each its own key, clock and counter
export const COMMAND_LIVES_S = 10; // how long the car takes a command for, after it was signed

const SIGNED_BY = { hmacInfo: 6, hmac: 8, gcmReply: 9, gcmDetached: 10 }; // Signatures.SignatureType

const TAG = {
  type: 0,
  domain: 1,
  vin: 2,
  epoch: 3,
  expires: 4,
  counter: 5,
  challenge: 6,
  flags: 7,
  request: 8,
  fault: 9,
};

const TAG_PREFIX = 10;
const FLAG_ENCRYPT_REPLY = 2; // 1 << FLAG_ENCRYPT_RESPONSE: a car on 2024.38 or later seals its answer

// ---- protobuf ---------------------------------------------------------------------------------------------------------
function varint(value) {
  const bytes = [];
  let rest = value >>> 0;

  do {
    bytes.push((rest & 0x7f) | (rest > 0x7f ? 0x80 : 0));
    rest >>>= 7;
  } while (rest);

  return Buffer.from(bytes);
}

const key = (field, wire) => varint((field << 3) | wire);

/** A message from its fields, in the order given: a Buffer is bytes or a message, a number a varint, `{fixed32}` and
 *  `{float}` four bytes; null or undefined is a field not set. */
export function pack(...fields) {
  return Buffer.concat(
    fields.map(([field, value]) => {
      if (value == null) return Buffer.alloc(0);
      if (Buffer.isBuffer(value)) return Buffer.concat([key(field, 2), varint(value.length), value]);
      if (typeof value === 'number') return Buffer.concat([key(field, 0), varint(value)]);
      const four = Buffer.alloc(4);

      if ('float' in value) four.writeFloatLE(value.float);
      else four.writeUInt32LE(value.fixed32 >>> 0);
      return Buffer.concat([key(field, 5), four]);
    }),
  );
}

/** A message's fields: number → its last value, a Buffer for bytes, a number for the rest. Throws on what is no message. */
export function unpack(bytes) {
  const fields = new Map();
  let at = 0;

  const number = () => {
    let value = 0n;

    for (let shift = 0n; ; shift += 7n) {
      if (at >= bytes.length || shift > 63n) throw new Error('not a protobuf message');
      const byte = bytes[at++];

      value |= BigInt(byte & 0x7f) << shift;
      if (byte < 0x80) return Number(value);
    }
  };

  const take = length => {
    if (at + length > bytes.length) throw new Error('not a protobuf message');
    at += length;
    return bytes.subarray(at - length, at);
  };

  while (at < bytes.length) {
    const head = number();
    const wire = head & 7;
    const field = Math.floor(head / 8);

    if (wire === 0) fields.set(field, number());
    else if (wire === 2) fields.set(field, Buffer.from(take(number())));
    else if (wire === 5) fields.set(field, take(4).readUInt32LE());
    else if (wire === 1) fields.set(field, Number(take(8).readBigUInt64LE()));
    else throw new Error('not a protobuf message');
  }

  return fields;
}

const inner = (fields, field) => {
  const bytes = fields.get(field);

  return Buffer.isBuffer(bytes) ? unpack(bytes) : new Map();
};

const bytesAt = (fields, field) => (Buffer.isBuffer(fields.get(field)) ? fields.get(field) : Buffer.alloc(0));
const numberAt = (fields, field) => (typeof fields.get(field) === 'number' ? fields.get(field) : 0);

// ---- what is signed beside the command --------------------------------------------------------------------------------
/** The metadata, in its tags' order: a tag, a length, a value each — a number as a byte or as four —, then 0xff. */
export function metadata(items) {
  const parts = items.map(([tag, value]) => {
    if (value.length > 255) throw new Error('a metadata value is too long');
    return Buffer.concat([Buffer.from([tag, value.length]), value]);
  });

  return Buffer.concat([...parts, Buffer.from([0xff])]);
}

const four = value => {
  const bytes = Buffer.alloc(4);

  bytes.writeUInt32BE(value >>> 0);
  return bytes;
};

const one = value => Buffer.from([value]);
const sha256 = bytes => createHash('sha256').update(bytes).digest();
const hmac = (secret, ...parts) => parts.reduce((mac, part) => mac.update(part), createHmac('sha256', secret)).digest();
const equal = (left, right) => left.length === right.length && timingSafeEqual(left, right);

const seal = (secret, nonce, aad, plain) => {
  const cipher = createCipheriv('aes-128-gcm', secret, nonce);

  cipher.setAAD(aad);
  const sealed = Buffer.concat([cipher.update(plain), cipher.final()]);

  return { sealed, tag: cipher.getAuthTag() };
};

const unseal = (secret, nonce, aad, sealed, tag) => {
  const decipher = createDecipheriv('aes-128-gcm', secret, nonce, { authTagLength: 16 });

  decipher.setAAD(aad);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(sealed), decipher.final()]);
};

// ---- the two keys -------------------------------------------------------------------------------------------------------
/** The app's key pair from its private PEM: the scalar's ECDH, and the public half as the 65 bytes 04 x y. */
export function ownKey(pem) {
  const jwk = createPrivateKey(pem).export({ format: 'jwk' });

  if (jwk.crv !== 'P-256') throw new Error('the private key is not a prime256v1 one');
  const ecdh = createECDH('prime256v1');

  ecdh.setPrivateKey(Buffer.from(jwk.d, 'base64url'));
  return { ecdh, publicKey: ecdh.getPublicKey() };
}

/** K: the first 16 bytes of the SHA-1 of the shared point's x, for AES-GCM and every HMAC. */
export const sharedKey = (own, carPublic) =>
  createHash('sha1').update(own.ecdh.computeSecret(carPublic)).digest().subarray(0, 16);

// ---- the handshake ------------------------------------------------------------------------------------------------------
/** Who are you, what time is it there, where is the counter: the one message sent unsigned. */
export const helloMessage = ({ domain, own, uuid, from }) =>
  pack(
    [6, pack([1, domain])],
    [7, pack([2, from])],
    [14, pack([1, own.publicKey])], // a challenge of its own is not asked: the uuid is one
    [51, uuid],
  );

/** A reply, its envelope open: the fault (0 none), the session said in it, its signature and its payload. */
export function readReply(bytes) {
  const fields = unpack(bytes);
  const status = inner(fields, 12);
  const signature = inner(fields, 13);

  return {
    domain: numberAt(inner(fields, 7), 1),
    to: bytesAt(inner(fields, 6), 2), // the address the request was sent from
    asked: bytesAt(fields, 50), // the request's uuid
    payload: bytesAt(fields, 10),
    fault: numberAt(status, 2),
    busy: numberAt(status, 1) === 1,
    failed: numberAt(status, 1) === 2, // with a fault, or nobody says what became of it
    said: fields.has(10),
    session: fields.has(15) ? bytesAt(fields, 15) : null,
    sessionTag: bytesAt(inner(signature, 6), 1),
    sealed: signature.has(9) ? inner(signature, 9) : null,
    flags: numberAt(fields, 52),
  };
}

/** Whether a reply is to this very request: by the address each one is sent from, which has to be said (Tesla's own client
 *  lets one without go by), and by its uuid, which the locks may leave out. */
export const answersTo = (reply, { from, uuid, domain }) =>
  (!reply.domain || reply.domain === domain) &&
  reply.to.equals(from) &&
  (domain === DOMAIN.locks || !reply.asked.length || reply.asked.equals(uuid));

/** The session a reply carries, its tag checked: the car's public key, its clock and counter. `asked` is the uuid of the
 *  message it answers. Null for one not the car's; `{unknown: true}` when the car does not know the app's key. `was` is
 *  the session held: its counter never goes back within an epoch, nor its clock, nor the moment the epoch began, which a
 *  slow answer says late — but for one that comes with *your clock is off* (`anew`). */
export function readSession({ reply, own, vin, asked, now, was = null, anew = false }) {
  if (!reply.session) return null;
  const said = unpack(reply.session);

  if (numberAt(said, 5) === 1) return { unknown: true };
  const carPublic = bytesAt(said, 2);

  if (carPublic.length !== 65 || carPublic[0] !== 4) return null;
  let secret;

  try {
    secret = sharedKey(own, carPublic);
  } catch {
    return null; // not a point on the curve
  }

  const expected = hmac(
    hmac(secret, 'session info'),
    metadata([
      [TAG.type, one(SIGNED_BY.hmacInfo)],
      [TAG.vin, Buffer.from(vin)],
      [TAG.challenge, asked],
    ]),
    reply.session,
  );

  if (!equal(expected, reply.sessionTag)) return null;
  const epoch = bytesAt(said, 3);
  const clock = numberAt(said, 4);
  const counter = numberAt(said, 1);
  const sameEpoch = !!was && was.epoch.equals(epoch) && was.carPublic.equals(carPublic);

  if (sameEpoch && clock < was.clock) return was;

  return {
    carPublic,
    secret,
    epoch,
    clock,
    // when the car's epoch began, on this clock
    zeroAt: sameEpoch && !anew ? Math.min(was.zeroAt, now - clock * 1000) : now - clock * 1000,
    counter: sameEpoch ? Math.max(counter, was.counter) : counter,
    detached: !!(numberAt(said, 7) & 1),
  };
}

// ---- a command ----------------------------------------------------------------------------------------------------------
/** A command's plain prefix and the parameters under it: Tesla reads which command it is (the scopes you granted are
 *  checked there), not what it says. Two messages deep, the infotainment's: Action → vehicleAction → the command. */
function splitCommand(command) {
  const numbers = [];
  let rest = command;

  for (let depth = 0; depth < 2; depth++) {
    const fields = unpack(rest);
    const [[field, value] = []] = fields;

    if (fields.size !== 1 || !Buffer.isBuffer(value)) throw new Error('not a command of one message in another');
    numbers.unshift(field);
    rest = value;
  }

  return { prefix: numbers.reduce((prefix, field) => pack([field, prefix]), Buffer.alloc(0)), parameters: rest };
}

/** A command signed for one car, one domain, one counter and COMMAND_LIVES_S seconds. The session's counter moves.
 *  Returns the message's bytes and what its answer is sealed against. */
export function signCommand({ session, own, vin, domain, command, uuid, from, nonce, now }) {
  const counter = ++session.counter;
  const expires = Math.floor((now + COMMAND_LIVES_S * 1000 - session.zeroAt) / 1000);
  const detached = session.detached && domain === DOMAIN.infotainment;

  const signedBeside = (type, ...more) =>
    metadata([
      [TAG.type, one(type)],
      [TAG.domain, one(domain)],
      [TAG.vin, Buffer.from(vin)],
      [TAG.epoch, session.epoch],
      [TAG.expires, four(expires)],
      [TAG.counter, four(counter)],
      [TAG.flags, four(FLAG_ENCRYPT_REPLY)],
      ...more,
    ]);

  let payload = command;
  let signature;
  let type;
  let tag;

  if (detached) {
    type = SIGNED_BY.gcmDetached;
    const { prefix, parameters } = splitCommand(command);
    const aad = sha256(signedBeside(type, [TAG_PREFIX, prefix]));
    const { sealed, tag: made } = seal(session.secret, nonce, aad, parameters);

    tag = made;
    payload = sealed;
    signature = [10, pack([1, nonce], [2, counter], [3, { fixed32: expires }], [4, tag], [5, prefix])];
  } else {
    type = SIGNED_BY.hmac;
    tag = hmac(hmac(session.secret, 'authenticated command'), signedBeside(type), command);
    signature = [8, pack([1, session.epoch], [2, counter], [3, { fixed32: expires }], [4, tag])];
  }

  return {
    bytes: pack(
      [6, pack([1, domain])],
      [7, pack([2, from])],
      [10, payload],
      [13, pack([1, pack([1, own.publicKey])], signature)],
      [51, uuid],
      [52, FLAG_ENCRYPT_REPLY],
    ),
    // the locks' domain keeps 16 bytes of a tag, the memory it has
    request: Buffer.concat([one(type), domain === DOMAIN.locks ? tag.subarray(0, 16) : tag]),
  };
}

/** A reply's payload: as it is, or unsealed against the request it answers. Throws for one sealed for something else. */
export function openReply({ reply, session, vin, request }) {
  if (!reply.sealed) return reply.payload;
  const nonce = bytesAt(reply.sealed, 1);
  const tag = bytesAt(reply.sealed, 3);

  if (nonce.length !== 12 || tag.length !== 16) throw new Error('the car’s answer is not sealed as one');

  const aad = sha256(
    metadata([
      [TAG.type, one(SIGNED_BY.gcmReply)],
      [TAG.domain, one(reply.domain)],
      [TAG.vin, Buffer.from(vin)],
      [TAG.counter, four(numberAt(reply.sealed, 2))],
      [TAG.flags, four(reply.flags)],
      [TAG.request, request],
      [TAG.fault, four(reply.fault)],
    ]),
  );

  return unseal(session.secret, nonce, aad, reply.payload, tag);
}

// ---- what the board can ask ------------------------------------------------------------------------------------------------
const action = (field, body) => pack([2, pack([field, body])]); // CarServer.Action { vehicleAction { <command> } }
const nothing = Buffer.alloc(0);

/** Each command as the car reads it: its domain and its bytes. */
export const COMMANDS = {
  climateOn: () => ({ domain: DOMAIN.infotainment, bytes: action(10, pack([1, 1])) }),
  climateOff: () => ({ domain: DOMAIN.infotainment, bytes: action(10, nothing) }),
  // both front seats at one temperature; TEMP_MAX beside it as Tesla's own client sends it
  temperature: ({ celsius }) => ({
    domain: DOMAIN.infotainment,
    bytes: action(14, pack([5, pack([3, nothing])], [6, { float: celsius }], [7, { float: celsius }])),
  }),
  chargeStart: () => ({ domain: DOMAIN.infotainment, bytes: action(6, pack([2, nothing])) }),
  chargeStop: () => ({ domain: DOMAIN.infotainment, bytes: action(6, pack([5, nothing])) }),
  chargeLimit: ({ percent }) => ({ domain: DOMAIN.infotainment, bytes: action(5, pack([1, percent])) }),
  windowsVent: () => ({ domain: DOMAIN.infotainment, bytes: action(34, pack([3, nothing])) }),
  windowsClose: () => ({ domain: DOMAIN.infotainment, bytes: action(34, pack([4, nothing])) }),
  lock: () => ({ domain: DOMAIN.locks, bytes: pack([2, 1]) }), // RKE_ACTION_LOCK
  unlock: () => ({ domain: DOMAIN.locks, bytes: pack([2, 0]) }), // RKE_ACTION_UNLOCK: a 0 that has to be written out
};

const LOCKS_SAID = {
  2: 'something is open',
  3: 'it is on already',
  4: 'the car does not take that now',
  5: 'the car is not in park',
  6: 'the car does not let this key do that',
};

/** What the car answered, once unsealed: null when it was done, else its words. */
export function commandRefused(domain, payload) {
  const fields = unpack(payload);

  if (domain === DOMAIN.infotainment) {
    const status = inner(fields, 1);

    if (numberAt(status, 1) !== 1) return null;
    return reasonOf(bytesAt(inner(status, 2), 1).toString('utf8')) || 'the car did not do it';
  }

  if (fields.has(46)) return LOCKS_SAID[numberAt(inner(fields, 46), 1)] || 'the car did not do it';
  const status = inner(fields, 4);

  if (numberAt(status, 1) === 1) return 'the car is busy';
  return numberAt(status, 1) === 2 && !status.has(2) ? 'the car did not do it' : null;
}

// MessageFault_E: what the board can do about each. None of `busy` and `stale` did the command, by Tesla's own client
// (`retriableErrors`, pkg/protocol/error.go), which sends it again as the board does; and each of the board's sets how
// something stands, so a second is the first over again
export const FAULT = {
  busy: new Set([1, 2, 11]), // busy, nothing answered inside the car, still booting: again in a moment
  stale: new Set([5, 6, 15, 17, 20, 26]), // the session here is behind the car's: the one in the answer, and again
  clock: new Set([17, 20]), // of those, the ones that say this clock's reckoning is off
  unsure: new Set([25]), // done, and its answer too long to send
  unknownKey: new Set([3, 4]),
};

export const FAULT_SAID = {
  7: 'the car does not let this key do that',
  9: 'the car does not know that command',
  14: 'the car has no room for another key',
  21: 'remote access is off in the car (Controls › Safety › Allow Mobile Access)',
  23: 'the car wants Tesla’s own app for that',
};
