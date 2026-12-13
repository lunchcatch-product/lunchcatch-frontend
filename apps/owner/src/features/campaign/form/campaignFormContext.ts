import { createContext } from 'react';

import type { CampaignStepKey, CampaignValues } from '@owner/api/campaign';
import type { PlatformSettings } from '@owner/api/platform';
import type { PosterGenerationRequest } from '@owner/api/poster';

import type { PosterGenerationState } from './usePosterGeneration';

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
  // 포스터 생성을 요청하고, 접수되면 끝날 때까지 상태를 조회해 만든 포스터를 폼에 넣는다
  generatePoster: (body: PosterGenerationRequest) => Promise<void>;
  // 만든 포스터를 불러오지 못했거나 생성 상태를 확인하지 못해 멈췄을 때 같은 요청의 조회를 다시 시작한다
  resumePosterTracking: () => void;
  // 서버에 저장된 캠페인을 지금 화면을 둔 채 다시 불러온다. 작성 중이 아니게 됐으면 상세 화면으로 간다
  reload: () => void;
}

export const CampaignFormContext =
  createContext<CampaignFormContextValue | null>(null);
