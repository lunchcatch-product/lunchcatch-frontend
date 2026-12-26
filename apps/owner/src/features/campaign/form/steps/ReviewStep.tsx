import { type ReactNode, useEffect, useEffectEvent, useState } from 'react';
import { Link, useOutletContext } from 'react-router';
import { Info, RotateCw } from 'lucide-react';

import {
  isBudgetStepComplete,
  isCouponStepComplete,
  ISSUE_OPEN_TIME,
  isValidTarget,
} from '@owner/api/campaign';
import {
  type CampaignPoster,
  getCampaignPoster,
  isPosterComplete,
  type SavedPoster,
} from '@owner/api/poster';
import { getMyStore, type StoreMenu } from '@owner/api/store';
import {
  formatDiscount,
  formatNumber,
  formatPeriod,
  formatPoints,
  getPeriodDays,
} from '@owner/ui/campaignFormat';

import {
  formatAgeGroups,
  formatGender,
  formatRadius,
  getDiscountTargetValue,
} from '../../campaignFormat';
import { CouponPinValue } from '../../CouponPinValue';
import { DetailNote, DetailRow } from '../../detail/DetailSection';
import { PosterPreview } from '../../PosterPreview';
import {
  type CampaignStep,
  campaignSteps,
  FROM_REVIEW_STATE,
  getCampaignEditPath,
} from '../campaignSteps';
import { PointSummary } from '../PointSummary';
import { useCampaignForm } from '../useCampaignForm';
import { isPosterGenerating } from '../usePosterGeneration';
import type { ReviewOutletContext } from '../useReviewBalance';

const POSTER_PREVIEW_WIDTH = 200;

// 불러오는 중이면 undefined, 실패하면 null
type Loadable<T> = T | null | undefined;

interface ReviewSectionProps {
  step: CampaignStep;
  campaignId: string;
  isComplete: boolean;
  children: ReactNode;
}

// 단계별 입력 요약 카드. 제목 옆 수정 링크로 그 단계로 가고, 저장하면 확인 단계로 돌아온다
const ReviewSection = ({
  campaignId,
  children,
  isComplete,
  step,
}: ReviewSectionProps) => (
  <section className="rounded-xl border border-border-subtle bg-bg-surface p-4">
    <div className="flex items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 text-body-mobile font-bold text-text-primary">
        {step.title}
        {!isComplete && (
          <span className="rounded-full bg-status-danger-bg px-2 py-0.5 text-caption-mobile font-medium text-status-danger-fg">
            채우지 않음
          </span>
        )}
      </h3>
      <Link
        aria-label={`${step.title} 수정`}
        className="-mr-2 flex h-9 items-center rounded-full px-2 text-body-sm-mobile font-semibold text-text-brand focus-visible:outline-2 focus-visible:outline-action-primary"
        state={FROM_REVIEW_STATE}
        to={getCampaignEditPath(campaignId, step)}
      >
        수정
      </Link>
    </div>
    {children}
  </section>
);

const findStep = (id: CampaignStep['id']) =>
  campaignSteps.find((step) => step.id === id) as CampaignStep;

