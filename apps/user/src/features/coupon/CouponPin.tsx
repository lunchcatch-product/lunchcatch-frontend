import { type FormEvent, useEffect, useRef, useState } from 'react';
import { CircleCheck, Clock, LockKeyhole, Store, X } from 'lucide-react';

import { getNow } from '@user/api/clock';
import { type Coupon, fetchCoupon, redeemCoupon } from '@user/api/coupon';
import ActionButton from '@user/ui/ActionButton/ActionButton';

import {
  formatClock,
  formatDiscount,
  formatPrice,
  formatTarget,
  formatUsableTime,
} from './couponFormat';

const TICK_MS = 1000;
const PIN_LENGTH = 4;

// 다시 입력할 수 있을 때까지 남은 시간을 04:52 모양으로 바꾼다. 마지막 1초까지 보이도록 올림한다
const formatSeconds = (remainingMs: number) => {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
};

// 사용 시작까지 남은 시간을 01:24:32 모양으로 바꾼다
const formatHms = (remainingMs: number) => {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  return [
    Math.floor(totalSeconds / 3600),
    Math.floor((totalSeconds % 3600) / 60),
    totalSeconds % 60,
  ]
    .map((value) => String(value).padStart(2, '0'))
    .join(':');
};

const formatDateTime = (isoString: string) =>
  new Date(isoString).toLocaleString('ko-KR', {
    day: 'numeric',
    hour: '2-digit',
    hour12: false,
    minute: '2-digit',
    month: 'long',
  });

interface PinFormProps {
  coupon: Coupon;
  now: number;
  onCouponChange: (coupon: Coupon) => void;
}

// 가게 직원이 손님 휴대폰에 핀을 입력하는 칸. 핀은 이 화면에만 두고 저장하거나 기록하지 않는다
const PinForm = ({ coupon, now, onCouponChange }: PinFormProps) => {
  const [pin, setPin] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // 횟수를 넘겨 다시 입력할 수 있는 시각
  const [lockedUntil, setLockedUntil] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const isLocked = now < lockedUntil;
  const message = isLocked
    ? '입력 횟수를 넘었어요. 잠시 뒤에 다시 입력해 주세요'
    : errorMessage;

  const submit = async () => {
    const result = await redeemCoupon(coupon.memberCouponId, pin);

    switch (result.status) {
      case 'used':
        onCouponChange({
          ...coupon,
          state: 'USED',
          discountAmount: result.discountAmount,
          useTime: result.useTime,
        });
        return;
      case 'alreadyUsed':
        // 앞선 요청이 성공했는데 응답만 받지 못했을 수 있어 사용 완료로 바꾼다. 사용 시각은 조회되면 함께 보여준다
        onCouponChange(
          await fetchCoupon(coupon.memberCouponId).catch((): Coupon => ({
            ...coupon,
            state: 'USED',
          })),
        );
        return;
      case 'rateLimited':
        setPin('');
        setLockedUntil(getNow() + result.retryAfterSeconds * 1000);
        return;
      case 'wrongPin':
        setPin('');
        setErrorMessage('핀 번호가 맞지 않아요. 다시 입력해 주세요');
        inputRef.current?.focus();
        return;
      case 'notUsable':
        setPin('');
        setErrorMessage('지금은 사용할 수 없는 쿠폰이에요');
        return;
      case 'accountUnavailable':
        setPin('');
        setErrorMessage('지금 계정으로는 쿠폰을 사용할 수 없어요');
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isSubmitting || isLocked || pin.length !== PIN_LENGTH) return;

    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      await submit();
    } catch {
      // 핀을 남겨 두어 직원을 다시 부르지 않고 그대로 다시 보낼 수 있게 한다
      setErrorMessage(
        '사용 처리를 확인하지 못했어요. 다시 눌러도 두 번 사용되지 않아요',
      );
    }
    setIsSubmitting(false);
  };

  return (
    <form
      className="flex flex-col items-center gap-4 py-2 text-center"
      onSubmit={handleSubmit}
    >
      <div className="flex flex-col gap-1">
        <p className="text-h3-mobile font-bold text-text-primary">
          직원에게 화면을 보여 주세요
        </p>
        <p className="text-caption-mobile text-text-secondary">
          가게 직원이 핀 번호 4자리를 입력하면 쿠폰이 사용돼요
        </p>
      </div>
      {/* type="password"면 브라우저가 핀을 저장하겠냐고 물어, 글자만 점으로 가린다 */}
      <input
        aria-describedby="coupon-pin-message"
        aria-invalid={message !== null}
        aria-label="핀 번호 4자리"
        autoComplete="off"
        className="h-16 w-48 rounded-xl border border-border-subtle bg-bg-surface pl-[0.4em] text-center text-display-mobile font-bold tracking-[0.4em] text-text-primary [-webkit-text-security:disc] focus:border-action-primary focus:outline-none disabled:bg-surface-subtle aria-invalid:border-status-danger-border"
        disabled={isLocked}
        inputMode="numeric"
        onChange={(event) => {
          setPin(event.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH));
          setErrorMessage(null);
        }}
        readOnly={isSubmitting}
        ref={inputRef}
        value={pin}
      />
      {/* 안내가 나타나도 버튼이 밀리지 않게 자리를 비워 둔다 */}
      <p
        className="min-h-5 text-caption-mobile break-keep text-status-danger-fg tabular-nums"
        id="coupon-pin-message"
        role="alert"
      >
        {message}
        {/* 1초마다 바뀌는 시간은 화면 낭독기가 계속 읽지 않게 숨긴다 */}
        {isLocked && (
          <span aria-hidden="true" className="font-bold">
            {' '}
            {formatSeconds(lockedUntil - now)}
          </span>
        )}
      </p>
      <ActionButton
        disabled={isLocked || pin.length !== PIN_LENGTH}
        loading={isSubmitting}
        size="large"
        type="submit"
      >
        쿠폰 사용하기
      </ActionButton>
    </form>
  );
};

