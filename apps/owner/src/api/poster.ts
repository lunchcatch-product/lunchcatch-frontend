import { ApiError, request } from './client';
import type {
  PrepareObjectUploadResponse,
  PrepareUploadRequest,
} from './imageUpload';
import type { ApiResult } from './types';

// 포스터 생성 요청과 상태 조회, 슬롯 채우기 (docs/requirements-owner.md "포스터 관리").
// 점주가 음식 사진과 매장 사진, 원하는 분위기를 보내면 서버가 이미지를 만들고 가게명, 할인, 시간 글자를 얹는다

// 미리보기에서 포스터 슬롯에 채우는 값. 글은 서버가 포스터를 만들 때 채우는 값과 같게 만든다
export interface PosterSlotValues {
  // 가게명
  eventName: string;
  discountText: string;
  // 쿠폰 사용 시간 (매일 11:30 ~ 15:00)
  period: string;
  // 미리보기에 그릴 포스터 이미지 주소. null이면 HTML의 이미지를 그대로 둔다
  imageUrl: string | null;
  // 가게명과 할인 칸의 글자 크기(px). 없거나 null이면 HTML이 정한 크기 그대로 둔다
  eventNameFontSizePx?: number | null;
  discountFontSizePx?: number | null;
}

// 점주가 고친 포스터 문구. 가게명은 글과 크기를, 할인은 쿠폰 조건으로 만든 기본 문구 뒤에 붙일 말과 크기를 고친다.
// 시간과 이미지는 고칠 수 없다. 글자 크기는 px이고, 포스터가 px로 정하지 않았으면 null이다
export interface PosterTextValues {
  eventName: string;
  eventNameFontSizePx: number | null;
  discountSuffix: string;
  discountFontSizePx: number | null;
}

// 포스터 문구 수정의 서버 검사 범위. 글자 수는 앞뒤 공백을 자른 뒤 코드 포인트로 센다.
// defaultFontSizePx는 포스터가 크기를 px로 정하지 않았을 때 크기를 처음 바꾸는 값이다
export const POSTER_TEXT_RULES = {
  eventName: {
    minLength: 1,
    maxLength: 30,
    minFontSizePx: 16,
    maxFontSizePx: 48,
    defaultFontSizePx: 28,
  },
  discount: {
    minLength: 0,
    maxLength: 20,
    minFontSizePx: 14,
    maxFontSizePx: 40,
    defaultFontSizePx: 22,
  },
} as const;

// 글자 수는 서버처럼 코드 포인트로 센다 (이모지 하나가 1자)
export const countPosterTextLength = (text: string) => [...text].length;

// 입력한 문구를 한 줄로 맞춘다. 붙여넣은 줄바꿈과 탭은 서버가 거절해 공백으로 바꾸고, 최대 글자 수를 넘으면 자른다.
// 그 밖의 보이지 않는 문자는 서버 거절(POSTER-026) 안내로 알린다
export const toPosterTextInput = (value: string, maxLength: number) =>
  [...value.replace(/[\r\n\t]/g, ' ')].slice(0, maxLength).join('');

// 고친 문구가 서버 검사 범위 안인지. 앞뒤 공백을 자른 뒤 센다. 고치지 않았으면 서버가 채운 값이라 통과한다.
// 가게명은 입력에서 최대 글자 수로 자르므로 비었는지만 본다. 가게 이름이 30자를 넘는 가게는 서버가 채운 가게명이
// 30자를 넘을 수 있는데, 고치지 않았으면 수정 요청에 보내지 않아(getPosterTextPatch) 막지 않는다
export const isPosterTextValid = (text: PosterTextValues | null) => {
  if (!text) {
    return true;
  }

  const { discount, eventName } = POSTER_TEXT_RULES;

  return (
    countPosterTextLength(text.eventName.trim()) >= eventName.minLength &&
    countPosterTextLength(text.discountSuffix.trim()) <= discount.maxLength
  );
};

