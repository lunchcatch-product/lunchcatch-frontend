import { createBrowserRouter, Navigate } from 'react-router';

import { RequireAdminAuth } from '@admin/auth/RequireAdminAuth';
import { AdminLayout } from '@admin/layout/AdminLayout';
import { LoginPage } from '@admin/pages/LoginPage';

import {
  AdminAccountManagementPage,
  CampaignManagementPage,
  DashboardPage,
  FraudManagementPage,
  MemberManagementPage,
  PointSettlementPage,
} from './lazyPages';

// 로그인 화면만 공개하고 모든 관리자 메뉴는 인증 가드와 공통 레이아웃 아래에 둔다.
export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: <RequireAdminAuth />,
    children: [
      {
        element: <AdminLayout />,
        children: [
          { index: true, element: <Navigate replace to="/dashboard" /> },
          {
            path: '/dashboard',
            element: <DashboardPage />,
          },
          { path: '/campaigns', element: <CampaignManagementPage /> },
          { path: '/settlements', element: <PointSettlementPage /> },
          { path: '/members', element: <MemberManagementPage /> },
          { path: '/fraud', element: <FraudManagementPage /> },
          { path: '/admin-accounts', element: <AdminAccountManagementPage /> },
          // 정의되지 않은 주소가 빈 화면으로 남지 않도록 기본 메뉴로 보낸다.
          { path: '*', element: <Navigate replace to="/dashboard" /> },
        ],
      },
    ],
  },
]);
