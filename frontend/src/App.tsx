import { Route, Routes } from 'react-router-dom'
import OperatorLayout from './layouts/OperatorLayout'
import StudentLayout from './layouts/StudentLayout'
import RequireAuth from './auth/RequireAuth'
import Cart from './pages/Cart'
import CounterSale from './pages/CounterSale'
import OperatorChangePassword from './pages/OperatorChangePassword'
import OperatorInventory from './pages/OperatorInventory'
import OperatorLogin from './pages/OperatorLogin'
import OperatorOrderDetail from './pages/OperatorOrderDetail'
import OperatorProducts from './pages/OperatorProducts'
import OperatorQueue from './pages/OperatorQueue'
import OrderStatus from './pages/OrderStatus'
import Placeholder from './pages/Placeholder'
import ProductDetail from './pages/ProductDetail'
import Products from './pages/Products'
import Sales from './pages/Sales'
import StudentEntry from './pages/StudentEntry'
import Upload from './pages/Upload'
import Welcome from './pages/Welcome'

export default function App() {
  return (
    <Routes>
      <Route path="welcome" element={<Welcome />} />

      <Route element={<StudentLayout />}>
        <Route index element={<Products />} />
        <Route path="products/:id" element={<ProductDetail />} />
        <Route
          path="cart"
          element={
            <RequireAuth role="student">
              <Cart />
            </RequireAuth>
          }
        />
        <Route
          path="upload"
          element={
            <RequireAuth role="student">
              <Upload />
            </RequireAuth>
          }
        />
        <Route
          path="orders/current"
          element={
            <RequireAuth role="student">
              <OrderStatus current />
            </RequireAuth>
          }
        />
        <Route
          path="orders/:id"
          element={
            <RequireAuth role="student">
              <OrderStatus />
            </RequireAuth>
          }
        />
        <Route path="login" element={<StudentEntry mode="login" />} />
        <Route path="register" element={<StudentEntry mode="register" />} />
        <Route path="*" element={<Placeholder title="Page not found" />} />
      </Route>

      <Route path="operator/login" element={<OperatorLogin />} />
      <Route
        path="operator/change-password"
        element={
          <RequireAuth role="operator">
            <OperatorChangePassword />
          </RequireAuth>
        }
      />
      <Route
        path="operator"
        element={
          <RequireAuth role="operator">
            <OperatorLayout />
          </RequireAuth>
        }
      >
        <Route index element={<OperatorQueue />} />
        <Route path="orders/:id" element={<OperatorOrderDetail />} />
        <Route path="counter-sale" element={<CounterSale />} />
        <Route path="products" element={<OperatorProducts />} />
        <Route path="inventory" element={<OperatorInventory />} />
        <Route path="sales" element={<Sales />} />
      </Route>
    </Routes>
  )
}