// 할인 뒤 문구에 금액이나 할인율을 쓰면 쿠폰 조건과 다른 할인으로 보일 수 있다. 서버는 막지 않아 화면이 경고만 한다
export const hasDiscountAmountText = (suffix: string) => /[원%]/.test(suffix);

// 캠페인당 1건. 생성이 끝나면 서버가 만든다. 글은 서버가 가게명, 쿠폰 조건, 쿠폰 사용 시간으로 채우고,
// 점주는 가게명과 할인 문구를 고칠 수 있다
export interface CampaignPoster {
  posterId: string;
  // 서버가 슬롯을 모두 채운 완성 HTML. 고친 문구는 미리보기에서 이 위에 채운다
  html: string;
  // 서버에 저장된 슬롯 값. 고친 문구와 견줘 바뀐 필드만 저장한다
  slots: PosterSlotsResponse;
  // 고친 문구. 고치지 않았으면 null이고 서버에 저장된 글과 크기를 그대로 쓴다
  text: PosterTextValues | null;
}

// 서버에 포스터가 있는지. 생성이 끝나야 생긴다
export const isPosterComplete = (poster: CampaignPoster | null) =>
  poster !== null;

// 같은 포스터인지. 다시 만들어도 ID가 같을 수 있어 HTML과 서버에 저장된 슬롯까지 견준다
export const isSamePoster = (a: CampaignPoster, b: CampaignPoster) =>
  a.posterId === b.posterId &&
  a.html === b.html &&
  JSON.stringify(a.slots) === JSON.stringify(b.slots);

// 포스터의 글 슬롯 이름과 화면 값 이름이 달라 여기서 맞춘다
const textSlots = {
  eventName: 'eventName',
  discount: 'discountText',
  period: 'period',
} as const satisfies Record<string, keyof PosterSlotValues>;

const parsePosterHtml = (html: string) =>
  new DOMParser().parseFromString(html, 'text/html');

// 점주가 고칠 수 있는 글 칸. 2단계 미리보기에서 점선으로 표시한다
const EDITABLE_SLOTS = ['eventName', 'discount'] as const;

// 할인 칸의 글. 쿠폰 조건으로 만든 기본 문구 뒤에 붙일 말이 있으면 공백 하나로 잇는다. 서버가 잇는 방식과 같다
export const joinDiscountText = (baseText: string, suffix: string) =>
  suffix ? `${baseText} ${suffix}` : baseText;

// 포스터 HTML 구조는 그대로 두고 data-slot 자리의 글, 글자 크기, 이미지만 바꾼다.
// 글은 textContent로 넣어 점주가 입력한 값이 태그로 해석되지 않는다. 이미지 주소가 없으면 HTML의 이미지를 그대로 둔다.
// markEditable이면 점주가 고칠 수 있는 칸을 점선으로 표시한다
export const fillPosterSlots = (
  html: string,
  slots: PosterSlotValues,
  { markEditable = false }: { markEditable?: boolean } = {},
) => {
  const document = parsePosterHtml(html);

  Object.entries(textSlots).forEach(([slot, key]) => {
    document.querySelectorAll(`[data-slot="${slot}"]`).forEach((element) => {
      element.textContent = slots[key];
    });
  });

  // 서버처럼 칸의 인라인 font-size만 바꾸고 다른 스타일은 그대로 둔다
  const fontSizes = {
    eventName: slots.eventNameFontSizePx,
    discount: slots.discountFontSizePx,
  };

  Object.entries(fontSizes).forEach(([slot, size]) => {
    if (size) {
      document
        .querySelectorAll<HTMLElement>(`[data-slot="${slot}"]`)
        .forEach((element) => {
          element.style.fontSize = `${size}px`;
        });
    }
  });

  if (markEditable) {
    EDITABLE_SLOTS.forEach((slot) => {
      document
        .querySelectorAll<HTMLElement>(`[data-slot="${slot}"]`)
        .forEach((element) => {
          element.style.outline = '2px dashed #f56b20';
          element.style.outlineOffset = '3px';
        });
    });
  }

  if (slots.imageUrl) {
    document
      .querySelectorAll('img[data-slot="image"]')
      .forEach((image) => image.setAttribute('src', slots.imageUrl ?? ''));
  }

  return document.documentElement.outerHTML;
};