// 등록 5단계: 앞 단계 입력을 한눈에 확인하고, 잔액을 안내한 뒤 활성화를 요청한다
export const ReviewStep = () => {
  const { campaignId, generation, platformSettings, setPoster, values } =
    useCampaignForm();
  const { budget, coupon, poster, target } = values;
  const posterId = poster?.posterId;
  const posterHtml = poster?.html;
  // 할인 대상의 메뉴 이름에 쓴다
  const [menus, setMenus] = useState<Loadable<StoreMenu[]>>();
  // 서버가 만든 완성 포스터. 아직 만들지 않았으면 'none'
  const [savedPoster, setSavedPoster] =
    useState<Loadable<SavedPoster | 'none'>>();
  // savedPoster를 불러온 때의 폼 포스터 HTML. 그 뒤 생성이 끝나 폼의 포스터가 바뀌었으면 불러온 포스터가 옛것이다
  const [fetchedForHtml, setFetchedForHtml] = useState<string>();
  // 이 화면에 들어올 때의 폼 포스터 HTML. 그대로면 쿠폰 저장 뒤 재조회가 실패해 옛 HTML일 수 있어 대신 보여주지 않는다
  const [enteredHtml] = useState(posterHtml);
  // 값이 바뀌면 서버 포스터를 다시 불러온다
  const [posterRequestId, setPosterRequestId] = useState(0);
  // 활성화 조건은 폼의 포스터를 읽는다. 생성이 끝났는데 결과 조회가 중단돼 폼에 포스터가 없으면, 서버에서 받은 완성 포스터를 폼에 넣어
  // 미리보기에는 보이는데 단계는 미완성이라 활성화가 막히는 어긋남을 없앤다. 폼에 이미 포스터가 있으면 건드리지 않는다.
  // 폼의 setPoster는 그릴 때마다 새로 만들어져 effect 이벤트로 감싼다
  const adoptSavedPoster = useEffectEvent((saved: CampaignPoster) =>
    setPoster((prev) => prev ?? saved),
  );
  // 활성화를 막을지 판단하는 레이아웃이 불러온 잔액을 그대로 보여준다
  const { balance, retryBalance } = useOutletContext<ReviewOutletContext>();

  useEffect(() => {
    let ignore = false;

    getMyStore().then((result) => {
      if (!ignore) {
        setMenus(result.ok ? result.data.menus : null);
      }
    });

    // 응답 전에 화면을 벗어나면 결과를 버린다
    return () => {
      ignore = true;
    };
  }, [campaignId]);

  // 들어올 때 한 번만 보면 이 화면에서 생성이 끝나도 옛 포스터가 남는다. 폼의 포스터가 바뀌면 서버의 포스터를 다시 불러온다
  useEffect(() => {
    let ignore = false;

    getCampaignPoster(campaignId).then((result) => {
      if (!ignore) {
        setSavedPoster(result.ok ? (result.data ?? 'none') : null);
        setFetchedForHtml(posterHtml);

        if (result.ok && result.data) {
          adoptSavedPoster(result.data.poster);
        }
      }
    });

    return () => {
      ignore = true;
    };
  }, [campaignId, posterId, posterHtml, posterRequestId]);

  // 불러온 포스터가 폼의 포스터보다 새로우면 그것을 보여준다. 아니면(다시 불러오는 중이거나 실패했으면) 이 화면에 있는 동안
  // 생성이 끝나 폼에 들어온 서버 포스터를 대신 보여준다. 들어올 때부터 있던 폼 포스터는 옛것일 수 있어 대신 쓰지 않는다
  const fetchedHtml =
    savedPoster && savedPoster !== 'none' ? savedPoster.html : undefined;
  const previewHtml =
    fetchedHtml && (fetchedForHtml === posterHtml || !posterHtml)
      ? fetchedHtml
      : posterHtml !== enteredHtml
        ? posterHtml
        : undefined;

  const discountTarget = getDiscountTargetValue(coupon, menus);
  const isBudgetComplete = isBudgetStepComplete(budget, platformSettings);
  const periodDays = isBudgetComplete
    ? getPeriodDays(budget.startDate, budget.endDate)
    : 0;

  return (
    <div className="flex flex-col gap-3 px-page">
      <p className="mb-2 text-body-sm-mobile break-keep text-text-secondary">
        입력한 내용을 확인하고 활성화를 요청해 주세요.
      </p>

      <ReviewSection
        campaignId={campaignId}
        isComplete={isCouponStepComplete(coupon)}
        step={findStep('coupon')}
      >
        <dl className="mt-3 flex flex-col gap-2.5">
          <DetailRow
            isMuted={discountTarget?.isMuted}
            label="할인 대상"
            value={discountTarget?.text}
          />
          <DetailRow
            isHighlighted
            label="할인"
            value={formatDiscount(coupon)}
          />
          <DetailRow
            label="하루 선착순 수량"
            value={
              coupon.issueLimit !== null &&
              `${formatNumber(coupon.issueLimit)}장`
            }
          />
          <DetailRow label="선착순 오픈" value={`매일 ${ISSUE_OPEN_TIME}`} />
          <DetailRow
            label="사용 가능 시간"
            value={`매일 ${coupon.usableFrom} ~ ${coupon.usableUntil}`}
          />
          <DetailRow
            label="쿠폰 핀 번호"
            value={
              coupon.couponPin && (
                <CouponPinValue couponPin={coupon.couponPin} />
              )
            }
          />
          {coupon.minOrderAmount !== null && (
            <DetailRow
              label="최소 주문 금액"
              value={`${formatNumber(coupon.minOrderAmount)}원 이상`}
            />
          )}
          {coupon.notice && (
            <DetailNote label="유의사항" value={coupon.notice} />
          )}
        </dl>
      </ReviewSection>

      <ReviewSection
        campaignId={campaignId}
        isComplete={isPosterComplete(poster)}
        step={findStep('poster')}
      >
        {/* 2단계에서 입력한 글이 아니라 서버가 만든 포스터를 보여준다. 서버가 아직 글을 받지 않아 글이 다를 수 있다 */}
        {isPosterGenerating(generation) && (
          <p
            className="mt-3 text-caption-mobile break-keep text-status-warning-fg"
            role="status"
          >
            포스터를 만드는 중이에요. 끝나면 새 포스터로 바뀌고, 그때까지
            활성화를 요청할 수 없어요.
          </p>
        )}
        {previewHtml ? (
          <div className="mt-3 flex justify-center">
            <div className="overflow-hidden rounded-lg border border-border-subtle">
              <PosterPreview html={previewHtml} width={POSTER_PREVIEW_WIDTH} />
            </div>
          </div>
        ) : (
          <div className="mt-3 flex items-center justify-between gap-2">
            <p className="text-body-sm-mobile text-text-secondary">
              {savedPoster === undefined
                ? '포스터를 불러오는 중이에요'
                : savedPoster === null
                  ? '포스터를 불러오지 못했어요'
                  : '아직 포스터를 만들지 않았어요'}
            </p>
            {savedPoster === null && (
              <button
                className="flex h-11 shrink-0 items-center gap-1 rounded-full px-2 text-caption-mobile font-semibold text-text-primary hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-action-primary"
                onClick={() => {
                  setSavedPoster(undefined);
                  setPosterRequestId((id) => id + 1);
                }}
                type="button"
              >
                <RotateCw aria-hidden="true" className="size-3.5" />
                다시 시도
              </button>
            )}
          </div>
        )}
      </ReviewSection>

      <ReviewSection
        campaignId={campaignId}
        isComplete={isValidTarget(target)}
        step={findStep('target')}
      >
        <dl className="mt-3 flex flex-col gap-2.5">
          <DetailRow
            label="노출 반경"
            value={`가게 반경 ${formatRadius(target.radius)}`}
          />
          <DetailRow label="성별" value={formatGender(target.gender)} />
          <DetailRow label="연령대" value={formatAgeGroups(target.ageGroups)} />
        </dl>
      </ReviewSection>

      <ReviewSection
        campaignId={campaignId}
        isComplete={isBudgetComplete}
        step={findStep('budget')}
      >
        <dl className="mt-3 flex flex-col gap-2.5">
          <DetailRow
            label="하루 예산"
            value={
              budget.dailyBudget !== null && formatPoints(budget.dailyBudget)
            }
          />
          <DetailRow
            label="집행 기간"
            value={
              isBudgetComplete &&
              `${formatPeriod(budget.startDate, budget.endDate)} (${periodDays}일)`
            }
          />
        </dl>
      </ReviewSection>

      {isBudgetComplete && budget.dailyBudget !== null && (
        <PointSummary
          balance={balance}
          onRetry={retryBalance}
          requiredPoints={budget.dailyBudget * periodDays}
          step="review"
        />
      )}

      <p className="flex gap-1.5 rounded-xl bg-surface-subtle px-4 py-3 text-caption-mobile break-keep text-text-primary">
        <Info
          aria-hidden="true"
          className="mt-0.5 size-3.5 shrink-0 text-text-secondary"
        />
        활성화를 요청하면 대기 중 상태가 되고, 집행 시작일 00:00부터 피드에
        노출돼요.
      </p>
    </div>
  );
};
