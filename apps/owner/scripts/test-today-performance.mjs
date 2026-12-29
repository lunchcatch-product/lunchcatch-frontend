import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const TODAY = '2026-12-28';

// 실제 campaign.ts를 실행하되 서버 요청과 오늘 날짜만 교체한다
const getToday = async (spendItems) => {
  const modules = {
    './client': {
      ApiError: class extends Error {},
      request: async (path) =>
        path.includes('/spend-summary')
          ? { items: spendItems }
          : { issuedCount: 24, usedCount: 12 },
    },
    './report': { getKstToday: () => TODAY },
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

  return api.getCampaignTodayPerformance({
    id: '12',
    status: 'ACTIVE',
    budget: { dailyBudget: 10000, startDate: TODAY, endDate: TODAY },
  });
};

test('오늘 실적에 이 캠페인의 과금된 노출 수를 넣는다', async () => {
  const { data } = await getToday([
    { campaignId: 7, impressionCount: 5, spentPoint: 50, reservedPoint: 100 },
    {
      campaignId: 12,
      impressionCount: 280,
      spentPoint: 2800,
      reservedPoint: 10000,
    },
  ]);

  assert.deepEqual(data, {
    issuedCount: 24,
    redeemedCount: 12,
    billedImpressionCount: 280,
    reservedPoints: 10000,
    spentPoints: 2800,
  });
});

test('소진이 없어 줄이 오지 않으면 과금된 노출을 0으로 본다', async () => {
  const { data } = await getToday([]);

  assert.equal(data.billedImpressionCount, 0);
});
