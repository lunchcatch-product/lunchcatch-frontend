import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import { Button, Toast } from '@repo/ui';

import {
  type CampaignStepKey,
  type CampaignValues,
  requestCampaignActivation,
  saveBudgetStep,
  saveCouponStep,
  savePosterStep,
  saveTargetStep,
} from '@owner/api/campaign';
import {
  type CampaignPoster,
  getCampaignPoster,
  isPosterComplete,
  isSamePoster,
  toPosterTextValues,
} from '@owner/api/poster';
import type { ApiResult } from '@owner/api/types';
import { StepActionBar } from '@owner/ui/StepActionBar/StepActionBar';
import { StepIndicator } from '@owner/ui/StepIndicator/StepIndicator';
import { TopBar } from '@owner/ui/TopBar/TopBar';

import {
  campaignSteps,
  getCampaignEditPath,
  isFromReview,
  isValueStep,
  NEW_CAMPAIGN_ID,
} from './campaignSteps';
import { useCampaignForm } from './useCampaignForm';
import {
  isPosterGenerating,
  type PosterGenerationState,
} from './usePosterGeneration';
import {
  getBalanceBlockReason,
  getRequiredPoints,
  type ReviewOutletContext,
  useReviewBalance,
} from './useReviewBalance';

const SAVE_FAILED_MESSAGE = '잠시 후 다시 시도해 주세요.';

// 만드는 중에 이전 포스터로 활성화하면 서버가 만들던 생성을 끝내(CAMPAIGN-006) 새 포스터를 잃는다
const POSTER_GENERATING_MESSAGE = '포스터를 만드는 중이에요';

// 포스터가 아직 없어 첫 생성을 기다리는 동안 포스터 단계에 보여줄 안내
const POSTER_FIRST_GENERATING_HINT =
  '포스터를 만들고 있어요. 다른 단계를 먼저 채워도 돼요';

// 포스터 단계 밖에서 생성이 끝났을 때 알린다
interface PosterNotice {
  kind: 'done' | 'failed';
  message: string;
}

// 확인 단계에서 수정하다 돌아오면 저장하지 않은 문구만 되돌린다. 그사이 생성이 끝나 서버의 포스터가 바뀌었으면
// 서버가 이미 저장한 그 포스터를 두고, 문구는 서버에 저장된 값으로 되돌린다
const restorePosterBeforeEdit = (
  before: CampaignPoster | null,
  current: CampaignPoster | null,
) =>
  current && current.html !== before?.html
    ? { ...current, text: toPosterTextValues(current.slots) }
    : before;

interface ActionError {
  title: string;
  message: string;
  // 넘기면 닫기 버튼을 두고, 닫을 때 부른다
  onClose?: () => void;
}

// 포스터 단계 밖에서 생성 상태가 바뀌었을 때 알릴 것을 정한다. 알릴 것이 없으면 undefined.
// 만들던 중에 대기로 돌아왔을 때 만든 포스터가 폼에 들어왔으면 끝났다고, 들어오지 않았으면 생성 요청을 찾지 못한 것이라 실패로 알린다.
// 포스터가 들어왔는지는 포스터 내용을 비교하지 않고 훅이 센 결과 조회 성공 횟수로 가린다
const getPosterNotice = (
  previous: { resultCount: number; status: string },
  generation: PosterGenerationState,
  requestError: string | undefined,
  resultCount: number,
  poster: CampaignPoster | null,
): PosterNotice | undefined => {
  if (generation.status === 'failed') {
    return previous.status === 'running'
      ? { kind: 'failed', message: generation.message }
      : undefined;
  }

  // 요청이 접수되기 전에 거절됐다. 거절 사유는 추적 상태와 따로 남는다
  if (previous.status === 'requesting' && requestError) {
    return { kind: 'failed', message: requestError };
  }

  if (generation.status === 'resultFailed') {
    return {
      kind: 'failed',
      message:
        '만든 포스터를 불러오지 못했어요. 포스터 단계에서 다시 불러와 주세요.',
    };
  }

  if (generation.status === 'statusUnknown') {
    return {
      kind: 'failed',
      message:
        '포스터를 다 만들었는지 확인하지 못했어요. 포스터 단계에서 다시 확인해 주세요.',
    };
  }

  if (previous.status === 'running' && generation.status === 'idle') {
    if (resultCount === previous.resultCount) {
      return {
        kind: 'failed',
        message:
          '만들던 포스터 요청을 찾지 못했어요. 포스터 단계에서 다시 만들어 주세요.',
      };
    }

    if (isPosterComplete(poster)) {
      return {
        kind: 'done',
        message: '포스터 단계에서 결과를 확인하고 문구를 고칠 수 있어요.',
      };
    }
  }

  return undefined;
};

