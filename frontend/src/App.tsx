import { Route, Routes } from 'react-router-dom'
import RequireRole from './auth/RequireRole'
import OperatorLayout from './layouts/OperatorLayout'
import StudentLayout from './layouts/StudentLayout'
import CartPage from './pages/CartPage'
import ChangePasswordPage from './pages/ChangePasswordPage'
import LoginPage from './pages/LoginPage'
import OperatorLoginPage from './pages/OperatorLoginPage'
import Placeholder from './pages/Placeholder'
import ProductPage from './pages/ProductPage'
import ProductsPage from './pages/ProductsPage'

export default function App() {
  return (
    <Routes>
      <Route element={<StudentLayout />}>
        <Route index element={<ProductsPage />} />
        <Route path="products/:id" element={<ProductPage />} />
        <Route path="cart" element={<CartPage />} />
        <Route path="upload" element={<Placeholder title="Print a PDF" />} />
        <Route element={<RequireRole role="student" />}>
          <Route path="orders/:id" element={<Placeholder title="Order status" />} />
        </Route>
        <Route path="login" element={<LoginPage />} />
        <Route path="*" element={<Placeholder title="Page not found" />} />
      </Route>

      <Route path="operator/login" element={<main className="p-4"><OperatorLoginPage /></main>} />
      <Route element={<RequireRole role="operator" />}>
        <Route path="operator/change-password" element={<main className="p-4"><ChangePasswordPage /></main>} />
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
