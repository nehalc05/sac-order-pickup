import { Route, Routes } from 'react-router-dom'
import RequireRole from './auth/RequireRole'
import OperatorLayout from './layouts/OperatorLayout'
import StudentLayout from './layouts/StudentLayout'
import LoginPage from './pages/LoginPage'
import Placeholder from './pages/Placeholder'
import RegisterPage from './pages/RegisterPage'

export default function App() {
  return (
    <Routes>
      <Route element={<StudentLayout />}>
        <Route index element={<Placeholder title="Products" />} />
        <Route path="products/:id" element={<Placeholder title="Product details" />} />
        <Route path="cart" element={<Placeholder title="Your cart" />} />
        <Route path="upload" element={<Placeholder title="Print a PDF" />} />
        <Route element={<RequireRole role="student" />}>
          <Route path="orders/:id" element={<Placeholder title="Order status" />} />
        </Route>
        <Route path="login" element={<LoginPage />} />
        <Route path="register" element={<RegisterPage />} />
        <Route path="*" element={<Placeholder title="Page not found" />} />
      </Route>

      <Route path="operator/login" element={<main className="p-4"><LoginPage operator /></main>} />
      <Route element={<RequireRole role="operator" />}>
        <Route path="operator" element={<OperatorLayout />}>
          <Route index element={<Placeholder title="Order queue" />} />
          <Route path="orders/:id" element={<Placeholder title="Order details" />} />
          <Route path="counter-sale" element={<Placeholder title="Counter sale" />} />
          <Route path="products" element={<Placeholder title="Manage products" />} />
          <Route path="inventory" element={<Placeholder title="Inventory" />} />
          <Route path="sales" element={<Placeholder title="Sales" />} />
        </Route>
      </Route>
    </Routes>
  )
}