// 포스터 생성에 쓸 사진의 업로드 주소 발급. 작성 중(DRAFT) 캠페인에서만 된다. 공통 업로드 함수(uploadImage)의 prepare에 넘긴다
export const preparePosterImageUpload = (
  campaignId: string,
  { contentType, fileSize }: PrepareUploadRequest,
) =>
  request<PrepareObjectUploadResponse>(
    `/v1/owner/campaigns/${encodeURIComponent(campaignId)}/poster:prepareUpload`,
    { method: 'POST', body: { contentType, fileSize } },
  );

// 점주용 포스터 응답의 슬롯별 현재 값. 편집 입력칸을 HTML을 읽지 않고 채운다
export interface PosterSlotsResponse {
  eventName: { text: string; fontSizePx: number | null };
  // 할인 문구는 baseText + 공백 + suffix다. 붙인 말이 없으면 suffix는 빈 문자열
  discount: { baseText: string; suffix: string; fontSizePx: number | null };
  period: { text: string };
}

// 저장된 포스터. 글은 서버가 가게명, 쿠폰 조건, 쿠폰 사용 시간으로 채운 값이고, 점주가 고친 문구가 반영돼 있다.
// 포스터 수정 응답도 같은 모양이다
export interface PosterResponse {
  posterId: number;
  campaignId: number;
  // 가게명
  title: string;
  // 슬롯이 모두 채워진 완성 HTML
  html: string;
  slots: PosterSlotsResponse;
}

export const toPosterTextValues = ({
  discount,
  eventName,
}: PosterSlotsResponse): PosterTextValues => ({
  eventName: eventName.text,
  eventNameFontSizePx: eventName.fontSizePx,
  discountSuffix: discount.suffix,
  discountFontSizePx: discount.fontSizePx,
});

// 이전 포스터(from)에서 점주가 슬롯과 견줘 실제로 고친 필드만 다음 포스터(to)의 문구 위에 옮긴다.
// 고치지 않은 필드는 to의 값을 써서, 그사이 서버에 저장된 문구를 옛 값으로 되돌리지 않는다
export const carryEditedPosterText = (
  from: CampaignPoster,
  to: CampaignPoster,
): PosterTextValues => {
  const toText = to.text ?? toPosterTextValues(to.slots);

  if (!from.text) {
    return toText;
  }

  const fromText = from.text;
  const fromBase = toPosterTextValues(from.slots);
  // 글은 저장 시 비교(getPosterTextPatch)처럼 앞뒤 공백을 자른 값으로 견준다
  const normalize = (value: string | number | null) =>
    typeof value === 'string' ? value.trim() : value;
  const pick = <K extends keyof PosterTextValues>(key: K) =>
    normalize(fromText[key]) !== normalize(fromBase[key])
      ? fromText[key]
      : toText[key];

  return {
    eventName: pick('eventName'),
    eventNameFontSizePx: pick('eventNameFontSizePx'),
    discountSuffix: pick('discountSuffix'),
    discountFontSizePx: pick('discountFontSizePx'),
  };
};

// 포스터 문구 수정 요청 본문. 바꾸지 않은 필드는 보내지 않는다
export interface PosterTextPatch {
  eventName?: { text?: string; fontSizePx?: number };
  discount?: { suffix?: string; fontSizePx?: number };
}

