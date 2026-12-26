import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

class ApiError extends Error {
  constructor(status, code, retryAfterSeconds = null) {
    super(code);
    Object.assign(this, { status, code, retryAfterSeconds });
  }
}

// 실제 coupon.ts를 실행하되 서버 요청만 교체한다
const setup = (respond) => {
  const calls = [];
  const modules = {
    './client': {
      ApiError,
      request: async (path, options) => {
        calls.push({ path, options });
        return respond();
      },
    },
  };
  const { outputText } = ts.transpileModule(
    readFileSync(new URL('../src/api/coupon.ts', import.meta.url), 'utf8'),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  );
  const api = {};
  new Function('exports', 'require', outputText)(
    api,
    (path) => modules[path] ?? {},
  );
  return { api, calls };
};

const rejectWith = (error) =>
  setup(() => {
    throw error;
  }).api.redeemCoupon(1001, '0482');

test('0으로 시작하는 핀을 문자열 그대로 보내고 사용 결과를 돌려준다', async () => {
  const useTime = '2026-09-30T12:30:00+09:00';
  const { api, calls } = setup(() => ({ discountAmount: 3000, useTime }));

  assert.deepEqual(await api.redeemCoupon(1001, '0482'), {
    status: 'used',
    discountAmount: 3000,
    useTime,
  });
  assert.equal(calls[0].path, '/v1/coupons/1001:redeem');
  assert.deepEqual(calls[0].options, {
    method: 'POST',
    body: { couponPin: '0482' },
  });
});

test('서버가 거절한 이유를 결과로 구분한다', async () => {
  for (const [status, code, expected] of [
    [422, 'COUPON-014', 'wrongPin'],
    [409, 'COUPON-012', 'alreadyUsed'],
    [409, 'COUPON-002', 'notUsable'],
    [403, 'COUPON-011', 'notUsable'],
    [403, 'COUPON-003', 'accountUnavailable'],
  ]) {
    assert.deepEqual(
      await rejectWith(new ApiError(status, code)),
      { status: expected },
      code,
    );
  }
});

test('횟수를 넘으면 기다릴 시간을 알려주고, 헤더가 없으면 5분으로 본다', async () => {
  assert.deepEqual(await rejectWith(new ApiError(429, 'COUPON-015', 42)), {
    status: 'rateLimited',
    retryAfterSeconds: 42,
  });
  assert.deepEqual(await rejectWith(new ApiError(429, 'COUPON-015')), {
    status: 'rateLimited',
    retryAfterSeconds: 300,
  });
});

test('서버 오류와 응답 없음은 다시 시도하도록 그대로 던진다', async () => {
  await assert.rejects(rejectWith(new ApiError(500, 'COMMON-001')), ApiError);
  await assert.rejects(rejectWith(new TypeError('Failed to fetch')), TypeError);
});
