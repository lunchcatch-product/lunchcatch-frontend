import { createContext, type Dispatch, type SetStateAction } from 'react';

import type { CampaignStepKey, CampaignValues } from '@owner/api/campaign';
import type { ImageValue } from '@owner/api/imageUpload';
import type { PlatformSettings } from '@owner/api/platform';

export type PosterPhotoRole = 'food' | 'venue';

// 포스터 생성에 쓸 사진 한 장. 고르자마자 올리고, 다 올리면 업로드 키를 생성 요청에 보낸다
export interface PosterPhoto {
  id: string;
  role: PosterPhotoRole;
  image: Extract<ImageValue, { file: File }>;
}

// 만들고 있는 포스터 생성 요청. 다른 단계로 가도 폼이 계속 조회한다
export type PosterGenerationProgress =
  { status: 'idle' } | { status: 'running'; generationId: string };

// 생성이 끝났다는 알림. 포스터 단계를 떠나 있을 때 끝나면 awayFromPoster가 참이라 다른 단계에서 알린다
export interface PosterGenerationNotice {
  kind: 'done' | 'failed';
  message: string;
  awayFromPoster: boolean;
}

export interface CampaignFormContextValue {
  campaignId: string;
  values: CampaignValues;
  // 노출 단가, 최소 하루 예산 등 운영의 플랫폼 설정값
  platformSettings: PlatformSettings;
  // 한 단계의 값 중 바뀐 필드만 넘기면 나머지 값은 유지된다
  updateStepValues: <TStepKey extends Exclude<CampaignStepKey, 'poster'>>(
    stepKey: TStepKey,
    patch: Partial<CampaignValues[TStepKey]>,
  ) => void;
  // 포스터는 없을 수도(null) 있어 부분 수정 대신 통째로 바꾼다.
  // 업로드가 끝난 뒤처럼 그사이 바뀐 값을 이어받아야 하면 함수로 넘긴다
  setPoster: (
    poster:
      | CampaignValues['poster']
      | ((prev: CampaignValues['poster']) => CampaignValues['poster']),
  ) => void;
  // 포스터 단계에서 고른 사진과 원하는 분위기. 다른 단계에 다녀와도 남도록 폼이 들고 있다.
  // 사진 파일은 저장소에 둘 수 없어 새로고침하면 사라진다
  posterPhotos: PosterPhoto[];
  setPosterPhotos: Dispatch<SetStateAction<PosterPhoto[]>>;
  posterPrompt: string;
  setPosterPrompt: Dispatch<SetStateAction<string>>;
  posterGeneration: PosterGenerationProgress;
  posterNotice: PosterGenerationNotice | null;
  // 다른 단계에서 알림을 읽었다. 실패 사유는 포스터 단계에 남기고 완료 알림은 지운다
  acknowledgePosterNotice: () => void;
  // 새로 만들기를 시작하면 지난 알림을 지운다
  dismissPosterNotice: () => void;
  // 서버에 저장된 캠페인을 지금 화면을 둔 채 다시 불러온다. 작성 중이 아니게 됐으면 상세 화면으로 간다
  reload: () => void;
}

export const CampaignFormContext =
  createContext<CampaignFormContextValue | null>(null);