// 화면 값과 서버에 저장된 슬롯 값이 다른 필드만 모은다. 바꿀 것이 없으면 null.
// 글은 서버처럼 앞뒤 공백을 자른 값으로 견주고, 크기를 정하지 않았으면(null) 보내지 않는다
export const getPosterTextPatch = (
  text: PosterTextValues | null,
  slots: PosterSlotsResponse,
): PosterTextPatch | null => {
  if (!text) {
    return null;
  }

  const eventNameText = text.eventName.trim();
  const discountSuffix = text.discountSuffix.trim();
  const eventName = {
    ...(eventNameText !== slots.eventName.text && { text: eventNameText }),
    ...(text.eventNameFontSizePx !== null &&
      text.eventNameFontSizePx !== slots.eventName.fontSizePx && {
        fontSizePx: text.eventNameFontSizePx,
      }),
  };
  const discount = {
    ...(discountSuffix !== slots.discount.suffix && {
      suffix: discountSuffix,
    }),
    ...(text.discountFontSizePx !== null &&
      text.discountFontSizePx !== slots.discount.fontSizePx && {
        fontSizePx: text.discountFontSizePx,
      }),
  };
  const patch: PosterTextPatch = {
    ...(Object.keys(eventName).length > 0 && { eventName }),
    ...(Object.keys(discount).length > 0 && { discount }),
  };

  return Object.keys(patch).length > 0 ? patch : null;
};

export interface SavedPoster {
  // 확인 단계와 캠페인 상세에 그대로 보여주는 완성 HTML
  html: string;
  // 이어서 작성할 때 2단계에 채우는 포스터
  poster: CampaignPoster;
}

export const toCampaignPoster = ({
  html,
  posterId,
  slots,
}: PosterResponse): CampaignPoster => ({
  posterId: String(posterId),
  html,
  slots,
  text: toPosterTextValues(slots),
});

// 캠페인에 저장된 포스터. 아직 만들지 않았으면(POSTER-020) null
export const getCampaignPoster = async (
  campaignId: string,
): Promise<ApiResult<SavedPoster | null>> => {
  try {
    const data = await request<PosterResponse>(
      `/v1/owner/campaigns/${encodeURIComponent(campaignId)}/poster`,
    );

    return {
      ok: true,
      data: { html: data.html, poster: toCampaignPoster(data) },
    };
  } catch (error) {
    if (error instanceof ApiError && error.code === 'POSTER-020') {
      return { ok: true, data: null };
    }

    return { ok: false };
  }
};

// 포스터 생성 (docs/requirements-owner.md "포스터 생성").
// 서버는 요청을 저장하고 바로 응답하며, 이미지는 서버가 따로 만든다. 끝났는지는 상태 조회로 확인한다

// 음식 사진은 1장에서 3장까지, 매장 사진은 1장에서 2장까지다
export const POSTER_PHOTO_RULES = {
  minFoodCount: 1,
  maxFoodCount: 3,
  minVenueCount: 1,
  maxVenueCount: 2,
} as const;

// 원하는 분위기 문구는 선택이고 100자까지다. 글자 수는 코드 포인트로 센다
export const POSTER_PROMPT_MAX_LENGTH = 100;

// 생성이 끝날 때까지 상태를 다시 조회하는 간격. 한 건은 1분 안팎 걸린다
export const POSTER_GENERATION_POLL_INTERVAL_MS = 5_000;

export type PosterGenerationStatus =
  'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED';

export interface PosterGeneration {
  generationId: string;
  status: PosterGenerationStatus;
  // FAILED일 때만 있다
  errorCode: string | null;
}

export const isPosterGenerationDone = ({ status }: PosterGeneration) =>
  status === 'SUCCEEDED' || status === 'FAILED';

interface PosterGenerationResponse {
  generationId: number;
  status: PosterGenerationStatus;
  errorCode?: string | null;
}

const toPosterGeneration = ({
  errorCode,
  generationId,
  status,
}: PosterGenerationResponse): PosterGeneration => ({
  generationId: String(generationId),
  status,
  errorCode: errorCode ?? null,
});

export interface PosterGenerationRequest {
  // 같은 값으로 다시 보내면 서버가 새로 만들지 않고 처음 요청을 돌려준다
  requestId: string;
  foodImageKeys: string[];
  venueImageKeys: string[];
  // 비었으면 null
  prompt: string | null;
}

