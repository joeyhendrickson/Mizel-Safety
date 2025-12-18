'use client'

import React, { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'

const LiveTrainingPPT = () => {
  const router = useRouter()
  const [adminUser, setAdminUser] = useState<any>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [progress, setProgress] = useState(0)
  const [currentStep, setCurrentStep] = useState('')
  
  // PPT form state
  const [pptData, setPptData] = useState({
    title: '',
    description: '',
    numberOfSlides: 10
  })

  useEffect(() => {
    checkAdminAuth()
  }, [])

  const checkAdminAuth = () => {
    try {
      const adminSession = localStorage.getItem('adminSession')
      console.log('Live Training PPT - Admin session:', adminSession ? 'Found' : 'Not found')
      
      if (adminSession) {
        const sessionData = JSON.parse(adminSession)
        const now = Date.now()
        console.log('Live Training PPT - Session data:', sessionData)
        
        // Check if session is still valid (24 hours)
        if (now - sessionData.timestamp < 24 * 60 * 60 * 1000) {
          console.log('Live Training PPT - Valid session, setting admin user')
          setAdminUser(sessionData.admin)
        } else {
          console.log('Live Training PPT - Session expired, redirecting to login')
          localStorage.removeItem('adminSession')
          router.push('/login')
        }
      } else {
        console.log('Live Training PPT - No session found, redirecting to login')
        router.push('/login')
      }
    } catch (error) {
      console.error('Live Training PPT - Auth check failed:', error)
      router.push('/login')
    } finally {
      setAuthLoading(false)
    }
  }

  const handleInputChange = (field: string, value: any) => {
    setPptData(prev => ({
      ...prev,
      [field]: value
    }))
  }

  const handleGeneratePPT = async (e: React.FormEvent) => {
    e.preventDefault()
    
    if (!pptData.title || !pptData.description) {
      alert('Please fill in title and description')
      return
    }

    if (pptData.numberOfSlides < 3 || pptData.numberOfSlides > 100) {
      alert('Number of slides must be between 3 and 100')
      return
    }

    setGenerating(true)
    setProgress(0)
    setCurrentStep('Preparing presentation...')

    try {
      setProgress(10)
      setCurrentStep('Querying knowledge base for relevant content...')

      // Step 1: Generate PPT via API
      setProgress(30)
      setCurrentStep('Generating slide content with AI...')

      const response = await fetch('/api/live-training-ppt/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: pptData.title,
          description: pptData.description,
          numberOfSlides: pptData.numberOfSlides
        })
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.message || 'Failed to generate presentation')
      }

      setProgress(80)
      setCurrentStep('Creating PowerPoint file...')

      // Get the PPTX file as blob
      const blob = await response.blob()
      
      setProgress(100)
      setCurrentStep('Download ready!')

      // Create download link
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${pptData.title.replace(/[^a-z0-9]/gi, '_')}.pptx`
      document.body.appendChild(a)
      a.click()
      window.URL.revokeObjectURL(url)
      document.body.removeChild(a)

      // Reset form
      setTimeout(() => {
        setGenerating(false)
        setProgress(0)
        setCurrentStep('')
        setPptData({
          title: '',
          description: '',
          numberOfSlides: 10
        })
      }, 2000)

    } catch (error: any) {
      console.error('PPT generation error:', error)
      alert(`Error generating presentation: ${error.message}`)
      setGenerating(false)
      setProgress(0)
      setCurrentStep('')
    }
  }

  if (authLoading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-xl text-gray-600">Loading...</div>
      </div>
    )
  }

  if (!adminUser) {
    return null // Will redirect
  }

  return (
    <div className="min-h-screen bg-gray-50 py-8">
      <div className="max-w-4xl mx-auto px-4">
        {/* Header */}
        <div className="bg-white rounded-lg shadow-md p-6 mb-6">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-4xl font-bold text-gray-900 mb-2">Live Training PPT Builder</h1>
              <p className="text-lg text-gray-600">
                Generate professional PowerPoint presentations for live training sessions
              </p>
            </div>
            <button
              onClick={() => router.push('/admin-dashboard')}
              className="px-4 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 transition-colors"
            >
              Back to Dashboard
            </button>
          </div>
        </div>

        {/* Form */}
        <div className="bg-white rounded-lg shadow-md p-6">
          <form onSubmit={handleGeneratePPT} className="space-y-6">
            {/* Title */}
            <div>
              <label htmlFor="title" className="block text-sm font-medium text-gray-700 mb-2">
                Presentation Title *
              </label>
              <input
                type="text"
                id="title"
                value={pptData.title}
                onChange={(e) => handleInputChange('title', e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                placeholder="e.g., OSHA 10-Hour Construction Safety Training"
                required
                disabled={generating}
              />
            </div>

            {/* Description */}
            <div>
              <label htmlFor="description" className="block text-sm font-medium text-gray-700 mb-2">
                Presentation Description *
              </label>
              <textarea
                id="description"
                value={pptData.description}
                onChange={(e) => handleInputChange('description', e.target.value)}
                rows={4}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                placeholder="Describe what this training presentation will cover..."
                required
                disabled={generating}
              />
            </div>

            {/* Number of Slides */}
            <div>
              <label htmlFor="numberOfSlides" className="block text-sm font-medium text-gray-700 mb-2">
                Number of Slides
              </label>
              <input
                type="number"
                id="numberOfSlides"
                value={pptData.numberOfSlides}
                onChange={(e) => handleInputChange('numberOfSlides', parseInt(e.target.value) || 10)}
                min={3}
                max={100}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                disabled={generating}
              />
              <p className="mt-1 text-sm text-gray-500">
                Recommended: 10-20 slides for a typical training session (between 3-100)
              </p>
            </div>

            {/* Progress Indicator */}
            {generating && (
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-medium text-blue-900">{currentStep}</span>
                  <span className="text-sm text-blue-700">{progress}%</span>
                </div>
                <div className="w-full bg-blue-200 rounded-full h-2">
                  <div
                    className="bg-blue-600 h-2 rounded-full transition-all duration-300"
                    style={{ width: `${progress}%` }}
                  ></div>
                </div>
              </div>
            )}

            {/* Generate Button */}
            <button
              type="submit"
              disabled={generating || !pptData.title || !pptData.description}
              className="w-full bg-blue-600 text-white font-semibold py-3 px-6 rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {generating ? 'Generating Presentation...' : 'Generate PowerPoint Presentation'}
            </button>
          </form>

          {/* Info Section */}
          <div className="mt-8 p-4 bg-gray-50 rounded-lg">
            <h3 className="text-lg font-semibold text-gray-900 mb-2">How it works:</h3>
            <ul className="space-y-2 text-sm text-gray-600">
              <li>• AI searches the Mizel Consulting knowledge base for relevant training content</li>
              <li>• Generates professional slide content based on your title and description</li>
              <li>• Creates a branded PowerPoint file with Mizel Consulting logo</li>
              <li>• Download ready for your live training session</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  )
}

export default LiveTrainingPPT
