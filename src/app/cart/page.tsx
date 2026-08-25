'use client'

import Link from 'next/link'
import { useCart } from '@/context/CartContext'

export default function CartPage() {
  const { cartItems, removeFromCart, clearCart } = useCart()
  const items = Array.isArray(cartItems) ? cartItems : []
  const total = items.reduce((sum, item) => sum + (Number(item.coursePrice) || 0), 0)

  return (
    <main className="min-h-screen bg-gray-50">
      <div className="container mx-auto px-4 py-12 max-w-4xl">
        <div className="flex items-center justify-between mb-8">
          <h1 className="text-3xl font-bold text-gray-900">Your Cart</h1>
          <Link href="/courses" className="text-blue-600 hover:text-blue-700 font-medium">
            Continue browsing
          </Link>
        </div>

        {items.length === 0 ? (
          <div className="bg-white border border-gray-200 rounded-2xl p-10 text-center">
            <p className="text-gray-600 mb-6">Your cart is empty.</p>
            <Link
              href="/courses"
              className="inline-block bg-blue-600 text-white font-semibold py-3 px-6 rounded-full hover:bg-blue-700 transition-colors"
            >
              Browse Courses
            </Link>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="bg-white border border-gray-200 rounded-2xl divide-y divide-gray-100 overflow-hidden">
              {items.map((item) => (
                <div key={item.courseId} className="flex gap-4 p-5 items-start">
                  {item.courseImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.courseImage}
                      alt={item.courseTitle}
                      className="w-20 h-20 object-cover rounded-lg bg-gray-100"
                    />
                  ) : (
                    <div className="w-20 h-20 rounded-lg bg-gray-100 flex-shrink-0" />
                  )}
                  <div className="flex-1 min-w-0">
                    <Link
                      href={`/course/${item.courseSlug}`}
                      className="font-semibold text-gray-900 hover:text-blue-600 line-clamp-2"
                    >
                      {item.courseTitle}
                    </Link>
                    <div className="mt-1 text-sm text-gray-500 space-x-3">
                      {item.courseCategory && <span>{item.courseCategory}</span>}
                      {item.courseDuration != null && <span>{item.courseDuration} hrs</span>}
                    </div>
                    <p className="mt-2 font-semibold text-gray-900">
                      ${Number(item.coursePrice || 0).toFixed(2)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeFromCart(item.courseId)}
                    className="text-sm text-red-600 hover:text-red-700 font-medium"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>

            <div className="bg-white border border-gray-200 rounded-2xl p-6">
              <div className="flex items-center justify-between mb-4">
                <span className="text-gray-600">Subtotal ({items.length} course{items.length === 1 ? '' : 's'})</span>
                <span className="text-2xl font-bold text-gray-900">${total.toFixed(2)}</span>
              </div>
              <p className="text-sm text-gray-500 mb-4">
                Checkout is coming soon. Your selections are saved in this browser.
              </p>
              <div className="flex flex-col sm:flex-row gap-3">
                <Link
                  href="/courses"
                  className="flex-1 text-center bg-blue-600 text-white font-semibold py-3 px-6 rounded-full hover:bg-blue-700 transition-colors"
                >
                  Browse More Courses
                </Link>
                <button
                  type="button"
                  onClick={clearCart}
                  className="flex-1 text-center border border-gray-300 text-gray-700 font-semibold py-3 px-6 rounded-full hover:bg-gray-50 transition-colors"
                >
                  Clear Cart
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  )
}
