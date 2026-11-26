import { Outlet } from 'react-router-dom'
import { AdminAuthProvider } from '../../context/AdminAuthContext.jsx'

function AdminRouteOutlet() {
  return (
    <AdminAuthProvider>
      <Outlet />
    </AdminAuthProvider>
  )
}

export default AdminRouteOutlet
