import type { CampaignValues } from '@owner/api/campaign';
import {
  type CampaignPoster,
  type PosterTextValues,
  toPosterTextValues,
} from '@owner/api/poster';

// 등록 중 포인트를 충전하러 결제 화면으로 갈 때 작성 중인 값을 잠시 저장해 둔다.
// 결제창이 페이지를 옮기면 앱을 처음부터 다시 그려, 아직 저장하지 않은 단계(예: 하루 예산)의 입력값이 사라지기 때문이다.
// 상태 관리 라이브러리를 쓰지 않는 규칙에 따라 sessionStorage에 두고, 같은 캠페인을 다시 불러올 때 한 번만 꺼낸다

const STORAGE_KEY = 'owner:campaign-form-draft';

// 결제는 결제 요청 뒤 10분 안에 승인해야 하므로, 이보다 오래 지난 값은 충전과 상관없이 남은 값으로 보고 쓰지 않는다
const MAX_AGE_MS = 30 * 60 * 1000;

interface StoredDraft {
  campaignId: string;
  values: CampaignValues;
  savedAt: number;
}

export const saveCampaignDraft = (
  campaignId: string,
  values: CampaignValues,
) => {
  try {
    sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        campaignId,
        values,
        savedAt: Date.now(),
      } satisfies StoredDraft),
    );
  } catch {
    // 저장하지 못하면 돌아왔을 때 서버에 저장된 단계까지의 값으로 이어 쓴다
  }
};

// 같은 캠페인의 값이 있으면 꺼내고 지운다. 다른 캠페인이거나 오래됐으면 지우기만 한다.
// 사생활 보호 모드 등으로 읽지 못하면 서버에 저장된 값을 쓰면 되므로 오류를 넘긴다
export const takeCampaignDraft = (
  campaignId: string,
): CampaignValues | undefined => {
  try {
    const value = sessionStorage.getItem(STORAGE_KEY);

    if (!value) {
      return undefined;
    }

    sessionStorage.removeItem(STORAGE_KEY);

    const stored = JSON.parse(value) as StoredDraft;

    return stored.campaignId === campaignId &&
      Date.now() - stored.savedAt <= MAX_AGE_MS
      ? stored.values
      : undefined;
  } catch {
    return undefined;
  }
};

// 결제 중에 앱이 새 버전으로 바뀌면 임시 폼의 포스터가 옛 모양일 수 있다(예: slots가 없다).
// 지금 계약대로 읽을 수 있는 필드가 다 있을 때만 포스터로 본다
const isReadablePoster = (poster: unknown): poster is CampaignPoster => {
  if (typeof poster !== 'object' || poster === null) {
    return false;
  }

  const { html, posterId, slots, text } = poster as Partial<CampaignPoster>;

  return (
    typeof posterId === 'string' &&
    typeof html === 'string' &&
    typeof slots?.eventName?.text === 'string' &&
    typeof slots.discount?.baseText === 'string' &&
    typeof slots.discount.suffix === 'string' &&
    typeof slots.period?.text === 'string' &&
    (text === null ||
      (typeof text === 'object' &&
        typeof text.eventName === 'string' &&
        typeof text.discountSuffix === 'string'))
  );
};

// 임시 폼의 입력값에 방금 서버에서 불러온 값을 견줘 이어 쓸 값을 만든다.
// 포스터는 충전하러 간 사이 생성이 끝나 서버의 포스터가 바뀌었을 수 있어 서버 것을 앞세운다.
// 임시 폼의 포스터가 같은 포스터(posterId)이면, 임시 폼의 슬롯과 견줘 점주가 실제로 고친 필드만 서버 문구 위에 남긴다.
// 고치지 않은 필드는 서버 값을 쓴다. 다른 화면에서 저장한 문구를 옛 값으로 되돌리지 않기 위해서다.
// 임시 폼의 포스터를 읽을 수 없으면(옛 모양) 버리고 서버의 포스터를 쓴다
export const restoreCampaignDraft = (
  draft: CampaignValues,
  loaded: CampaignValues,
): CampaignValues => {
  const { poster: serverPoster } = loaded;
  const draftPoster = isReadablePoster(draft.poster) ? draft.poster : null;

  if (
    !serverPoster ||
    !draftPoster?.text ||
    draftPoster.posterId !== serverPoster.posterId
  ) {
    return { ...draft, poster: serverPoster };
  }

  const draftText = draftPoster.text;
  const draftBase = toPosterTextValues(draftPoster.slots);
  const serverText =
    serverPoster.text ?? toPosterTextValues(serverPoster.slots);
  const pick = <K extends keyof PosterTextValues>(key: K) =>
    draftText[key] !== draftBase[key] ? draftText[key] : serverText[key];

  return {
    ...draft,
    poster: {
      ...serverPoster,
      text: {
        eventName: pick('eventName'),
        eventNameFontSizePx: pick('eventNameFontSizePx'),
        discountSuffix: pick('discountSuffix'),
        discountFontSizePx: pick('discountFontSizePx'),
      },
    },
  };
};
