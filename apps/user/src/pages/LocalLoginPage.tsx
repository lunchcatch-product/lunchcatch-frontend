import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';

import { API_BASE_URL } from '@user/api/client';
import { fetchMyProfile } from '@user/api/member';
import { useAuth } from '@user/auth/useAuth';

const LOGIN_PATH = '/v1/local/member-login';

// 개발 서버에서만 쓰는 로컬 로그인. 카카오 앱 키가 없는 로컬에서 회원 번호만으로 로그인한 상태로 들어간다.
// 로컬 백엔드(local 프로필)가 로그인 쿠키를 심으면 내 정보로 로그인 정보를 채운다. 사용: /local-login?memberId=10000004
const LocalLoginPage = () => {
  const navigate = useNavigate();
  const { login } = useAuth();
  const [searchParams] = useSearchParams();
  const memberId = searchParams.get('memberId');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!memberId) return;

    // 화면을 벗어나면 늦게 온 응답으로 로그인하거나 이동하지 않는다.
    // 개발 모드에서 effect가 두 번 실행되면 앞의 것을 버리고 뒤의 것이 끝낸다. 같은 회원의 로그인이라 두 번 보내도 같다
    let ignore = false;

    // 쿠키만 필요하므로 이동은 따라가지 않는다. 쿠키는 이동 응답에 실려 와서 이동하지 않아도 저장된다.
    // 프로필 조회와 같은 서버로 보내야 그 쿠키가 조회에 실린다
    fetch(
      `${API_BASE_URL}${LOGIN_PATH}?memberId=${encodeURIComponent(memberId)}`,
      { credentials: 'include', redirect: 'manual' },
    )
      .then((response) => {
        // 정상 응답은 이동이다. 수동 이동은 열 수 없는 응답(opaqueredirect)으로 온다. 그 밖의 오류는 로그인이 되지 않은 것이다
        if (response.type !== 'opaqueredirect' && !response.ok) {
          throw new Error(`로컬 로그인 실패: ${response.status}`);
        }

        return fetchMyProfile();
      })
      .then((profile) => {
        if (ignore) return;

        // 이미 다른 회원으로 로그인해 있던 쿠키가 아니라 요청한 회원인지 확인한다
        if (String(profile.memberId) !== memberId) {
          throw new Error('요청한 회원과 다른 회원으로 로그인됨');
        }

        login({
          id: String(profile.memberId),
          nickname: profile.nickname,
          isOnboarded: profile.onboardingCompleted,
        });
        navigate('/swipe', { replace: true });
      })
      .catch(() => {
        if (!ignore) setFailed(true);
      });

    return () => {
      ignore = true;
    };
  }, [login, memberId, navigate]);

  return (
    <main className="flex flex-1 items-center justify-center px-page text-center">
      <p className="text-body-mobile text-text-secondary">
        {!memberId
          ? '주소에 memberId를 붙여 주세요. 예: /local-login?memberId=10000004'
          : failed
            ? '로컬 로그인에 실패했어요. 로컬 백엔드가 local 프로필로 떠 있고 활성 회원 번호인지 확인해 주세요.'
            : '로컬 로그인 중이에요'}
      </p>
    </main>
  );
};

export default LocalLoginPage;
