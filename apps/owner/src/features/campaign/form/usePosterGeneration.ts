import { useEffect, useEffectEvent, useRef, useState } from 'react';

import {
  type CampaignPoster,
  carryEditedPosterText,
  getCampaignPoster,
  getPosterGeneration,
  getPosterGenerationFailureMessage,
  isPosterGenerationDone,
  POSTER_GENERATION_POLL_INTERVAL_MS,
  type PosterGenerationRequest,
  requestPosterGeneration,
} from '@owner/api/poster';

import {
  clearPendingPosterGeneration,
  readPendingPosterGeneration,
  savePendingPosterGeneration,
  subscribePendingPosterGeneration,
} from './posterGenerationStorage';

// 생성 요청의 진행 상태. 만드는 동안에는 생성 요청 ID로 상태를 다시 조회한다.
// resultFailed는 생성은 끝났지만 만든 포스터를 불러오지 못한 상태라, 추적하던 ID를 남겨 결과만 다시 가져올 수 있게 한다.
// statusUnknown은 상태 조회가 계속 실패해 생성 중인지 알 수 없는 상태라 확인 단계의 활성화를 막지 않고, 다시 확인할 수 있게 ID를 남긴다
export type PosterGenerationState =
  | { status: 'idle' }
  | { status: 'requesting' }
  | { status: 'running'; generationId: string }
  | { status: 'failed'; message: string }
  | { status: 'resultFailed'; generationId: string }
  | { status: 'statusUnknown'; generationId: string };

// 요청을 보냈거나 만드는 중이면 서버가 포스터를 곧 바꾼다
export const isPosterGenerating = ({ status }: PosterGenerationState) =>
  status === 'requesting' || status === 'running';

// 생성이 끝난 뒤 결과 조회가 실패하면 이 횟수까지 결과만 다시 조회한다
const RESULT_FETCH_MAX_ATTEMPTS = 3;

// 상태 조회가 연달아 이 횟수만큼 실패하면(POSTER-031 제외) 생성 중인지 알 수 없는 상태로 둔다
const STATUS_POLL_MAX_FAILURES = 5;

type SetPoster = (
  updater: (prev: CampaignPoster | null) => CampaignPoster | null,
) => void;

