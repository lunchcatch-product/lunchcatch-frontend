import { RouterProvider } from 'react-router/dom';

import { AdminAuthProvider } from '@admin/auth/AdminAuthProvider';

import { router } from './router';

const App = () => (
  <AdminAuthProvider>
    <RouterProvider router={router} />
  </AdminAuthProvider>
);

export default App;
