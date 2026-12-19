import { useEffect, useEffectEvent, useState } from 'react';
import { useLocation } from 'react-router';

import {
  type CampaignPoster,
  getCampaignPoster,
  getPosterGeneration,
  getPosterGenerationFailureMessage,
  isPosterGenerationDone,
  POSTER_GENERATION_POLL_INTERVAL_MS,
} from '@owner/api/poster';

import type {
  PosterGenerationNotice,
  PosterGenerationProgress,
} from './campaignFormContext';
import { campaignSteps, getCampaignEditPath } from './campaignSteps';
import {
  clearPendingPosterGeneration,
  readPendingPosterGeneration,
  subscribePendingPosterGeneration,
} from './posterGenerationStorage';

const IDLE: PosterGenerationProgress = { status: 'idle' };

const readProgress = (campaignId: string): PosterGenerationProgress => {
  const generationId = readPendingPosterGeneration(campaignId);

  return generationId ? { status: 'running', generationId } : IDLE;
};

interface Tracked {
  campaignId: string;
  progress: PosterGenerationProgress;
}

// 포스터 생성 요청을 단계와 상관없이 조회한다. 포스터 단계를 떠나도 조회가 이어져, 끝나면 폼의 포스터를 채우고
// 포스터 단계 밖에 있을 때 끝났으면 알림을 남긴다. 캠페인을 불러오기 전에는 조회하지 않는다.
// 불러오기 전에 결과를 받으면 폼에 넣을 곳이 없어 포스터를 잃기 때문이다
export const usePosterGenerationWatcher = (
  campaignId: string,
  enabled: boolean,
  applyCreatedPoster: (poster: CampaignPoster) => void,
) => {
  const { pathname } = useLocation();
  const [tracked, setTracked] = useState<Tracked | null>(null);
  const [notice, setNotice] = useState<PosterGenerationNotice | null>(null);

  // 다른 캠페인으로 바뀌면 그 캠페인에 저장된 요청부터 다시 읽는다
  const progress =
    tracked?.campaignId === campaignId
      ? tracked.progress
      : readProgress(campaignId);
  const runningGenerationId =
    enabled && progress.status === 'running' ? progress.generationId : null;

  // 그릴 때마다 새로 만들어지는 값을 조회 effect가 매번 다시 돌지 않게 읽는다
  const apply = useEffectEvent(applyCreatedPoster);
  const isAwayFromPoster = useEffectEvent(() => {
    const posterStep = campaignSteps.find(({ id }) => id === 'poster');

    return (
      posterStep === undefined ||
      pathname !== getCampaignEditPath(campaignId, posterStep)
    );
  });

  // 포스터 단계가 요청을 보내면 알려 와서 이어서 조회한다
  useEffect(
    () =>
      subscribePendingPosterGeneration(campaignId, (generationId) =>
        setTracked({
          campaignId,
          progress: { status: 'running', generationId },
        }),
      ),
    [campaignId],
  );

  // 만드는 동안 상태를 다시 조회한다. 끝나면 저장된 포스터를 불러온다.
  // 조회가 일시적으로 실패하면 다음 간격에 다시 조회하고, 그 요청이 없으면(POSTER-031) 기다리기를 그만둔다
  useEffect(() => {
    if (!runningGenerationId) {
      return;
    }

    let ignore = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const finish = (
      next: Omit<PosterGenerationNotice, 'awayFromPoster'> | null,
    ) => {
      clearPendingPosterGeneration(campaignId);
      setTracked({ campaignId, progress: IDLE });
      setNotice(next && { ...next, awayFromPoster: isAwayFromPoster() });
    };

    const poll = async () => {
      const result = await getPosterGeneration(campaignId, runningGenerationId);

      if (ignore) {
        return;
      }

      if (!result.ok) {
        if (result.code === 'POSTER-031') {
          finish(null);
          return;
        }

        timer = setTimeout(poll, POSTER_GENERATION_POLL_INTERVAL_MS);
        return;
      }

      if (!isPosterGenerationDone(result.data)) {
        timer = setTimeout(poll, POSTER_GENERATION_POLL_INTERVAL_MS);
        return;
      }

      if (result.data.status === 'FAILED') {
        finish({
          kind: 'failed',
          message: getPosterGenerationFailureMessage(result.data.errorCode),
        });
        return;
      }

      const saved = await getCampaignPoster(campaignId);

      if (ignore) {
        return;
      }

      if (!saved.ok || !saved.data) {
        finish({
          kind: 'failed',
          message: '포스터는 만들었지만 불러오지 못했어요. 새로고침해 주세요.',
        });
        return;
      }

      apply(saved.data.poster);
      finish({
        kind: 'done',
        message: '포스터 단계에서 확인하고 문구를 고칠 수 있어요.',
      });
    };

    void poll();

    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [campaignId, runningGenerationId]);

  // 다른 단계에서 알림을 읽었다. 실패 사유는 포스터 단계에 남기고 완료 알림은 지운다
  const acknowledgeNotice = () =>
    setNotice((prev) =>
      prev?.kind === 'failed' ? { ...prev, awayFromPoster: false } : null,
    );

  const dismissNotice = () => setNotice(null);

  return { acknowledgeNotice, dismissNotice, notice, progress };
};
