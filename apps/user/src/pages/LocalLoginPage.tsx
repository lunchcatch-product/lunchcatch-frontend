import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';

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
  // 개발 모드에서 effect가 두 번 실행돼도 한 번만 로그인한다
  const hasRequested = useRef(false);

  useEffect(() => {
    if (hasRequested.current || !memberId) return;
    hasRequested.current = true;

    // 쿠키만 필요하므로 이동은 따라가지 않는다. 쿠키는 이동 응답에 실려 와서 이동하지 않아도 저장된다
    fetch(`${LOGIN_PATH}?memberId=${encodeURIComponent(memberId)}`, {
      credentials: 'include',
      redirect: 'manual',
    })
      .then(() => fetchMyProfile())
      .then((profile) => {
        login({
          id: String(profile.memberId),
          nickname: profile.nickname,
          isOnboarded: profile.onboardingCompleted,
        });
        navigate('/swipe', { replace: true });
      })
      .catch(() => setFailed(true));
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
