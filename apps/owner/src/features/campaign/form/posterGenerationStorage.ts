// 만들고 있는 포스터 생성 요청의 ID를 캠페인마다 sessionStorage에 둔다.
// 생성은 1분 안팎 걸리고 화면을 떠나도 서버가 계속 만든다. 새로고침하거나 등록 화면에 다시 들어오면
// 이 ID로 상태 조회를 이어 간다. 상태 관리 라이브러리를 쓰지 않는 규칙에 따라 sessionStorage에 둔다

const keyOf = (campaignId: string) => `owner:poster-generation:${campaignId}`;

const SAVED_EVENT = 'owner:poster-generation-saved';

interface SavedDetail {
  campaignId: string;
  generationId: string;
}

export const savePendingPosterGeneration = (
  campaignId: string,
  generationId: string,
) => {
  try {
    sessionStorage.setItem(keyOf(campaignId), generationId);
  } catch {
    // 저장하지 못하면 돌아왔을 때 이어서 조회하지 못하고, 끝난 뒤 저장된 포스터만 보인다
  }

  // 요청 응답이 오기 전에 폼을 나갔다가 같은 캠페인의 폼을 다시 열었으면 요청을 보낸 폼은 이미 사라졌다.
  // 지금 떠 있는 폼이 이어서 조회하게 알린다
  window.dispatchEvent(
    new CustomEvent<SavedDetail>(SAVED_EVENT, {
      detail: { campaignId, generationId },
    }),
  );
};

// 이 캠페인의 생성 요청이 저장되면 부른다. 구독을 끊는 함수를 돌려준다
export const subscribePendingPosterGeneration = (
  campaignId: string,
  onSaved: (generationId: string) => void,
) => {
  const listener = (event: Event) => {
    const { detail } = event as CustomEvent<SavedDetail>;

    if (detail.campaignId === campaignId) {
      onSaved(detail.generationId);
    }
  };

  window.addEventListener(SAVED_EVENT, listener);

  return () => window.removeEventListener(SAVED_EVENT, listener);
};

// 사생활 보호 모드 등으로 읽지 못하면 이어서 조회하지 않는다
export const readPendingPosterGeneration = (campaignId: string) => {
  try {
    return sessionStorage.getItem(keyOf(campaignId));
  } catch {
    return null;
  }
};

// 추적을 끝낸 요청(generationId)의 기록만 지운다. 그사이 다른 요청이 접수되어 키를 덮었으면 지우지 않고 그 ID를 돌려줘 이어서 조회하게 한다
export const clearPendingPosterGeneration = (
  campaignId: string,
  generationId: string,
) => {
  const stored = readPendingPosterGeneration(campaignId);

  if (stored !== null && stored !== generationId) {
    return stored;
  }

  try {
    sessionStorage.removeItem(keyOf(campaignId));
  } catch {
    // 지우지 못해도 다음에 조회하면 끝난 상태라 바로 지운다
  }

  return null;
};
