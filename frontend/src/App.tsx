import { Route, Routes } from 'react-router-dom'
import OperatorLayout from './layouts/OperatorLayout'
import StudentLayout from './layouts/StudentLayout'
import Placeholder from './pages/Placeholder'
import StudentEntry from './pages/StudentEntry'

export default function App() {
  return (
    <Routes>
      <Route element={<StudentLayout />}>
        <Route index element={<Placeholder title="Products" />} />
        <Route path="products/:id" element={<Placeholder title="Product details" />} />
        <Route path="cart" element={<Placeholder title="Your cart" />} />
        <Route path="upload" element={<Placeholder title="Print a PDF" />} />
        <Route path="orders/:id" element={<Placeholder title="Order status" />} />
        <Route path="login" element={<StudentEntry mode="login" />} />
        <Route path="register" element={<StudentEntry mode="register" />} />
        <Route path="*" element={<Placeholder title="Page not found" />} />
      </Route>

      <Route path="operator/login" element={<main className="p-4"><Placeholder title="Operator log in" /></main>} />
      {/* Stage 2: protect these routes before connecting real data */}
      <Route path="operator" element={<OperatorLayout />}>
        <Route index element={<Placeholder title="Order queue" />} />
        <Route path="orders/:id" element={<Placeholder title="Order details" />} />
        <Route path="counter-sale" element={<Placeholder title="Counter sale" />} />
        <Route path="products" element={<Placeholder title="Manage products" />} />
        <Route path="inventory" element={<Placeholder title="Inventory" />} />
        <Route path="sales" element={<Placeholder title="Sales" />} />
      </Route>
    </Routes>
  )
}
