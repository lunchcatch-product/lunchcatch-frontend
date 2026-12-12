import { lazy } from 'react';

import {
  loadAdminAccountManagementPage,
  loadCampaignManagementPage,
  loadDashboardPage,
  loadFraudManagementPage,
  loadMemberManagementPage,
  loadPointSettlementPage,
} from './pageLoaders';

// lazy 정의는 렌더 밖에서 유지해 다시 그려도 같은 컴포넌트를 사용한다.
export const DashboardPage = lazy(loadDashboardPage);
export const CampaignManagementPage = lazy(loadCampaignManagementPage);
export const PointSettlementPage = lazy(loadPointSettlementPage);
export const MemberManagementPage = lazy(loadMemberManagementPage);
export const FraudManagementPage = lazy(loadFraudManagementPage);
export const AdminAccountManagementPage = lazy(loadAdminAccountManagementPage);
