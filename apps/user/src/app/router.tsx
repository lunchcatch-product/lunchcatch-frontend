import { createBrowserRouter, Navigate, Outlet } from 'react-router';

import RequireAuth from '@user/auth/RequireAuth';
import { OnboardingProvider } from '@user/features/onboarding/OnboardingProvider';
import OnboardingStepGuard from '@user/features/onboarding/OnboardingStepGuard';
import CouponLayout from '@user/layout/CouponLayout';
import StackLayout from '@user/layout/StackLayout';
import TabLayout from '@user/layout/TabLayout';
import CouponHistoryPage from '@user/pages/CouponHistoryPage';
import CouponPage from '@user/pages/CouponPage';
import ExplorePage from '@user/pages/ExplorePage';
import KakaoCallbackPage from '@user/pages/KakaoCallbackPage';
import LocalLoginPage from '@user/pages/LocalLoginPage';
import LocationSettingsPage from '@user/pages/LocationSettingsPage';
import LoginPage from '@user/pages/LoginPage';
import MyPage from '@user/pages/MyPage';
import OnboardingConsentPage from '@user/pages/OnboardingConsentPage';
import OnboardingLocationPage from '@user/pages/OnboardingLocationPage';
import OnboardingPersonalizationPage from '@user/pages/OnboardingPersonalizationPage';
import SettingsPage from '@user/pages/SettingsPage';
import SplashPage from '@user/pages/SplashPage';
import StoreDetailPage from '@user/pages/StoreDetailPage';
import SwipePage from '@user/pages/SwipePage';
import TutorialPage from '@user/pages/TutorialPage';
import WishlistPage from '@user/pages/WishlistPage';
import WithdrawPage from '@user/pages/WithdrawPage';

export const router = createBrowserRouter([
  // 개발 서버에서만 연다. 배포 빌드에는 이 경로와 화면이 들어가지 않는다
  ...(import.meta.env.DEV
    ? [{ path: '/local-login', element: <LocalLoginPage /> }]
    : []),
  {
    element: <RequireAuth access="guest" />,
    children: [
      { path: '/', element: <SplashPage /> },
      { path: '/login', element: <LoginPage /> },
    ],
  },
  // 카카오에서 돌아오는 주소. 서버 설정(KAKAO_REDIRECT_URI)과 같아야 한다
  // 로그인뿐 아니라 로그인한 회원의 탈퇴 재인증도 여기로 돌아와서 접근 제어 밖에 둔다
  { path: '/oauth/callback', element: <KakaoCallbackPage /> },
  {
    element: <RequireAuth access="onboarding" />,
    children: [
      {
        element: (
          <OnboardingProvider>
            <Outlet />
          </OnboardingProvider>
        ),
        children: [
          // 온보딩의 마지막 단계인 서비스 안내. 상단 바와 하단 고정 버튼 틀(StackLayout) 없이 한 화면을 다 쓴다
          {
            path: '/onboarding/tutorial',
            element: (
              <OnboardingStepGuard step="tutorial">
                <TutorialPage />
              </OnboardingStepGuard>
            ),
          },
          {
            element: <StackLayout />,
            children: [
              {
                path: '/onboarding',
                element: <Navigate replace to="/onboarding/consent" />,
              },
              {
                path: '/onboarding/consent',
                element: <OnboardingConsentPage />,
              },
              {
                path: '/onboarding/personalization',
                element: (
                  <OnboardingStepGuard step="personalization">
                    <OnboardingPersonalizationPage />
                  </OnboardingStepGuard>
                ),
              },
              {
                path: '/onboarding/location',
                element: (
                  <OnboardingStepGuard step="location">
                    <OnboardingLocationPage />
                  </OnboardingStepGuard>
                ),
              },
            ],
          },
        ],
      },
    ],
  },
  {
    element: <RequireAuth access="member" />,
    children: [
      // 하단 탭바 없이 사진부터 한 화면을 다 쓰고, 아래에 쿠폰 버튼을 고정한다
      { path: '/stores/:storeId', element: <StoreDetailPage /> },
      {
        element: <StackLayout />,
        children: [
          { path: '/my/location', element: <LocationSettingsPage /> },
          { path: '/my/settings', element: <SettingsPage /> },
          { path: '/my/withdraw', element: <WithdrawPage /> },
          // 스와이프·탐색 헤더의 알림 아이콘으로 들어온다
        ],
      },
      {
        element: <TabLayout />,
        children: [
          { path: '/swipe', element: <SwipePage /> },
          { path: '/explore', element: <ExplorePage /> },
          {
            // 쿠폰함은 찜 목록, 사용 가능, 사용 내역 세 탭으로 나뉜다
            path: '/coupons',
            element: <CouponLayout />,
            children: [
              { index: true, element: <CouponPage /> },
              { path: 'wishlist', element: <WishlistPage /> },
              { path: 'history', element: <CouponHistoryPage /> },
            ],
          },
          { path: '/my', element: <MyPage /> },
        ],
      },
    ],
  },
  // 없는 주소는 첫 화면으로 보내고, RequireAuth가 상태에 맞는 화면으로 다시 보낸다
  { path: '*', element: <Navigate replace to="/" /> },
]);
