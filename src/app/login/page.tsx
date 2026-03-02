'use client'

import { useState, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { supabase } from '@/lib/supabaseClient'
import Link from 'next/link'

export default function LoginPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [userType, setUserType] = useState<'admin' | 'client' | null>(null)
  const [showForgotPassword, setShowForgotPassword] = useState(false)
  const [resetEmailSent, setResetEmailSent] = useState(false)
  const [showPassword, setShowPassword] = useState(false)

  // This useEffect hook is crucial for handling the auth callback.
  // It listens for the SIGNED_IN event which Supabase triggers
  // after a user clicks the confirmation link.
  useEffect(() => {
    // This is the correct way to handle the auth state change.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      // This event fires automatically after the user clicks the verification link.
      if (event === 'SIGNED_IN') {
        setSuccess('✅ Email verified successfully! You can now log in.');
      }
    });

    // This part just shows a helpful message while Supabase works in the background.
    if (searchParams.get('verified')) {
      setSuccess('Verifying email, please wait...');
    }
    
    // This cleans up the listener when you navigate away.
    return () => {
      subscription?.unsubscribe();
    };
  }, [searchParams]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    setSuccess('')

    try {
      console.log('Attempting login with email:', email)
      console.log('Supabase configured:', supabase !== null, 'URL:', process.env.NEXT_PUBLIC_SUPABASE_URL ? 'Set' : 'Not set')
      
      // First, try admin login
      try {
        const adminResponse = await fetch('/api/admin/login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ email, password }),
        })

        if (adminResponse.ok) {
          const adminData = await adminResponse.json()
          console.log('Admin user authenticated:', adminData.admin)
          setUserType('admin')
          
          // Store admin session in localStorage
          localStorage.setItem('adminSession', JSON.stringify({
            admin: adminData.admin,
            sessionToken: adminData.sessionToken,
            timestamp: Date.now()
          }))
          
          router.push('/admin-dashboard')
          return
        }
      } catch (adminError) {
        console.log('Admin login failed, trying regular auth:', adminError)
      }

      // If admin login fails, try regular Supabase auth for clients
      try {
        const { data, error } = await supabase.auth.signInWithPassword({
          email,
          password,
        })

        if (error) {
          console.log('Auth error:', error)
          setError(error.message || 'Authentication failed')
        } else if (data.user) {
          console.log('User authenticated:', data.user.email)

          // Check if user is a client
          const { data: client, error: clientError } = await supabase
            .from('clients')
            .select('id, status')
            .eq('email', email)
            .single()

          console.log('Client check result:', { client, clientError })

          if (clientError || !client) {
            setError('No client or admin account found with this email')
          } else {
            setUserType('client')
            
            // Check if client account is approved
            if (client.status === 'pending') {
              setError('Your account is pending admin approval. You will be notified once approved.')
            } else {
              // Redirect to homepage for clients (client dashboard doesn't exist yet)
              router.push('/')
            }
          }
        }
      } catch (authError: any) {
        console.error('Supabase auth error:', authError)
        if (authError.message?.includes('Failed to fetch') || authError.message?.includes('NetworkError')) {
          setError('Cannot connect to authentication service. Please check your internet connection and try again.')
        } else {
          setError(authError.message || 'Authentication failed')
        }
      }
    } catch (error: any) {
      console.error('Unexpected error:', error)
      if (error.message?.includes('Failed to fetch')) {
        setError('Cannot connect to the server. Please check your internet connection.')
      } else {
        setError(error.message || 'An unexpected error occurred')
      }
    } finally {
      setLoading(false)
    }
  }

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!email.trim()) {
      setError('Please enter your email address')
      return
    }

    setLoading(true)
    setError('')
    setSuccess('')

    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/login?reset=true`,
      })

      if (error) {
        setError(error.message)
      } else {
        setResetEmailSent(true)
        setSuccess('Password reset link sent to your email! Check your inbox and spam folder.')
      }
    } catch (error) {
      setError('An unexpected error occurred')
    } finally {
      setLoading(false)
    }
  }

  const handleBackToLogin = () => {
    setShowForgotPassword(false)
    setResetEmailSent(false)
    setError('')
    setSuccess('')
  }

  if (showForgotPassword) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center p-4">
        <div className="bg-white border border-gray-200 p-8 rounded-2xl max-w-md w-full shadow-lg">
          <div className="text-center mb-8">
            <h1 className="text-3xl font-bold text-gray-900 mb-2">Reset Password</h1>
            <p className="text-gray-600">Enter your email to receive a reset link</p>
          </div>

          <form onSubmit={handleForgotPassword} className="space-y-6">
            <div>
              <label htmlFor="reset-email" className="block text-gray-700 text-sm font-medium mb-2">
                Email
              </label>
              <input
                id="reset-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-4 py-3 bg-gray-50 border border-gray-300 rounded-lg text-gray-900 placeholder-gray-500 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600 transition-colors"
                placeholder="your@email.com"
                required
              />
            </div>

            {error && (
              <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
                {error}
              </div>
            )}

            {success && (
              <div className="bg-green-50 border border-green-200 text-green-700 px-4 py-3 rounded-lg text-sm">
                {success}
              </div>
            )}

            <div className="space-y-3">
              <button
                type="submit"
                disabled={loading || resetEmailSent}
                className="w-full bg-blue-600 text-white hover:bg-blue-700 py-3 px-6 rounded-lg font-semibold transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {loading ? 'Sending...' : resetEmailSent ? 'Email Sent!' : 'Send Reset Link'}
              </button>

              <button
                type="button"
                onClick={handleBackToLogin}
                disabled={loading}
                className="w-full bg-gray-600 hover:bg-gray-700 text-white py-3 px-6 rounded-lg font-semibold transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Back to Login
              </button>
            </div>
          </form>

          <div className="mt-8 text-center">
            <button
              onClick={() => router.push('/')}
              className="text-gray-600 hover:text-gray-900 transition-colors text-sm"
            >
              ← Back to Mizel Safety Consulting
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-white flex items-center justify-center p-4">
      <div className="bg-white border border-gray-200 p-8 rounded-2xl max-w-md w-full shadow-lg">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-gray-900 mb-2">Mizel Safety Consulting</h1>
          <p className="text-gray-600">Client signup or login</p>
        </div>

        <form onSubmit={handleLogin} className="space-y-6">
          <div>
            <label htmlFor="email" className="block text-gray-700 text-sm font-medium mb-2">
              Email
            </label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-4 py-3 bg-gray-50 border border-gray-300 rounded-lg text-gray-900 placeholder-gray-500 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600 transition-colors"
              placeholder="your@email.com"
              required
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-gray-700 text-sm font-medium mb-2">
              Password
            </label>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-4 py-3 pr-12 bg-gray-50 border border-gray-300 rounded-lg text-gray-900 placeholder-gray-500 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600 transition-colors"
                placeholder="••••••••"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-gray-500 hover:text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-0 rounded"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                tabIndex={-1}
              >
                {showPassword ? (
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                    <line x1="1" y1="1" x2="23" y2="23" />
                  </svg>
                ) : (
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                )}
              </button>
            </div>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
              {error}
            </div>
          )}

          {success && (
            <div className="bg-green-50 border border-green-200 text-green-700 px-4 py-3 rounded-lg text-sm">
              {success}
            </div>
          )}

          <div className="space-y-3">
            <button
              type="submit"
              disabled={loading}
              className="w-full bg-blue-600 text-white hover:bg-blue-700 py-3 px-6 rounded-lg font-semibold transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? 'Logging in...' : 'Login'}
            </button>

          </div>
        </form>

        <div className="mt-8 text-center">
          <div className="space-y-2">
            <button
              onClick={() => setShowForgotPassword(true)}
              className="block text-black hover:text-gray-700 transition-colors text-sm text-center w-full font-bold"
            >
              Forgot your Password?
            </button>
            <button
              onClick={() => router.push('/')}
              className="text-gray-600 hover:text-gray-900 transition-colors text-sm"
            >
              ← Back to Homepage
            </button>
          </div>
        </div>
      </div>
    </div>
  )
} 