const POSTER_GENERATION_REQUEST_MESSAGES: Record<string, string> = {
  'CAMPAIGN-001': '계정 상태 때문에 포스터를 만들 수 없습니다.',
  'CAMPAIGN-005': '캠페인을 찾을 수 없습니다.',
  'CAMPAIGN-006': '작성 중인 캠페인만 포스터를 만들 수 있습니다.',
  'POSTER-016': '올리지 못한 사진이 있습니다. 사진을 다시 올려 주세요.',
  'POSTER-017': 'jpg, png 사진만 쓸 수 있습니다.',
  'POSTER-018': '10MB 이하 사진만 쓸 수 있습니다.',
  'POSTER-019': '사진을 다시 올려 주세요.',
  'POSTER-022': '분위기 문구를 2자 이상 적어 주세요.',
  'POSTER-023': '분위기 문구에 쓸 수 없는 문자가 있습니다.',
  'POSTER-024': '분위기 문구를 다르게 적어 주세요.',
  'POSTER-025':
    '분위기 문구에 전화번호, 이메일 같은 개인 정보는 적을 수 없습니다.',
  'POSTER-028': '이미 포스터를 만들고 있어요. 끝난 뒤에 다시 만들어 주세요.',
  'POSTER-030':
    '음식 사진은 1장에서 3장까지, 매장 사진은 1장에서 2장까지 올려 주세요.',
};

// 생성 요청을 보낸다. 요청 한도(429)를 넘으면 다시 보낼 수 있을 때까지 남은 초를 함께 돌려준다
export const requestPosterGeneration = async (
  campaignId: string,
  body: PosterGenerationRequest,
): Promise<ApiResult<PosterGeneration>> => {
  try {
    const data = await request<PosterGenerationResponse>(
      `/v1/owner/campaigns/${encodeURIComponent(campaignId)}/poster/generations`,
      { method: 'POST', body },
    );

    return { ok: true, data: toPosterGeneration(data) };
  } catch (error) {
    if (!(error instanceof ApiError)) {
      return { ok: false };
    }

    if (error.code === 'POSTER-029') {
      return {
        ok: false,
        code: error.code,
        message: error.retryAfterSeconds
          ? `포스터는 잠시 뒤에 다시 만들 수 있어요. ${error.retryAfterSeconds}초 뒤에 다시 시도해 주세요.`
          : '포스터는 잠시 뒤에 다시 만들 수 있어요.',
        retryAfterSeconds: error.retryAfterSeconds,
      };
    }

    const message = error.code
      ? POSTER_GENERATION_REQUEST_MESSAGES[error.code]
      : undefined;

    return { ok: false, code: error.code ?? undefined, message };
  }
};

export const getPosterGeneration = async (
  campaignId: string,
  generationId: string,
): Promise<ApiResult<PosterGeneration>> => {
  try {
    const data = await request<PosterGenerationResponse>(
      `/v1/owner/campaigns/${encodeURIComponent(campaignId)}/poster/generations/${encodeURIComponent(generationId)}`,
    );

    return { ok: true, data: toPosterGeneration(data) };
  } catch (error) {
    return {
      ok: false,
      code: error instanceof ApiError ? (error.code ?? undefined) : undefined,
    };
  }
};

// 생성이 실패한 이유(FAILED의 errorCode). 기존 포스터는 그대로 남는다
const POSTER_GENERATION_FAILURE_MESSAGES: Record<string, string> = {
  'POSTER-032': '포스터를 만들지 못했어요. 잠시 후 다시 만들어 주세요.',
  'POSTER-033':
    '이 사진이나 문구로는 포스터를 만들 수 없어요. 다른 사진이나 문구로 다시 만들어 주세요.',
  'POSTER-034':
    '이미지에 글자가 들어가 포스터를 만들지 못했어요. 다시 만들어 주세요.',
  'CAMPAIGN-006': '작성 중인 캠페인만 포스터를 만들 수 있습니다.',
};

export const getPosterGenerationFailureMessage = (errorCode: string | null) =>
  (errorCode && POSTER_GENERATION_FAILURE_MESSAGES[errorCode]) ??
  POSTER_GENERATION_FAILURE_MESSAGES['POSTER-032'];
