import { INestApplication, VersioningType } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { IgnoredPrefix } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { ADMIN_EMAIL, ADMIN_PASSWORD } from '../prisma/seed';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/core/database/prisma.service';
import type { AlarmReceipt } from '../src/modules/alarms/alarms.service';
import { CctvCaptureService } from '../src/modules/alarms/cctv-capture.service';
import type { KnownEpcCheckResult } from '../src/modules/anti-theft/anti-theft.service';

const PREFIXES_URL = '/api/v1/anti-theft/ignored-prefixes';
const CHECK_URL = '/api/v1/anti-theft/known-epcs/check';
const ALARMS_URL = '/api/v1/alarms';
const TRANSACTIONS_URL = '/api/v1/transactions';
const MISSING_ID = '00000000-0000-4000-8000-000000000000';
const PREFIX_KEYS = ['createdAt', 'id', 'note', 'prefix', 'updatedAt'];
const PREFIX_LENGTH = 16;
const EPC_LENGTH = 24;

type ApiBody<T> = { statusCode: number; message: string; data: T };
type ErrorBody = { statusCode: number; message: string | string[]; error: string };
type Paginated<T> = { data: T[]; meta: { total: number; page: number; limit: number; lastPage: number } };

function randomHex(length: number): string {
  return crypto.randomUUID().replaceAll('-', '').slice(0, length).toUpperCase();
}

function dataOf<T>(response: request.Response): T {
  return (response.body as ApiBody<T>).data;
}

