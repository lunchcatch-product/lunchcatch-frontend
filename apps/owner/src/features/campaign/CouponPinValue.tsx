import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

// 옆 사람에게 보이지 않도록 쿠폰 핀의 뒤 두 자리를 가리고, 버튼을 누르면 전체를 보여준다
export const CouponPinValue = ({ couponPin }: { couponPin: string }) => {
  const [isVisible, setIsVisible] = useState(false);
  const Icon = isVisible ? EyeOff : Eye;

  return (
    <span className="flex items-center gap-1 tabular-nums">
      {isVisible ? couponPin : `${couponPin.slice(0, 2)}**`}
      {/* 누르는 영역은 44px로 두되 줄 높이와 오른쪽 정렬이 어긋나지 않도록 바깥 여백을 당긴다 */}
      <button
        aria-label={isVisible ? '쿠폰 핀 번호 가리기' : '쿠폰 핀 번호 보기'}
        className="-my-3 -mr-3 flex size-11 items-center justify-center rounded-full text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-action-primary"
        onClick={() => setIsVisible((value) => !value)}
        type="button"
      >
        <Icon aria-hidden="true" className="size-4" />
      </button>
    </span>
  );
};
