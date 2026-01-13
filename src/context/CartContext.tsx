'use client'

import { createContext, useContext, useState, useEffect, ReactNode } from 'react'

export type CartItem = {
  courseId: string
  courseTitle: string
  coursePrice: number
  courseSlug: string
  courseImage?: string
  courseDuration?: number
  courseCategory?: string
}

type CartContextType = {
  cartItems: CartItem[]
  addToCart: (item: CartItem) => void
  removeFromCart: (courseId: string) => void
  clearCart: () => void
}

const CartContext = createContext<CartContextType | undefined>(undefined)

export const CartProvider = ({ children }: { children: ReactNode }) => {
  const [cartItems, setCartItems] = useState<CartItem[]>([])

  // Function to reset corrupted cart data
  const resetCorruptedCart = () => {
    console.warn('Resetting corrupted cart data')
    setCartItems([])
    localStorage.removeItem('cart')
  }

  useEffect(() => {
    const storedCart = localStorage.getItem('cart')
    if (storedCart) {
      try {
        const parsedCart = JSON.parse(storedCart)
        // Ensure parsed data is an array
        if (Array.isArray(parsedCart)) {
          // Filter out any items that don't have courseId (old artist items)
          const validCourses = parsedCart.filter((item: any) => item.courseId)
          setCartItems(validCourses)
        } else {
          resetCorruptedCart()
        }
      } catch (error) {
        console.error('Error parsing cart data from localStorage:', error)
        resetCorruptedCart()
      }
    }
  }, [])

  useEffect(() => {
    localStorage.setItem('cart', JSON.stringify(cartItems))
  }, [cartItems])

  const addToCart = (item: CartItem) => {
    setCartItems(prev => {
      const currentItems = Array.isArray(prev) ? prev : []
      
      // Check if course already exists in cart
      const existing = currentItems.find(i => i.courseId === item.courseId)
      
      // For courses, we don't allow duplicates - just return existing cart
      if (existing) {
        return currentItems
      }
      
      return [...currentItems, item]
    })
  }

  const removeFromCart = (courseId: string) => {
    setCartItems(prev => {
      const currentItems = Array.isArray(prev) ? prev : []
      return currentItems.filter(i => i.courseId !== courseId)
    })
  }

  const clearCart = () => setCartItems([])

  return (
    <CartContext.Provider value={{ 
      cartItems: Array.isArray(cartItems) ? cartItems : [], 
      addToCart, 
      removeFromCart, 
      clearCart
    }}>
      {children}
    </CartContext.Provider>
  )
}

export const useCart = () => {
  const context = useContext(CartContext)
  if (!context) throw new Error('useCart must be used within CartProvider')
  return context
}
