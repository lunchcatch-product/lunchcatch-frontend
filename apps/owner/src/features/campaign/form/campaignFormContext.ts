import { createContext, type Dispatch, type SetStateAction } from 'react';

import type { CampaignStepKey, CampaignValues } from '@owner/api/campaign';
import type { ImageValue } from '@owner/api/imageUpload';
import type { PlatformSettings } from '@owner/api/platform';
import type { PosterGenerationRequest } from '@owner/api/poster';

import type { PosterGenerationState } from './usePosterGeneration';

export type PosterPhotoRole = 'food' | 'venue';

// 포스터 생성에 쓸 사진 한 장. 고르자마자 올리고, 다 올리면 업로드 키를 생성 요청에 보낸다
export interface PosterPhoto {
  id: string;
  role: PosterPhotoRole;
  image: Extract<ImageValue, { file: File }>;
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
  // 포스터 생성의 진행 상태. 등록 폼이 떠 있는 동안 이어지므로 어느 단계에서 봐도 같다
  generation: PosterGenerationState;
  // 가장 최근 생성 요청이 거절된 사유. 없으면 undefined
  requestError: string | undefined;
  // 생성이 끝나 만든 포스터를 폼에 넣은 횟수. 생성이 끝났다는 알림이 만든 포스터가 들어온 때인지 가리는 데 쓴다
  posterResultCount: number;
  // 포스터 생성을 요청하고, 접수되면 끝날 때까지 상태를 조회해 만든 포스터를 폼에 넣는다
  generatePoster: (body: PosterGenerationRequest) => Promise<void>;
  // 만든 포스터를 불러오지 못했거나 생성 상태를 확인하지 못해 멈췄을 때 같은 요청의 조회를 다시 시작한다
  resumePosterTracking: () => void;
  // 포스터 단계에서 고른 사진과 원하는 분위기. 단계를 오가도 남도록 폼이 갖는다.
  // 사진은 파일 객체라 저장할 수 없어 새로고침하면 사라진다
  posterPhotos: PosterPhoto[];
  setPosterPhotos: Dispatch<SetStateAction<PosterPhoto[]>>;
  posterPrompt: string;
  setPosterPrompt: (prompt: string) => void;
  // 서버에 저장된 캠페인을 지금 화면을 둔 채 다시 불러온다. 작성 중이 아니게 됐으면 상세 화면으로 간다
  reload: () => void;
}

export const CampaignFormContext =
  createContext<CampaignFormContextValue | null>(null);
