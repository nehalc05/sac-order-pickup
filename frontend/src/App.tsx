import { Route, Routes } from 'react-router-dom'
import RequireRole from './auth/RequireRole'
import PageTransition from './components/PageTransition'
import OperatorLayout from './layouts/OperatorLayout'
import StudentLayout from './layouts/StudentLayout'
import CartPage from './pages/CartPage'
import CheckoutPage from './pages/CheckoutPage'
import CounterSalePage from './pages/CounterSalePage'
import InventoryPage from './pages/InventoryPage'
import ChangePasswordPage from './pages/ChangePasswordPage'
import LoginPage from './pages/LoginPage'
import ManageProductsPage from './pages/ManageProductsPage'
import OperatorLoginPage from './pages/OperatorLoginPage'
import OperatorOrderPage from './pages/OperatorOrderPage'
import OrderPage from './pages/OrderPage'
import Placeholder from './pages/Placeholder'
import ProductPage from './pages/ProductPage'
import ProductsPage from './pages/ProductsPage'
import QueuePage from './pages/QueuePage'
import SalesPage from './pages/SalesPage'
import UploadPage from './pages/UploadPage'
import Welcome from './pages/Welcome'

export default function App() {
  return (
    <Routes>
      <Route index element={<PageTransition><Welcome /></PageTransition>} />
      <Route path="welcome" element={<PageTransition><Welcome /></PageTransition>} />

      <Route path="/" element={<StudentLayout />}>
        <Route path="shop" element={<ProductsPage />} />
        <Route path="products/:id" element={<ProductPage />} />
        <Route path="cart" element={<CartPage />} />
        <Route element={<RequireRole role="student" />}>
          <Route path="upload" element={<UploadPage />} />
          <Route path="checkout" element={<CheckoutPage />} />
          <Route path="orders/current" element={<OrderPage />} />
          <Route path="orders/:id" element={<OrderPage />} />
        </Route>
        <Route path="login" element={<LoginPage />} />
        <Route path="register" element={<LoginPage />} />
        <Route path="*" element={<Placeholder title="Page not found" />} />
      </Route>

      <Route path="operator/login" element={<main className="p-4"><PageTransition><OperatorLoginPage /></PageTransition></main>} />
      <Route element={<RequireRole role="operator" />}>
        <Route path="operator/change-password" element={<main className="p-4"><PageTransition><ChangePasswordPage /></PageTransition></main>} />
        <Route path="operator" element={<OperatorLayout />}>
          <Route index element={<QueuePage />} />
          <Route path="orders/:id" element={<OperatorOrderPage />} />
          <Route path="counter-sale" element={<CounterSalePage />} />
          <Route path="products" element={<ManageProductsPage />} />
          <Route path="inventory" element={<InventoryPage />} />
          <Route path="sales" element={<SalesPage />} />
        </Route>
      </Route>
    </Routes>
  )
}