// 현재 URL로 단계를 찾아 헤더, 단계 표시, 단계 화면, 하단 이전·다음 버튼을 조합한다.
// 다음으로 넘어갈 때마다 그 단계 값을 DRAFT에 저장해, 중간에 나가도 저장한 단계까지는 남는다.
// 마지막 확인 단계에서는 활성화를 요청하고 완료 화면으로 간다
export const CampaignFormLayout = () => {
  const navigate = useNavigate();
  const { key: locationKey, pathname, state } = useLocation();
  const {
    campaignId,
    generation,
    platformSettings,
    posterResultCount,
    reload,
    requestError,
    setPoster,
    updateStepValues,
    values,
  } = useCampaignForm();
  const [isSaving, setIsSaving] = useState(false);
  const [actionError, setActionError] = useState<ActionError>();
  const actionErrorRef = useRef<HTMLDivElement>(null);
  const [posterNotice, setPosterNotice] = useState<PosterNotice>();
  // 직전에 생성 상태가 바뀐 때의 상태와 결과 조회 성공 횟수. 상태가 바뀐 렌더에서 알림을 정하는 데 쓴다
  const [previousGeneration, setPreviousGeneration] = useState({
    resultCount: posterResultCount,
    status: generation.status,
  });
  // 확인 단계에서 수정하러 들어갈 때의 값. 저장하지 않고 확인 단계로 돌아오면 이 값으로 되돌린다
  const valuesBeforeEditRef = useRef<CampaignValues | null>(null);
  // 쿠폰 저장 뒤 포스터 재조회의 순번이다. 더 새 조회가 시작됐으면 먼저 시작한 조회의 결과는 버린다
  const posterRefillSeqRef = useRef(0);

  const currentIndex = campaignSteps.findIndex(
    (step) => getCampaignEditPath(campaignId, step) === pathname,
  );
  const currentStep = campaignSteps.at(currentIndex);
  // 확인 단계에서 수정을 눌러 들어온 단계. 저장하면 확인 단계로 바로 돌아간다
  const isEditingFromReview =
    currentStep !== undefined &&
    isFromReview(state) &&
    isValueStep(currentStep.id);
  const isReview = currentStep?.id === 'review';
  // 확인 단계에서 활성화를 요청해도 되는지 보려고 잔액을 불러온다. 확인 단계 화면도 이 값을 받아 보여준다
  const { balance, retryBalance } = useReviewBalance(isReview, locationKey);

  // 안내는 긴 폼의 맨 아래에 붙어 화면 밖일 수 있으므로 보이는 곳까지 스크롤한다.
  // 안내를 남긴 채 포스터 단계로 보내기도 하므로 단계가 바뀔 때도 맞춘다
  useEffect(() => {
    if (actionError) {
      actionErrorRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }
  }, [actionError, pathname]);

  // 이전 버튼, 상단 뒤로 가기, 브라우저 뒤로 가기 어느 쪽으로 돌아와도 고친 값을 버린다.
  // 확인 단계가 고친 값으로 한 번 그려지지 않도록 그리기 전에 되돌린다
  useLayoutEffect(() => {
    if (isEditingFromReview) {
      valuesBeforeEditRef.current ??= values;
      return;
    }

    const valuesBeforeEdit = valuesBeforeEditRef.current;

    if (isReview && valuesBeforeEdit) {
      valuesBeforeEditRef.current = null;
      updateStepValues('coupon', valuesBeforeEdit.coupon);
      updateStepValues('target', valuesBeforeEdit.target);
      updateStepValues('budget', valuesBeforeEdit.budget);
      setPoster(
        restorePosterBeforeEdit(valuesBeforeEdit.poster, values.poster),
      );
    }
  }, [isEditingFromReview, isReview, setPoster, updateStepValues, values]);

  // 다른 단계에 있는 동안 포스터 생성이 끝나거나 막히면 알린다. 포스터 단계에 있으면 그 화면이 이미 보여준다.
  // 생성 상태가 바뀐 렌더에서 한 번만 알림을 정한다
  if (previousGeneration.status !== generation.status) {
    setPreviousGeneration({
      resultCount: posterResultCount,
      status: generation.status,
    });

    const notice =
      currentStep?.id === 'poster'
        ? undefined
        : getPosterNotice(
            previousGeneration,
            generation,
            requestError,
            posterResultCount,
            values.poster,
          );

    if (notice) {
      setPosterNotice(notice);
    }
  }

  // 포스터 단계로 돌아오면 알림은 읽은 것이다. 그 단계를 떠날 때 지난 알림이 다시 뜨지 않게 지운다
  if (posterNotice && currentStep?.id === 'poster') {
    setPosterNotice(undefined);
  }

  // 새 캠페인은 1단계를 저장해야 DRAFT가 생겨 다음 단계를 저장할 수 있다
  if (
    currentIndex === -1 ||
    !currentStep ||
    (campaignId === NEW_CAMPAIGN_ID && currentIndex > 0)
  ) {
    return (
      <Navigate
        replace
        to={getCampaignEditPath(campaignId, campaignSteps[0])}
      />
    );
  }

  const previousStep =
    currentIndex > 0 ? campaignSteps.at(currentIndex - 1) : undefined;
  const nextStep = campaignSteps.at(currentIndex + 1);
  // 포스터가 아직 없는데 처음 만드는 중이면 저장할 포스터가 없어도 다음 단계로 갈 수 있다. 다 만들면 알려 준다
  const isFirstPosterGenerating =
    currentStep.id === 'poster' &&
    isPosterGenerating(generation) &&
    !isPosterComplete(values.poster);
  const canProceed =
    isFirstPosterGenerating ||
    (currentStep.canProceed?.(values, platformSettings) ?? true);
  const requiredPoints = getRequiredPoints(values.budget, platformSettings);
  // 서버는 활성화 요청에서 잔액을 검사하지 않아, 확인 단계에서 앞 단계를 다 채웠으면 잔액을 보고 화면에서 막는다.
  // 1~4단계의 저장과 다음은 잔액과 상관없이 둔다
  const balanceBlockReason =
    isReview && canProceed && requiredPoints !== null
      ? getBalanceBlockReason(balance, requiredPoints)
      : null;
  // 확인 단계에서 포스터를 만드는 중이면 끝나거나 실패할 때까지 활성화를 막는다
  const generationBlockReason =
    isReview && isPosterGenerating(generation)
      ? POSTER_GENERATING_MESSAGE
      : null;
  const canGoNext =
    canProceed && balanceBlockReason === null && generationBlockReason === null;

  const clearMessages = () => setActionError(undefined);

  // 확인 단계에서 수정하던 중 저장하지 않고 다른 길로 단계를 옮기면, 저장하지 않은 수정을 버리고 편집 전 값으로 되돌린다.
  // 되돌리지 않으면 편집 전 값이 남아, 그 뒤 저장한 값이 확인 단계에서 옛 값으로 보인다
  const discardReviewEdit = () => {
    const valuesBeforeEdit = valuesBeforeEditRef.current;

    if (!valuesBeforeEdit) {
      return;
    }

    valuesBeforeEditRef.current = null;
    updateStepValues('coupon', valuesBeforeEdit.coupon);
    updateStepValues('target', valuesBeforeEdit.target);
    updateStepValues('budget', valuesBeforeEdit.budget);
    setPoster(restorePosterBeforeEdit(valuesBeforeEdit.poster, values.poster));
  };

  // 알림을 닫고 포스터 단계로 돌아간다. 확인 단계에서 왔어도 포스터를 본 뒤 순서대로 다시 밟는다
  const goToPosterStep = () => {
    const posterStep = campaignSteps.find(({ id }) => id === 'poster');

    discardReviewEdit();
    setPosterNotice(undefined);

    if (posterStep) {
      navigate(getCampaignEditPath(campaignId, posterStep));
    }
  };

  const goPrevious = () => {
    clearMessages();

    // 확인 단계에서 들어왔으면 저장하지 않고 그 확인 단계 기록으로 돌아간다
    if (isEditingFromReview) {
      navigate(-1);
      return;
    }

    // 첫 단계에서 뒤로 가면 저장하지 않고 목록으로 돌아간다. 이미 저장한 단계는 DRAFT에 남는다
    navigate(
      previousStep
        ? getCampaignEditPath(campaignId, previousStep)
        : '/campaigns',
    );
  };

  // 3·4단계 저장 응답은 서버에 저장된 현재 값이라 그 값으로 입력값을 맞춘다
  const applySavedValues = <TStepKey extends 'target' | 'budget'>(
    stepKey: TStepKey,
    result: ApiResult<CampaignValues[TStepKey]>,
  ): ApiResult<string> => {
    if (!result.ok) {
      return result;
    }

    updateStepValues(stepKey, result.data);

    return { ok: true, data: campaignId };
  };

  // 단계 값을 저장하고 이어 갈 캠페인 ID를 돌려준다. 1단계는 서버가 DRAFT의 ID를 정한다
  const saveCurrentStep = async (
    stepKey: CampaignStepKey,
  ): Promise<ApiResult<string>> => {
    if (stepKey === 'coupon') {
      // 저장하는 동안 먼저 시작한 조회가 도착해도 반영하지 않게 저장 전에 순번을 올린다
      posterRefillSeqRef.current += 1;
      const result = await saveCouponStep(values.coupon);

      // 서버는 쿠폰 조건을 저장하면서 생성 포스터의 할인과 시간 글자를 새 조건으로 다시 채운다.
      // 폼에 포스터가 있으면 그 포스터를 다시 불러와, 옛 슬롯과 견주는 안내와 다음 저장의 기준이 새 값을 쓰게 한다.
      // 저장 흐름과 단계 이동은 기다리지 않는다. 기다리는 동안 이전 버튼을 눌러도 뒤늦게 이동이 다시 일어나지 않게 하기 위해서다.
      // 저장이 실패해도 이 저장 때문에 버려진 앞선 조회가 있을 수 있어 같은 캠페인의 포스터를 다시 불러온다.
      // 다시 채운 포스터는 이미 서버에 저장돼 있으므로 불러오지 못해도 저장 결과는 바꾸지 않는다
      if (values.poster) {
        const startedFrom = values.poster;
        const seq = posterRefillSeqRef.current;

        void getCampaignPoster(result.ok ? result.data : campaignId).then(
          (refilled) => {
            if (
              seq !== posterRefillSeqRef.current ||
              !refilled.ok ||
              !refilled.data
            ) {
              return;
            }

            const { poster } = refilled.data;

            // 조회를 시작한 뒤 문구 저장이나 생성 완료로 포스터(ID, HTML, 슬롯)가 이미 바뀌었으면 늦게 온 조회로 덮지 않는다.
            // 아직 저장하지 않고 고친 문구가 있으면 그 문구는 남긴다
            setPoster((prev) => {
              if (
                !prev ||
                prev.posterId !== startedFrom.posterId ||
                prev.html !== startedFrom.html ||
                JSON.stringify(prev.slots) !== JSON.stringify(startedFrom.slots)
              ) {
                return prev;
              }

              return JSON.stringify(prev.text) !==
                JSON.stringify(toPosterTextValues(prev.slots))
                ? { ...poster, text: prev.text }
                : poster;
            });
          },
        );
      }

      return result;
    }

    if (stepKey === 'target') {
      return applySavedValues(
        'target',
        await saveTargetStep(campaignId, values.target),
      );
    }

    if (stepKey === 'budget') {
      return applySavedValues(
        'budget',
        await saveBudgetStep(campaignId, values.budget),
      );
    }

    // 남은 단계는 2단계 포스터다. 저장한 슬롯을 다음 저장의 기준으로 쓰게 폼에 넣는다.
    // 응답을 기다리는 동안 문구를 더 고쳤으면 그 문구는 남긴다
    const sentPoster = values.poster;
    const result = await savePosterStep(campaignId, sentPoster);

    if (!result.ok) {
      return result;
    }

    // 응답을 기다리는 동안 생성이 끝나 새 포스터가 폼에 들어왔으면 그 포스터를 응답으로 덮지 않는다.
    // 서버에 저장되지 않은 문구는 폼에 남아 있어 다음 저장이 다시 보낸다
    setPoster((prev) => {
      if (prev && sentPoster && !isSamePoster(prev, sentPoster)) {
        return prev;
      }

      return prev && prev.text !== sentPoster?.text
        ? { ...result.data, text: prev.text }
        : result.data;
    });

    return { ok: true, data: campaignId };
  };

  const requestActivation = async () => {
    setIsSaving(true);
    const result = await requestCampaignActivation(campaignId);
    setIsSaving(false);

    if (!result.ok) {
      const title = '활성화를 요청하지 못했습니다';
      const message = result.message ?? SAVE_FAILED_MESSAGE;

      // 저장된 포스터가 없으면 안내를 남긴 채 포스터 단계로 보낸다
      const posterStep = campaignSteps.find(({ id }) => id === 'poster');

      if (result.code === 'POSTER-020' && posterStep) {
        setActionError({ title, message });
        navigate(getCampaignEditPath(campaignId, posterStep));
        return;
      }

      // 자동 검수에 실패해 작성 중으로 남았다. 사진을 바꿔야 통과하면 사유를 남긴 채 포스터 단계로 보내고,
      // 검수 도구 장애처럼 다시 요청하면 되는 실패는 확인 단계에 남긴다
      const moderationTitle = '포스터가 검수를 통과하지 못했습니다';

      if (result.code === 'MODERATION_FIX_POSTER' && posterStep) {
        setActionError({ title: moderationTitle, message });
        navigate(getCampaignEditPath(campaignId, posterStep));
        return;
      }

      if (result.code === 'MODERATION_RETRY') {
        setActionError({ title: moderationTitle, message });
        return;
      }

      // 그사이 상태가 바뀌었거나 캠페인을 찾을 수 없다. 안내를 읽고 닫으면 캠페인을 다시 불러온다
      if (result.code === 'CAMPAIGN-006' || result.code === 'CAMPAIGN-005') {
        setActionError({
          title,
          message,
          onClose: () => {
            clearMessages();
            reload();
          },
        });
        return;
      }

      setActionError({ title, message });
      return;
    }

    // 완료 화면에서 뒤로 가도 이미 요청한 등록 화면으로 돌아오지 않게 기록을 바꿔치기한다
    navigate(`/campaigns/${campaignId}/complete`, { replace: true });
  };

  const handleNext = async () => {
    if (!canGoNext || isSaving) {
      return;
    }

    clearMessages();

    if (!nextStep) {
      await requestActivation();
      return;
    }

    if (!isValueStep(currentStep.id) || isFirstPosterGenerating) {
      discardReviewEdit();
      navigate(getCampaignEditPath(campaignId, nextStep));
      return;
    }

    setIsSaving(true);
    const result = await saveCurrentStep(currentStep.id);
    setIsSaving(false);

    if (!result.ok) {
      setActionError({
        title: '저장하지 못했습니다',
        message: result.message ?? SAVE_FAILED_MESSAGE,
      });
      return;
    }

    // 확인 단계에서 들어왔으면 그 확인 단계 기록으로 돌아가, 뒤로 가기로 수정 화면에 다시 오지 않게 한다
    if (isEditingFromReview) {
      // 저장한 값이라 확인 단계로 돌아가도 되돌리지 않는다
      valuesBeforeEditRef.current = null;
      navigate(-1);
      return;
    }

    // 1단계를 처음 저장하면 서버가 만든 DRAFT의 ID로 이어 간다. 뒤로 가기로 ID 없는 1단계에 돌아오지 않게 기록을 바꿔치기한다
    navigate(getCampaignEditPath(result.data, nextStep), {
      replace: campaignId === NEW_CAMPAIGN_ID,
    });
  };

  return (
    <>
      {/* 내용을 스크롤해도 제목과 진행 막대가 위에 붙어 있도록 고정한다 */}
      <div className="sticky top-0 z-10">
        <TopBar
          onBack={goPrevious}
          title="캠페인 만들기"
          trailing={
            // 진행 막대가 스크린 리더에 단계를 알리므로 숫자는 화면에만 보여준다
            <span aria-hidden="true" className="type-caption text-text-primary">
              <span className="font-semibold">{currentIndex + 1}</span> /{' '}
              {campaignSteps.length}
            </span>
          }
        />
        <StepIndicator
          current={currentIndex + 1}
          label="캠페인 등록 진행 단계"
          total={campaignSteps.length}
          variant="attached"
        />
      </div>
      {/* flex-1로 남은 높이를 채워, 내용이 짧아도 하단 버튼이 화면 아래에 붙게 한다 */}
      <main className="flex flex-1 flex-col gap-4 pt-5 pb-6">
        {posterNotice && currentStep.id !== 'poster' && (
          <div className="flex flex-col gap-2 px-page">
            <Toast
              description={posterNotice.message}
              onClose={() => setPosterNotice(undefined)}
              style={{ maxWidth: 'none' }}
              title={
                posterNotice.kind === 'done'
                  ? '포스터를 다 만들었어요'
                  : '포스터를 만들지 못했어요'
              }
              variant={posterNotice.kind === 'done' ? 'success' : 'danger'}
            />
            {/* 저장하는 동안에는 되돌리고 이동하면 저장 응답과 어긋나므로 저장이 끝날 때까지 막는다 */}
            <Button
              disabled={isSaving}
              onClick={goToPosterStep}
              variant="secondary"
            >
              포스터 단계로 돌아가기
            </Button>
          </div>
        )}
        <h2 className="px-page text-h2-mobile font-bold text-text-primary">
          {currentStep.title}
        </h2>
        <Outlet
          context={{ balance, retryBalance } satisfies ReviewOutletContext}
        />
        {actionError && (
          <div className="scroll-mb-32 px-page" ref={actionErrorRef}>
            <Toast
              description={actionError.message}
              onClose={actionError.onClose}
              style={{ maxWidth: 'none' }}
              title={actionError.title}
              variant="danger"
            />
          </div>
        )}
      </main>
      <StepActionBar
        hint={
          generationBlockReason ??
          (isFirstPosterGenerating ? POSTER_FIRST_GENERATING_HINT : null) ??
          balanceBlockReason ??
          currentStep.progressHint?.(values, platformSettings)
        }
        isNextDisabled={!canGoNext}
        isNextLoading={isSaving}
        nextLabel={
          isEditingFromReview ? '저장' : nextStep ? '다음' : '활성화 요청'
        }
        onNext={handleNext}
        // 확인 단계에서 들어온 1단계는 이전 버튼으로 확인 단계에 돌아갈 수 있게 둔다
        onPrevious={
          previousStep || isEditingFromReview ? goPrevious : undefined
        }
      />
    </>
  );
};