describe('Ignored prefixes (e2e)', () => {
  const captureSnapshot = jest.fn();
  const usedPrefixes: string[] = [];
  const usedEpcs: string[] = [];
  const postedSaleIds: string[] = [];

  let app: INestApplication<App>;
  let server: ReturnType<INestApplication<App>['getHttpServer']>;
  let prisma: PrismaService;
  let token = '';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(CctvCaptureService)
      .useValue({ captureSnapshot })
      .compile();

    app = moduleFixture.createNestApplication<INestApplication<App>>();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    await app.init();
    server = app.getHttpServer();
    prisma = app.get(PrismaService);

    const login = await request(server)
      .post('/api/v1/auth/login')
      .send({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD })
      .expect(201);
    token = dataOf<{ accessToken: string }>(login).accessToken;
  });

  beforeEach(() => {
    captureSnapshot.mockReset();
    captureSnapshot.mockResolvedValue(null);
  });

  afterAll(async () => {
    await prisma.ignoredPrefix.deleteMany({ where: { prefix: { in: usedPrefixes } } });
    await prisma.alarmEvent.deleteMany({ where: { epc: { in: usedEpcs } } });
    await prisma.transaction.deleteMany({ where: { id: { in: postedSaleIds } } });
    await prisma.knownEpc.deleteMany({ where: { epc: { in: usedEpcs } } });
    await app.close();
  });

  describe('CRUD', () => {
    it('requires a JWT on every route', async () => {
      const prefix = newPrefix();

      await request(server).get(PREFIXES_URL).expect(401);
      await request(server).get(`${PREFIXES_URL}/${MISSING_ID}`).expect(401);
      await request(server).post(PREFIXES_URL).send({ prefix }).expect(401);
      await request(server).patch(`${PREFIXES_URL}/${MISSING_ID}`).send({ prefix }).expect(401);
      await request(server).delete(`${PREFIXES_URL}/${MISSING_ID}`).expect(401);

      expect(await prisma.ignoredPrefix.count({ where: { prefix } })).toBe(0);
    });

    it('creates a prefix and stores it normalized', async () => {
      const prefix = newPrefix();
      const typed = ` ${prefix.slice(0, 4)} ${prefix.slice(4).toLowerCase()} `;

      const response = await createPrefix({ prefix: typed, note: '  Uniqlo ' }).expect(201);

      expect(response.body).toMatchObject({ statusCode: 201, message: 'Success' });
      const created = dataOf<IgnoredPrefix>(response);
      expect(Object.keys(created).sort()).toEqual(PREFIX_KEYS);
      expect(created).toMatchObject({ prefix, note: 'Uniqlo' });

      const stored = await prisma.ignoredPrefix.findUniqueOrThrow({ where: { id: created.id } });
      expect(stored).toMatchObject({ prefix, note: 'Uniqlo' });
    });

    it('stores a missing or blank note as null', async () => {
      const withoutNote = await createPrefix({ prefix: newPrefix() }).expect(201);
      const blankNote = await createPrefix({ prefix: newPrefix(), note: '   ' }).expect(201);

      expect(dataOf<IgnoredPrefix>(withoutNote).note).toBeNull();
      expect(dataOf<IgnoredPrefix>(blankNote).note).toBeNull();
    });

    it('returns 409 for a prefix that differs only in case or spaces, and keeps the first one', async () => {
      const prefix = newPrefix();
      await createPrefix({ prefix, note: 'First' }).expect(201);

      const response = await createPrefix({ prefix: ` ${prefix.toLowerCase()} `, note: 'Second' }).expect(409);

      expect((response.body as ErrorBody).message).toBe(`Prefix "${prefix}" is already on the ignore list.`);
      expect(await prisma.ignoredPrefix.findMany({ where: { prefix }, select: { note: true } })).toEqual([{ note: 'First' }]);
    });

    it('lets only one of several simultaneous creates win', async () => {
      const prefix = newPrefix();

      const responses = await Promise.all(Array.from({ length: 5 }, () => createPrefix({ prefix })));

      expect(responses.map((response) => response.status).sort()).toEqual([201, 409, 409, 409, 409]);
    });

    it.each([
      ['a missing prefix', {}, 'Prefix is required.'],
      ['an empty prefix', { prefix: '' }, 'Prefix is required.'],
      ['only whitespace', { prefix: ' \t ' }, 'Prefix is required.'],
      ['non-hex letters', { prefix: 'E280ZZ' }, 'Prefix must contain only hexadecimal characters (0-9, A-F).'],
      ['a 0x marker', { prefix: '0xE280' }, 'Prefix must contain only hexadecimal characters (0-9, A-F).'],
      ['punctuation', { prefix: 'E280-1170' }, 'Prefix must contain only hexadecimal characters (0-9, A-F).'],
      ['a wildcard', { prefix: 'E280%' }, 'Prefix must contain only hexadecimal characters (0-9, A-F).'],
      ['a number', { prefix: 2801170 }, 'Prefix must be text.'],
      ['null', { prefix: null }, 'Prefix must be text.'],
      ['a prefix longer than any EPC', { prefix: 'A'.repeat(129) }, 'Prefix must be 128 characters or fewer.'],
      ['a note that is too long', { prefix: 'ABCDEF', note: 'x'.repeat(301) }, 'Note must be 300 characters or fewer.'],
      ['a note that is not text', { prefix: 'ABCDEF', note: 7 }, 'Note must be text.'],
      ['an unknown field', { prefix: 'ABCDEF', store: 'Uniqlo' }, 'property store should not exist'],
    ])('rejects %s with 400 and writes nothing', async (_label, body, message) => {
      const before = await prisma.ignoredPrefix.count();

      const response = await createPrefix(body).expect(400);

      expect((response.body as ErrorBody).message).toContain(message);
      expect(await prisma.ignoredPrefix.count()).toBe(before);
    });

    it('gets one prefix and lists prefixes in order', async () => {
      const stem = newPrefix();
      const second = dataOf<IgnoredPrefix>(await createPrefix({ prefix: track(`${stem}B`) }).expect(201));
      const first = dataOf<IgnoredPrefix>(await createPrefix({ prefix: track(`${stem}A`) }).expect(201));

      const one = await request(server).get(`${PREFIXES_URL}/${first.id}`).set(auth()).expect(200);
      expect(dataOf<IgnoredPrefix>(one)).toEqual(first);

      const list = await request(server).get(PREFIXES_URL).query({ limit: 50 }).set(auth()).expect(200);
      const page = dataOf<Paginated<IgnoredPrefix>>(list);
      expect(page.meta).toMatchObject({ page: 1, limit: 50 });
      expect(page.data.filter((item) => item.prefix.startsWith(stem)).map((item) => item.id)).toEqual([first.id, second.id]);
    });

    it('patches the prefix and the note, and leaves omitted fields alone', async () => {
      const created = dataOf<IgnoredPrefix>(await createPrefix({ prefix: newPrefix(), note: 'Uniqlo' }).expect(201));
      const nextPrefix = newPrefix();

      const renamed = await patchPrefix(created.id, { prefix: nextPrefix.toLowerCase() }).expect(200);
      expect(dataOf<IgnoredPrefix>(renamed)).toMatchObject({ id: created.id, prefix: nextPrefix, note: 'Uniqlo' });

      const renoted = await patchPrefix(created.id, { note: 'GU' }).expect(200);
      expect(dataOf<IgnoredPrefix>(renoted)).toMatchObject({ prefix: nextPrefix, note: 'GU' });

      const cleared = await patchPrefix(created.id, { note: '' }).expect(200);
      expect(dataOf<IgnoredPrefix>(cleared)).toMatchObject({ prefix: nextPrefix, note: null });

      const samePrefix = await patchPrefix(created.id, { prefix: nextPrefix }).expect(200);
      expect(dataOf<IgnoredPrefix>(samePrefix).prefix).toBe(nextPrefix);
    });

    it('rejects a patch to a taken, empty, non-hex or null prefix and changes nothing', async () => {
      const taken = newPrefix();
      await createPrefix({ prefix: taken }).expect(201);
      const created = dataOf<IgnoredPrefix>(await createPrefix({ prefix: newPrefix() }).expect(201));

      await patchPrefix(created.id, { prefix: taken.toLowerCase() }).expect(409);
      await patchPrefix(created.id, { prefix: '  ' }).expect(400);
      await patchPrefix(created.id, { prefix: 'XYZ' }).expect(400);
      const nullPrefix = await patchPrefix(created.id, { prefix: null }).expect(400);
      expect((nullPrefix.body as ErrorBody).message).toContain('Prefix must be text.');

      const stored = await prisma.ignoredPrefix.findUniqueOrThrow({ where: { id: created.id } });
      expect(stored.prefix).toBe(created.prefix);
    });

    it('deletes a prefix and returns it', async () => {
      const created = dataOf<IgnoredPrefix>(await createPrefix({ prefix: newPrefix() }).expect(201));

      const deleted = await request(server).delete(`${PREFIXES_URL}/${created.id}`).set(auth()).expect(200);

      expect(dataOf<IgnoredPrefix>(deleted)).toEqual(created);
      await request(server).get(`${PREFIXES_URL}/${created.id}`).set(auth()).expect(404);
      await request(server).delete(`${PREFIXES_URL}/${created.id}`).set(auth()).expect(404);
    });

    it('returns 404 for an unknown id and 400 for an id that is not a UUID', async () => {
      await request(server).get(`${PREFIXES_URL}/${MISSING_ID}`).set(auth()).expect(404);
      await patchPrefix(MISSING_ID, { note: 'x' }).expect(404);
      await request(server).delete(`${PREFIXES_URL}/${MISSING_ID}`).set(auth()).expect(404);
      await request(server).get(`${PREFIXES_URL}/not-a-uuid`).set(auth()).expect(400);
    });

    it.each(['', 'e280', 'E2 80', 'XYZ'])('the database itself refuses the un-normalized prefix "%s"', async (prefix) => {
      await expect(prisma.ignoredPrefix.create({ data: { prefix } })).rejects.toThrow();
    });
  });

  describe('POST known-epcs/check', () => {
    it('answers ignored true for a matching EPC and false otherwise, next to sold', async () => {
      const prefix = newPrefix();
      const ignoredEpc = epcWith(prefix);
      const ignoredSoldEpc = epcWith(prefix);
      const soldEpc = epcWith(randomHex(PREFIX_LENGTH));
      const unsoldEpc = epcWith(randomHex(PREFIX_LENGTH));
      await prisma.knownEpc.createMany({ data: [{ epc: soldEpc }, { epc: ignoredSoldEpc }] });
      await createPrefix({ prefix, note: 'Uniqlo' }).expect(201);

      const response = await checkEpcs([ignoredEpc, soldEpc, unsoldEpc, ignoredSoldEpc]).expect(200);

      expect(response.body).toEqual({
        statusCode: 200,
        message: 'Success',
        data: {
          results: [
            { epc: ignoredEpc, sold: false, ignored: true },
            { epc: soldEpc, sold: true, ignored: false },
            { epc: unsoldEpc, sold: false, ignored: false },
            { epc: ignoredSoldEpc, sold: true, ignored: true },
          ],
        },
      });
    });

    it('matches however the EPC is written, and only at the start', async () => {
      const prefix = newPrefix();
      const epc = epcWith(prefix);
      const containsPrefix = trackEpc(`${prefix[0] === '0' ? '1' : '0'}${prefix}${randomHex(EPC_LENGTH - PREFIX_LENGTH - 1)}`);
      await createPrefix({ prefix }).expect(201);

      const response = await checkEpcs([` ${epc.slice(0, 6)} ${epc.slice(6).toLowerCase()}`, containsPrefix]).expect(200);

      expect(resultsOf(response)).toEqual([
        { epc, sold: false, ignored: true },
        { epc: containsPrefix, sold: false, ignored: false },
      ]);
    });

    it('follows every create, patch and delete at once', async () => {
      const prefix = newPrefix();
      const nextPrefix = newPrefix();
      const epc = epcWith(prefix);
      const nextEpc = epcWith(nextPrefix);
      expect(await ignoredFlags([epc, nextEpc])).toEqual([false, false]);

      const created = dataOf<IgnoredPrefix>(await createPrefix({ prefix }).expect(201));
      expect(await ignoredFlags([epc, nextEpc])).toEqual([true, false]);

      await patchPrefix(created.id, { prefix: nextPrefix }).expect(200);
      expect(await ignoredFlags([epc, nextEpc])).toEqual([false, true]);

      await request(server).delete(`${PREFIXES_URL}/${created.id}`).set(auth()).expect(200);
      expect(await ignoredFlags([epc, nextEpc])).toEqual([false, false]);
    });
  });

  describe('POST alarms', () => {
    it('answers ignored_prefix with no alarm row and no capture, however the EPC is written', async () => {
      const prefix = newPrefix();
      const epc = epcWith(prefix);
      await createPrefix({ prefix }).expect(201);

      const response = await postAlarm(epc).expect(200);
      const spaced = await postAlarm(` ${epc.slice(0, 8)} ${epc.slice(8).toLowerCase()} `).expect(200);

      expect(response.body).toEqual({
        statusCode: 200,
        message: 'Success',
        data: {
          ok: true,
          outcome: 'ignored_prefix',
          message: 'EPC prefix is on the ignore list',
          id: null,
          captured: false,
        },
      });
      expect(dataOf<AlarmReceipt>(spaced).outcome).toBe('ignored_prefix');
      expect(await prisma.alarmEvent.count({ where: { epc } })).toBe(0);
      expect(captureSnapshot).not.toHaveBeenCalled();
    });

    it('checks the prefix before the sold list', async () => {
      const prefix = newPrefix();
      const epc = epcWith(prefix);
      await prisma.knownEpc.create({ data: { epc } });
      await createPrefix({ prefix }).expect(201);

      const response = await postAlarm(epc).expect(200);

      expect(dataOf<AlarmReceipt>(response).outcome).toBe('ignored_prefix');
    });

    it('checks the prefix before the cooldown, and alarms again once the prefix is removed', async () => {
      const prefix = newPrefix();
      const epc = epcWith(prefix);
      const alarm = dataOf<AlarmReceipt>(await postAlarm(epc).expect(201));
      const created = dataOf<IgnoredPrefix>(await createPrefix({ prefix }).expect(201));

      const ignored = dataOf<AlarmReceipt>(await postAlarm(epc).expect(200));
      expect(ignored).toMatchObject({ outcome: 'ignored_prefix', id: null });

      await request(server).delete(`${PREFIXES_URL}/${created.id}`).set(auth()).expect(200);
      const duplicate = dataOf<AlarmReceipt>(await postAlarm(epc).expect(200));
      expect(duplicate).toMatchObject({ outcome: 'duplicate', id: alarm.id });
      expect(await prisma.alarmEvent.count({ where: { epc } })).toBe(1);
    });

    it('still alarms and captures for an unsold EPC that matches no prefix', async () => {
      await createPrefix({ prefix: newPrefix() }).expect(201);
      const epc = epcWith(randomHex(PREFIX_LENGTH));

      const response = await postAlarm(epc).expect(201);

      expect(dataOf<AlarmReceipt>(response).outcome).toBe('alarm_created');
      expect(await prisma.alarmEvent.count({ where: { epc } })).toBe(1);
      expect(captureSnapshot).toHaveBeenCalledTimes(1);
    });
  });

  describe('sales', () => {
    it('records a sale with a matching EPC as usual, and never writes the prefix to the sold list', async () => {
      const prefix = newPrefix();
      const matchingEpc = epcWith(prefix);
      const otherEpc = epcWith(randomHex(PREFIX_LENGTH));
      await createPrefix({ prefix }).expect(201);

      const sale = await request(server)
        .post(TRANSACTIONS_URL)
        .send({
          clientTransactionId: crypto.randomUUID(),
          storeCode: 'PREFIX-TEST',
          deviceId: 'POS-TEST',
          startedAt: '2026-11-30T02:00:00.000Z',
          endedAt: '2026-11-30T02:01:00.000Z',
          tags: [matchingEpc, otherEpc].map((epc) => ({ epc, scannedAt: '2026-11-30T02:00:30.000Z' })),
        })
        .expect(201);

      const recorded = dataOf<{ id: string; itemCount: number; alreadySoldEpcs: string[] }>(sale);
      postedSaleIds.push(recorded.id);
      expect(recorded).toMatchObject({ itemCount: 2, alreadySoldEpcs: [] });
      const tags = await prisma.transactionTag.findMany({ where: { transactionId: recorded.id }, select: { epc: true } });
      expect(tags.map((tag) => tag.epc).sort()).toEqual([matchingEpc, otherEpc].sort());

      const known = await request(server).get('/api/v1/anti-theft/known-epcs').expect(200);
      const { knownEpcs } = dataOf<{ knownEpcs: string[] }>(known);
      expect(knownEpcs).toEqual(expect.arrayContaining([matchingEpc, otherEpc]));
      expect(knownEpcs).not.toContain(prefix);
      expect(await prisma.knownEpc.count({ where: { epc: { in: usedPrefixes } } })).toBe(0);
    });
  });

  function auth(): { Authorization: string } {
    return { Authorization: `Bearer ${token}` };
  }

  function track(prefix: string): string {
    usedPrefixes.push(prefix);
    return prefix;
  }

  // Long and random, so no other test's EPC can start with it.
  function newPrefix(): string {
    return track(randomHex(PREFIX_LENGTH));
  }

  function trackEpc(epc: string): string {
    usedEpcs.push(epc);
    return epc;
  }

  function epcWith(prefix: string): string {
    return trackEpc(`${prefix}${randomHex(EPC_LENGTH - prefix.length)}`);
  }

  function createPrefix(body: object) {
    return request(server).post(PREFIXES_URL).set(auth()).send(body);
  }

  function patchPrefix(id: string, body: object) {
    return request(server).patch(`${PREFIXES_URL}/${id}`).set(auth()).send(body);
  }

  function checkEpcs(epcs: string[]) {
    return request(server).post(CHECK_URL).send({ epcs });
  }

  function resultsOf(response: request.Response): KnownEpcCheckResult[] {
    return dataOf<{ results: KnownEpcCheckResult[] }>(response).results;
  }

  async function ignoredFlags(epcs: string[]): Promise<boolean[]> {
    return resultsOf(await checkEpcs(epcs).expect(200)).map((result) => result.ignored);
  }

  function postAlarm(epc: string) {
    return request(server).post(ALARMS_URL).send({ epc, readerName: 'GATE-1' });
  }
});
