import {
  type CampaignStepKey,
  type CampaignValues,
  getBudgetRequiredChecks,
  getCouponRequiredChecks,
  isBudgetStepComplete,
  isCouponStepComplete,
  isValidTarget,
} from '@owner/api/campaign';
import type { PlatformSettings } from '@owner/api/platform';
import { isPosterComplete, isPosterTextValid } from '@owner/api/poster';

// 등록 단계. 확인(review) 단계는 저장할 입력값이 없어 CampaignValues에 없다
export type CampaignStepId = CampaignStepKey | 'review';

// 값만으로는 알 수 없는, 폼 바깥에서 진행 중인 일
export interface CampaignStepProgress {
  // 포스터를 만들고 있다. 포스터 단계는 끝나기를 기다리지 않고 넘어갈 수 있고, 확인 단계는 끝나야 활성화할 수 있다
  isPosterGenerating: boolean;
}

export interface CampaignStep {
  id: CampaignStepId;
  // /campaigns/:id/edit 아래의 경로
  path: string;
  title: string;
  // 다음 단계로 넘어갈 수 있는지. 없으면 항상 넘어갈 수 있다
  canProceed?: (
    values: CampaignValues,
    settings: PlatformSettings,
    progress: CampaignStepProgress,
  ) => boolean;
  // 하단 버튼 위에 보여줄 진행 상황 안내
  progressHint?: (
    values: CampaignValues,
    settings: PlatformSettings,
    progress: CampaignStepProgress,
  ) => string;
}

const getProgressHint = (checks: boolean[]) => {
  const filledCount = checks.filter(Boolean).length;

  return filledCount === checks.length
    ? `필수 항목 ${checks.length}개를 모두 입력했어요`
    : `필수 항목 ${checks.length}개 중 ${filledCount}개를 입력했어요`;
};

// 활성화를 요청하려면 앞 단계가 모두 채워져 있어야 한다
const isCampaignReady = (
  { budget, coupon, poster, target }: CampaignValues,
  settings: PlatformSettings,
) =>
  isCouponStepComplete(coupon) &&
  isPosterComplete(poster) &&
  isValidTarget(target) &&
  isBudgetStepComplete(budget, settings);

// 배열 순서대로 진행한다 (쿠폰 조건 -> 포스터 -> 노출 대상 -> 하루 예산과 집행 기간 -> 확인).
// 단계를 추가할 때는 이 배열과 라우터의 단계 화면에 함께 추가한다
export const campaignSteps: CampaignStep[] = [
  {
    id: 'coupon',
    path: 'coupon',
    title: '쿠폰 조건',
    canProceed: ({ coupon }) => isCouponStepComplete(coupon),
    progressHint: ({ coupon }) =>
      getProgressHint(getCouponRequiredChecks(coupon)),
  },
  {
    id: 'poster',
    path: 'poster',
    title: '포스터',
    canProceed: ({ poster }, _settings, { isPosterGenerating }) =>
      isPosterGenerating ||
      (isPosterComplete(poster) && isPosterTextValid(poster?.text ?? null)),
    progressHint: ({ poster }, _settings, { isPosterGenerating }) =>
      isPosterGenerating
        ? '포스터를 만들고 있어요. 다른 단계를 먼저 채워도 돼요'
        : poster === null
          ? '사진을 올리고 포스터를 만들어 주세요'
          : isPosterTextValid(poster.text)
            ? '포스터를 모두 채웠어요'
            : '가게명을 입력해 주세요',
  },
  { id: 'target', path: 'target', title: '노출 대상' },
  {
    id: 'budget',
    path: 'budget',
    title: '하루 예산과 집행 기간',
    canProceed: ({ budget }, settings) =>
      isBudgetStepComplete(budget, settings),
    progressHint: ({ budget }, settings) =>
      getProgressHint(getBudgetRequiredChecks(budget, settings)),
  },
  {
    id: 'review',
    path: 'review',
    title: '확인',
    canProceed: (values, settings, { isPosterGenerating }) =>
      !isPosterGenerating && isCampaignReady(values, settings),
    progressHint: (values, settings, { isPosterGenerating }) =>
      isPosterGenerating
        ? '포스터를 다 만들면 활성화를 요청할 수 있어요'
        : isCampaignReady(values, settings)
          ? '모든 단계를 채웠어요'
          : '채우지 않은 단계를 먼저 완성해 주세요',
  },
];

// 확인 단계를 뺀 나머지는 다음으로 넘어갈 때 그 단계 값을 DRAFT에 저장한다
export const isValueStep = (
  stepId: CampaignStepId,
): stepId is CampaignStepKey => stepId !== 'review';

export const getCampaignEditPath = (campaignId: string, step: CampaignStep) =>
  `/campaigns/${campaignId}/edit/${step.path}`;

// 확인 단계의 수정 링크가 붙이는 이동 상태. 이 상태로 들어온 단계는 저장하면 다음 단계 대신 확인 단계로 돌아간다
export const FROM_REVIEW_STATE = { fromReview: true };

export const isFromReview = (state: unknown) =>
  typeof state === 'object' &&
  state !== null &&
  'fromReview' in state &&
  state.fromReview === true;

// 아직 서버에 DRAFT가 없는 새 캠페인의 주소 자리 값. 1단계를 처음 저장하면 서버가 DRAFT를 만들고 ID를 준다
export const NEW_CAMPAIGN_ID = 'new';