interface CouponPinProps {
  coupon: Coupon;
  // 넘기면 시트 오른쪽 위에 닫기(×) 버튼을 둔다
  onClose?: () => void;
}

// 가게 직원이 핀을 입력해 쿠폰을 사용하는 화면. 쿠폰함에서 시트로 띄운다
const CouponPin = ({ coupon: listCoupon, onClose }: CouponPinProps) => {
  const [coupon, setCoupon] = useState(listCoupon);
  const [now, setNow] = useState(getNow);

  // 남은 시간과 사용 시작·만료 시각을 1초마다 다시 확인한다
  useEffect(() => {
    const timer = setInterval(() => setNow(getNow()), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  // 앞에 있는 조건이 먼저다. 쓸 수 없는 쿠폰인지부터 보고, 쓸 수 있으면 핀을 입력받는다
  const renderPanel = () => {
    if (coupon.state === 'USED') {
      return (
        <div
          className="flex min-h-60 flex-col items-center justify-center gap-3 text-center"
          role="status"
        >
          <CircleCheck
            aria-hidden="true"
            className="size-12 text-status-success-fg"
          />
          <p className="text-h3-mobile font-bold text-text-primary">
            사용 완료!
          </p>
          {coupon.discountAmount !== null && (
            <p className="text-body-mobile font-bold text-text-brand">
              {formatPrice(coupon.discountAmount)} 할인
            </p>
          )}
          <p className="text-caption-mobile text-text-secondary">
            {coupon.useTime && `${formatDateTime(coupon.useTime)} 사용 · `}
            다시 사용할 수 없어요
          </p>
        </div>
      );
    }

    if (coupon.state === 'EXPIRED' || now >= Date.parse(coupon.usableEndTime)) {
      return (
        <div className="flex min-h-60 flex-col items-center justify-center gap-3 text-center">
          <p className="text-h3-mobile font-bold text-text-primary">
            사용 시간이 끝났어요
          </p>
          <p className="text-caption-mobile text-text-secondary">
            쿠폰함에서 다른 쿠폰을 확인해 주세요
          </p>
        </div>
      );
    }

    // 사용 시작 전. 언제부터 쓸 수 있는지와 남은 시간을 보여주고, 시간이 되면 입력 칸이 저절로 열린다
    if (now < Date.parse(coupon.usableStartTime)) {
      return (
        <div className="flex min-h-60 flex-col items-center justify-center gap-2 text-center">
          <span className="flex size-14 items-center justify-center rounded-full bg-surface-brand text-text-brand">
            <LockKeyhole aria-hidden="true" className="size-6" />
          </span>
          <p className="mt-1 text-h3-mobile font-bold text-text-primary">
            {formatClock(coupon.usableStartTime)}부터 사용할 수 있어요
          </p>
          <p className="text-display-mobile font-bold text-text-brand tabular-nums">
            {formatHms(Date.parse(coupon.usableStartTime) - now)}
          </p>
          <p className="text-caption-mobile text-text-secondary">
            시간이 되면 핀 입력 칸이 자동으로 열려요
          </p>
        </div>
      );
    }

    return <PinForm coupon={coupon} now={now} onCouponChange={setCoupon} />;
  };

  return (
    <>
      {/* 공통 시트 제목 줄에는 버튼을 둘 수 없어, 시트 오른쪽 위(제목과 같은 높이)에 겹쳐 둔다 */}
      {/* 시트를 내리거나 바깥을 누르는 방법을 모르는 사람도 바로 닫을 수 있다 */}
      {onClose && (
        <button
          aria-label="닫기"
          className="absolute top-5 right-3 flex size-10 items-center justify-center rounded-full text-text-secondary active:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-action-primary"
          onClick={onClose}
          type="button"
        >
          <X aria-hidden="true" className="size-5" />
        </button>
      )}
      {/* 작은 화면에서 시트가 화면을 넘지 않도록 내용만 스크롤한다 */}
      <div className="flex max-h-[75dvh] flex-col gap-3 overflow-y-auto">
        {/* 어떤 쿠폰인지 사진, 가게, 할인, 사용 시간을 한 줄로 두고 아래를 얇은 선으로만 나눈다 */}
        {/* 테두리 상자로 감싸면 아래 핀 입력 칸과 상자가 겹쳐 정신없어 보인다 */}
        <section className="border-b border-border-subtle pb-3">
          <div className="flex items-center gap-3">
            {coupon.storeImageUrl ? (
              <img
                alt=""
                className="size-14 shrink-0 rounded-lg bg-surface-subtle object-cover"
                height={56}
                src={coupon.storeImageUrl}
                width={56}
              />
            ) : (
              <div
                aria-hidden="true"
                className="flex size-14 shrink-0 items-center justify-center rounded-lg bg-surface-subtle text-text-tertiary"
              >
                <Store className="size-6" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-body-sm-mobile font-bold text-text-primary">
                {coupon.storeName}
              </p>
              <p className="truncate text-caption-mobile text-text-secondary">
                {formatTarget(coupon)}
              </p>
              {/* 주황은 할인에만 남기고, 사용 시간은 회색 작은 글자로 둔다 */}
              <p className="mt-0.5 flex items-center gap-1 text-caption-mobile text-text-secondary">
                <Clock aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="truncate">
                  오늘 {formatUsableTime(coupon)} 사용
                </span>
              </p>
            </div>
            {/* 메뉴 할인은 할인 전·후 가격과 할인액을, 전 메뉴 할인은 할인액만 보여준다 */}
            {coupon.targetMenu ? (
              <p className="flex shrink-0 flex-col items-end">
                <del className="text-caption-mobile text-text-tertiary">
                  {formatPrice(coupon.targetMenu.price)}
                </del>
                <strong className="text-body-mobile font-bold text-text-primary">
                  {formatPrice(coupon.targetMenu.discountedPrice)}
                </strong>
                <span className="text-caption-mobile font-bold text-text-brand">
                  {formatDiscount(coupon)}
                </span>
              </p>
            ) : (
              <strong className="shrink-0 text-body-mobile font-bold text-text-brand">
                {formatDiscount(coupon)}
              </strong>
            )}
          </div>
        </section>
        {renderPanel()}
      </div>
    </>
  );
};

export default CouponPin;
