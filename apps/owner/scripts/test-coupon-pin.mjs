import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

// 실제 campaign.ts를 실행하되 서버 요청과 가게 조회만 교체한다
const setup = (response) => {
  const calls = [];
  const modules = {
    './client': {
      ApiError: class extends Error {},
      request: async (path, options) => {
        calls.push({ path, options });
        return response;
      },
    },
    './store': { getMyStore: async () => ({ ok: true, data: { id: '10' } }) },
  };
  const { outputText } = ts.transpileModule(
    readFileSync(new URL('../src/api/campaign.ts', import.meta.url), 'utf8'),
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

test('핀이 숫자 4자리일 때만 쿠폰 조건을 완료로 본다', () => {
  const { api } = setup();
  const isComplete = (couponPin) =>
    api.isCouponStepComplete({
      ...api.createInitialCampaignValues().coupon,
      discountValue: 1000,
      issueLimit: 10,
      couponPin,
    });

  assert.equal(isComplete('0482'), true);
  for (const pin of ['', '482', '04821', '04a2']) {
    assert.equal(isComplete(pin), false, pin);
  }
});

test('저장할 때 0으로 시작하는 핀을 문자열 그대로 보낸다', async () => {
  const { api, calls } = setup({ campaignId: 501 });
  await api.saveCouponStep({
    ...api.createInitialCampaignValues().coupon,
    couponPin: '0482',
  });

  assert.equal(calls[0].options.body.couponPin, '0482');
});

test('상세 조회의 핀으로 이어 쓸 값을 채운다', async () => {
  const { api } = setup({
    campaignId: 501,
    targetMenuId: null,
    usableStartTime: '11:30:00',
    usableEndTime: '15:00:00',
    couponPin: '0482',
    targetAgeGroups: [],
  });
  const result = await api.getCampaign('501');

  assert.equal(result.data.coupon.couponPin, '0482');
});