// 포스터 생성의 요청과 상태 조회를 포스터 단계가 아니라 등록 폼이 떠 있는 동안 맡는다.
// 점주가 확인 단계나 다른 단계로 가도 조회가 이어지고, 끝나면 만든 포스터를 폼에 넣어 미리보기에 바로 보이게 한다.
// 새로고침해도 이어서 조회하도록 요청 ID를 sessionStorage에 둔다
export const usePosterGeneration = (
  campaignId: string,
  isEnabled: boolean,
  setPoster: SetPoster,
) => {
  const [generation, setGeneration] = useState<PosterGenerationState>(() => {
    const generationId = readPendingPosterGeneration(campaignId);

    return generationId
      ? { status: 'running', generationId }
      : { status: 'idle' };
  });
  // 가장 최근 생성 요청이 거절된 사유. 앞 요청의 조회를 이어 가는 중에도 지우지 않고 보여준다
  const [requestError, setRequestError] = useState<string>();
  // 생성 요청의 순번이다. 더 새 요청이 시작됐으면 먼저 보낸 요청의 늦은 응답은 버린다
  const requestSeqRef = useRef(0);
  // 생성이 끝나 만든 포스터를 불러오는 데 성공한 횟수. 등록 폼이 "만든 포스터가 들어왔다"를 포스터 내용 비교 없이 알 수 있게 한다
  const [resultCount, setResultCount] = useState(0);

  // 응답 전에 폼을 나갔다가 같은 캠페인의 폼을 다시 열면, 앞 폼이 보낸 요청의 접수 응답이 이 폼에 알림으로 온다.
  // 이 폼이 아무것도 만들지 않을 때만 이어서 조회한다. 이 폼이 보냈거나 조회 중인 더 새 요청이 있으면 그 알림은 버린다
  useEffect(
    () =>
      subscribePendingPosterGeneration(campaignId, (generationId) =>
        setGeneration((prev) =>
          prev.status === 'requesting' || prev.status === 'running'
            ? prev
            : { status: 'running', generationId },
        ),
      ),
    [campaignId],
  );

  const runningGenerationId =
    generation.status === 'running' ? generation.generationId : null;

  // 폼의 setPoster는 그릴 때마다 새로 만들어져, 조회 effect가 그때마다 다시 돌지 않게 effect 이벤트로 감싼다
  const applyCreatedPoster = useEffectEvent((created: CampaignPoster) =>
    // 아직 저장하지 않고 점주가 고친 필드만 남긴다. 고치지 않은 필드는 서버가 새 포스터에 이어 준 값을 쓴다
    setPoster((prev) =>
      prev
        ? { ...created, text: carryEditedPosterText(prev, created) }
        : created,
    ),
  );

  // 만드는 동안 상태를 다시 조회한다. 끝나면 저장된 포스터를 불러온다.
  // 조회가 일시적으로 실패하면 다음 간격에 다시 조회하고, 그 요청이 없으면(POSTER-031) 기다리기를 그만둔다
  useEffect(() => {
    if (!isEnabled || !runningGenerationId) {
      return;
    }

    let ignore = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let resultAttempts = 0;
    let statusFailures = 0;

    const finish = (next: PosterGenerationState) => {
      // 추적한 ID만 정리한다. 그사이 다른 요청이 접수되어 남아 있으면 그 추적으로 넘긴다
      const otherId = clearPendingPosterGeneration(
        campaignId,
        runningGenerationId,
      );

      setGeneration(
        otherId ? { status: 'running', generationId: otherId } : next,
      );
    };

    // 생성은 성공했으므로 결과 조회가 실패해도 생성 실패로 보지 않는다. 추적하던 ID를 지우지 않고 결과만 다시 조회한다
    const fetchResult = async () => {
      const saved = await getCampaignPoster(campaignId);

      if (ignore) {
        return;
      }

      if (saved.ok && saved.data) {
        applyCreatedPoster(saved.data.poster);
        setResultCount((count) => count + 1);
        finish({ status: 'idle' });
        return;
      }

      resultAttempts += 1;

      if (resultAttempts < RESULT_FETCH_MAX_ATTEMPTS) {
        timer = setTimeout(fetchResult, POSTER_GENERATION_POLL_INTERVAL_MS);
        return;
      }

      setGeneration({
        status: 'resultFailed',
        generationId: runningGenerationId,
      });
    };

    const poll = async () => {
      const result = await getPosterGeneration(campaignId, runningGenerationId);

      if (ignore) {
        return;
      }

      if (!result.ok) {
        if (result.code === 'POSTER-031') {
          finish({ status: 'idle' });
          return;
        }

        statusFailures += 1;

        if (statusFailures >= STATUS_POLL_MAX_FAILURES) {
          setGeneration({
            status: 'statusUnknown',
            generationId: runningGenerationId,
          });
          return;
        }

        timer = setTimeout(poll, POSTER_GENERATION_POLL_INTERVAL_MS);
        return;
      }

      statusFailures = 0;

      if (!isPosterGenerationDone(result.data)) {
        timer = setTimeout(poll, POSTER_GENERATION_POLL_INTERVAL_MS);
        return;
      }

      if (result.data.status === 'FAILED') {
        finish({
          status: 'failed',
          message: getPosterGenerationFailureMessage(result.data.errorCode),
        });
        return;
      }

      await fetchResult();
    };

    void poll();

    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [campaignId, isEnabled, runningGenerationId]);

  const generatePoster = async (body: PosterGenerationRequest) => {
    requestSeqRef.current += 1;
    const seq = requestSeqRef.current;

    setRequestError(undefined);
    setGeneration({ status: 'requesting' });

    const result = await requestPosterGeneration(campaignId, body);

    // 접수 응답이 늦게 와서 그사이 시작한 더 새 요청이 있으면, 그 요청의 추적 ID를 이전 ID로 덮지 않는다
    if (seq !== requestSeqRef.current) {
      return;
    }

    if (!result.ok) {
      // 거절 사유는 추적 상태와 따로 둬서, 앞 요청의 조회를 이어 가도 사유가 사라지지 않게 한다
      setRequestError(
        result.message ??
          '포스터를 만들지 못했어요. 잠시 후 다시 시도해 주세요.',
      );

      // 요청 중에 앞 폼이 보낸 요청의 접수 알림이 와서 버려졌거나 앞 요청의 결과를 못 불러온 채였다면 그 ID가 저장소에 남아 있다.
      // 그 요청을 이어서 조회한다
      const acceptedId = readPendingPosterGeneration(campaignId);

      setGeneration(
        acceptedId
          ? { status: 'running', generationId: acceptedId }
          : { status: 'idle' },
      );
      return;
    }

    savePendingPosterGeneration(campaignId, result.data.generationId);
    setGeneration({
      status: 'running',
      generationId: result.data.generationId,
    });
  };

  // 결과를 불러오지 못했거나 상태를 확인하지 못해 멈춘 상태에서 같은 요청의 조회를 다시 시작한다
  const resumePosterTracking = () =>
    setGeneration((prev) =>
      prev.status === 'resultFailed' || prev.status === 'statusUnknown'
        ? { status: 'running', generationId: prev.generationId }
        : prev,
    );

  return {
    generation,
    generatePoster,
    requestError,
    resultCount,
    resumePosterTracking,
  };
};
