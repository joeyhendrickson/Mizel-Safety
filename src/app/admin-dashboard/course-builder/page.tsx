'use client'

import React, { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'

const CourseBuilder = () => {
  const router = useRouter()
  const [adminUser, setAdminUser] = useState<any>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [progress, setProgress] = useState(0)
  const [currentStep, setCurrentStep] = useState('')
  const [logs, setLogs] = useState<string[]>([])
  const [showProgressModal, setShowProgressModal] = useState(false)
  const [createdCourse, setCreatedCourse] = useState<any>(null)

  // Course form state with admin-controlled structure
  const [courseData, setCourseData] = useState({
    title: '',
    description: '',
    difficulty: 'beginner' as 'beginner' | 'intermediate' | 'expert',
    generateFeaturedImage: false, // AI generate images (mutually exclusive with searchImages)
    searchImages: false, // Search existing media library images (mutually exclusive with generateFeaturedImage)
    numberOfTopics: 3, // Optimized for reliable generation within token limits
    lessonsPerTopic: 3  // Optimized for reliable generation within token limits
  })

  // Internet speed for time estimation (optional, in Mbps)
  const [internetSpeed, setInternetSpeed] = useState<number>(100) // Default 100 Mbps

  useEffect(() => {
    checkAdminAuth()
  }, [])

  const checkAdminAuth = () => {
    try {
      const adminSession = localStorage.getItem('adminSession')
      console.log('Course Builder - Admin session:', adminSession ? 'Found' : 'Not found')
      
      if (adminSession) {
        const sessionData = JSON.parse(adminSession)
        const now = Date.now()
        console.log('Course Builder - Session data:', sessionData)
        
        // Check if session is still valid (24 hours)
        if (now - sessionData.timestamp < 24 * 60 * 60 * 1000) {
          console.log('Course Builder - Valid session, setting admin user')
          setAdminUser(sessionData.admin)
        } else {
          console.log('Course Builder - Session expired, redirecting to login')
          localStorage.removeItem('adminSession')
          router.push('/login')
        }
      } else {
        console.log('Course Builder - No session found, redirecting to login')
        router.push('/login')
      }
    } catch (error) {
      console.error('Course Builder - Auth check failed:', error)
      router.push('/login')
    } finally {
      setAuthLoading(false)
    }
  }

  const handleInputChange = (field: string, value: any) => {
    setCourseData(prev => {
      const updated = {
        ...prev,
        [field]: value
      }
      
      // Make generateFeaturedImage and searchImages mutually exclusive
      if (field === 'generateFeaturedImage' && value === true) {
        updated.searchImages = false
      } else if (field === 'searchImages' && value === true) {
        updated.generateFeaturedImage = false
      }
      
      return updated
    })
  }

  // Calculate estimated build time
  const calculateBuildTime = () => {
    const totalLessons = courseData.numberOfTopics * courseData.lessonsPerTopic
    const costEstimate = calculateTokenCost()
    
    // Time estimates (in seconds)
    // GPT-5.6 Terra API processing time (not dependent on internet speed for most cases)
    const GPT4_BASE_TIME = 5 // Base overhead per API call
    const GPT4_TIME_PER_1K_TOKENS = 2 // ~2 seconds per 1K output tokens
    
    // GPT image generation time
    const GPT_IMAGE_TIME_PER_IMAGE = 15 // ~15 seconds per image
    
    // WordPress upload time (depends on internet speed)
    const WORDPRESS_UPLOAD_TIME_PER_IMAGE = Math.max(2, 10 / (internetSpeed / 10)) // 2-10 seconds depending on speed
    
    // Pinecone query time
    const PINECONE_QUERY_TIME = 3
    
    let totalTime = 0
    
    // Pinecone query (always happens)
    totalTime += PINECONE_QUERY_TIME
    
    // GPT-5.6 Terra generation time
    if (costEstimate.useMultiCall) {
      // Metadata call
      totalTime += GPT4_BASE_TIME + (4000 / 1000) * GPT4_TIME_PER_1K_TOKENS
      
      // Batch calls (sequential)
      const topicsPerBatch = 3
      const numberOfBatches = Math.ceil(courseData.numberOfTopics / topicsPerBatch)
      
      for (let i = 0; i < numberOfBatches; i++) {
        const topicsInBatch = Math.min(topicsPerBatch, courseData.numberOfTopics - (i * topicsPerBatch))
        const lessonsInBatch = topicsInBatch * courseData.lessonsPerTopic
        const batchOutputTokens = (lessonsInBatch * 500 * 1.3) + (topicsInBatch * 20 * 90) + (topicsInBatch * 200)
        totalTime += GPT4_BASE_TIME + (batchOutputTokens / 1000) * GPT4_TIME_PER_1K_TOKENS
      }
    } else {
      // Single call
      totalTime += GPT4_BASE_TIME + (costEstimate.estimatedOutputTokens / 1000) * GPT4_TIME_PER_1K_TOKENS
    }
    
    // GPT image generation (if enabled)
    if (courseData.generateFeaturedImage) {
      const totalImages = 1 + totalLessons // 1 course + 1 per lesson
      totalTime += totalImages * GPT_IMAGE_TIME_PER_IMAGE
      totalTime += totalImages * WORDPRESS_UPLOAD_TIME_PER_IMAGE // Upload time
    } else if (courseData.searchImages) {
      // Image search is faster (just API calls, no generation)
      const totalImages = 1 + totalLessons
      totalTime += totalImages * 2 // ~2 seconds per search
      totalTime += totalImages * WORDPRESS_UPLOAD_TIME_PER_IMAGE // Upload time (if found)
    }
    
    // WordPress course/topic/lesson/quiz creation time
    const WORDPRESS_CREATION_TIME = 1 // ~1 second per API call
    totalTime += WORDPRESS_CREATION_TIME * (1 + courseData.numberOfTopics + totalLessons + courseData.numberOfTopics) // Course + topics + lessons + quizzes
    
    return {
      totalSeconds: Math.round(totalTime),
      minutes: Math.floor(totalTime / 60),
      seconds: Math.round(totalTime % 60),
      breakdown: {
        pinecone: PINECONE_QUERY_TIME,
        gpt4: Math.round(totalTime - PINECONE_QUERY_TIME - (courseData.generateFeaturedImage ? (1 + totalLessons) * (GPT_IMAGE_TIME_PER_IMAGE + WORDPRESS_UPLOAD_TIME_PER_IMAGE) : 0) - (WORDPRESS_CREATION_TIME * (1 + courseData.numberOfTopics + totalLessons + courseData.numberOfTopics))),
        gptImage: courseData.generateFeaturedImage ? (1 + totalLessons) * GPT_IMAGE_TIME_PER_IMAGE : 0,
        wordpress: Math.round((courseData.generateFeaturedImage ? (1 + totalLessons) * WORDPRESS_UPLOAD_TIME_PER_IMAGE : 0) + (WORDPRESS_CREATION_TIME * (1 + courseData.numberOfTopics + totalLessons + courseData.numberOfTopics)))
      }
    }
  }

  // Calculate token cost estimate
  const calculateTokenCost = () => {
    const totalLessons = courseData.numberOfTopics * courseData.lessonsPerTopic
    const totalQuizzes = courseData.numberOfTopics
    
    // Estimate output tokens (course content)
    // Lessons: 500 words × 1.3 tokens/word × totalLessons
    // Quizzes: 20 questions × 90 tokens/question × totalQuizzes
    // Metadata: ~5,000 tokens (overview, objectives, etc.)
    // Topic summaries: ~200 tokens × numberOfTopics
    const estimatedOutputTokens = 
      (totalLessons * 500 * 1.3) + 
      (totalQuizzes * 20 * 90) + 
      5000 + 
      (courseData.numberOfTopics * 200)
    
    // Estimate input tokens
    // System prompt: ~2,000 tokens
    // User message: ~1,000 tokens
    // Content from Pinecone: ~5,000 tokens (average)
    const estimatedInputTokens = 2000 + 1000 + 5000
    
    // Check if multi-call will be used (matches server-side shouldUseMultiCall)
    const useMultiCall = totalLessons >= 12 || estimatedOutputTokens > 18000
    const topicsPerBatch = courseData.lessonsPerTopic >= 4 ? 1 : courseData.lessonsPerTopic >= 3 ? 2 : 3
    const numberOfBatches = useMultiCall 
      ? Math.ceil(courseData.numberOfTopics / topicsPerBatch) 
      : 1
    
    // Multi-call adds metadata generation call
    const totalCalls = useMultiCall ? numberOfBatches + 1 : 1
    
    // GPT-5.6 Terra standard short-context pricing (OpenAI API)
    // Long-context rates apply only when input > 272K tokens
    const TERRA_INPUT_COST_PER_MILLION = 2.00
    const TERRA_OUTPUT_COST_PER_MILLION = 12.00
    const TERRA_LONG_INPUT_COST_PER_MILLION = 4.00
    const TERRA_LONG_OUTPUT_COST_PER_MILLION = 18.00
    const LONG_CONTEXT_INPUT_THRESHOLD = 272_000

    let totalInputTokens = 0
    let totalOutputTokens = 0
    
    if (useMultiCall) {
      // Metadata call
      totalInputTokens += 2000 + 1000 + 5000 // Similar input
      totalOutputTokens += 4000 // Metadata is smaller
      
      // Topic batch calls
      for (let i = 0; i < numberOfBatches; i++) {
        const topicsInBatch = Math.min(topicsPerBatch, courseData.numberOfTopics - (i * topicsPerBatch))
        const lessonsInBatch = topicsInBatch * courseData.lessonsPerTopic
        const quizzesInBatch = topicsInBatch
        
        // Input includes previous topics context (grows with each batch)
        const previousTopicsContext = i * topicsPerBatch * 500 // ~500 tokens per previous topic
        totalInputTokens += 2000 + 1000 + 5000 + previousTopicsContext
        
        // Output for this batch
        const batchOutputTokens = 
          (lessonsInBatch * 500 * 1.3) + 
          (quizzesInBatch * 20 * 90) + 
          (topicsInBatch * 200)
        totalOutputTokens += batchOutputTokens
      }
    } else {
      // Single call
      totalInputTokens = estimatedInputTokens
      totalOutputTokens = estimatedOutputTokens
    }
    
    // Image generation: gpt-image-2 high quality ~1536x1024 (course featured/lesson images)
    const GPT_IMAGE_COST_PER_IMAGE = 0.165
    let imageCost = 0
    if (courseData.generateFeaturedImage) {
      // 1 course image + 1 image per lesson
      const totalImages = 1 + totalLessons
      imageCost = totalImages * GPT_IMAGE_COST_PER_IMAGE
    }

    const useLongContextRates = totalInputTokens > LONG_CONTEXT_INPUT_THRESHOLD
    const inputRate = useLongContextRates ? TERRA_LONG_INPUT_COST_PER_MILLION : TERRA_INPUT_COST_PER_MILLION
    const outputRate = useLongContextRates ? TERRA_LONG_OUTPUT_COST_PER_MILLION : TERRA_OUTPUT_COST_PER_MILLION
    
    // Calculate total cost
    const inputCost = (totalInputTokens / 1_000_000) * inputRate
    const outputCost = (totalOutputTokens / 1_000_000) * outputRate
    const totalCost = inputCost + outputCost + imageCost
    
    return {
      inputTokens: Math.round(totalInputTokens),
      outputTokens: Math.round(totalOutputTokens),
      totalTokens: Math.round(totalInputTokens + totalOutputTokens),
      inputCost: inputCost,
      outputCost: outputCost,
      imageCost: imageCost,
      totalCost: totalCost,
      useMultiCall: useMultiCall,
      numberOfCalls: totalCalls,
      estimatedOutputTokens: Math.round(estimatedOutputTokens),
      inputRate,
      outputRate,
      useLongContextRates,
      modelName: 'GPT-5.6 Terra',
    }
  }


  const consumeCourseSSE = async (
    response: Response,
    options?: {
      progressScale?: { offset: number; factor: number }
      onComplete?: (data: any) => boolean | void
    }
  ): Promise<{ completed: boolean; lastEvent?: any }> => {
    if (!response.ok) {
      const errorText = await response.text()
      throw new Error(`Server error (${response.status}): ${errorText || 'Request failed'}`)
    }

    const reader = response.body?.getReader()
    const decoder = new TextDecoder()
    if (!reader) {
      throw new Error('No response body')
    }

    const scale = options?.progressScale ?? { offset: 0, factor: 1 }
    let lastEvent: any
    let completed = false
    let buffer = ''

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue
        try {
          const data = JSON.parse(line.slice(6))
          lastEvent = data

          if (data.type === 'status' || data.type === 'progress') {
            setCurrentStep(data.step)
            setProgress(Math.min(100, Math.round(scale.offset + (data.progress ?? 0) * scale.factor)))
            setLogs((prev) => [...prev, data.message])
          } else if (data.type === 'error') {
            setLogs((prev) => [...prev, `❌ ${data.message}`])
            return { completed: false, lastEvent: data }
          } else if (data.type === 'complete') {
            setLogs((prev) => [...prev, data.message])
            const stop = options?.onComplete?.(data)
            if (stop !== false) {
              completed = true
            }
            return { completed, lastEvent: data }
          }
        } catch (parseError) {
          console.error('Error parsing SSE data:', parseError)
        }
      }
    }

    return { completed, lastEvent }
  }

  const slimTopicsForContext = (topics: any[]) =>
    topics.map((t) => ({
      title: t.title,
      summary: t.summary,
      lessons: (t.lessons || []).map((l: any) => ({ title: l.title })),
    }))

  const handleCreateCourse = async () => {
    if (!courseData.title.trim() || !courseData.description.trim()) {
      alert('Please fill in course title and description')
      return
    }

    setCreating(true)
    setProgress(0)
    setCurrentStep('initializing')
    setLogs([])
    setShowProgressModal(true)
    setCreatedCourse(null)

    try {
      const COURSE_CREATE_TIMEOUT_MS = 45 * 60 * 1000
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), COURSE_CREATE_TIMEOUT_MS)
      const fetchOptions = {
        method: 'POST' as const,
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
      }

      // Phase A: outline (own 800s budget)
      const outlineResponse = await fetch('/api/course-builder/create-outline', {
        ...fetchOptions,
        body: JSON.stringify(courseData),
      })

      const outlineResult = await consumeCourseSSE(outlineResponse, {
        progressScale: { offset: 0, factor: 0.15 },
        onComplete: () => false,
      })

      const outline = outlineResult.lastEvent
      if (!outline?.courseMetadata || !Array.isArray(outline?.topicOutline)) {
        setLogs((prev) => [
          ...prev,
          '❌ Outline phase ended before a topic plan was ready. Hard-refresh the page (Cmd+Shift+R) and try again.',
        ])
        setCreating(false)
        clearTimeout(timeoutId)
        return
      }

      const numberOfTopics = Number(outline.numberOfTopics) || courseData.numberOfTopics
      const lessonsPerTopic = Number(outline.lessonsPerTopic) || courseData.lessonsPerTopic
      const allTopics: any[] = []

      // Phase B: one topic per request (each gets its own 800s budget)
      for (let topicNumber = 1; topicNumber <= numberOfTopics; topicNumber++) {
        const topicStart = 15 + ((topicNumber - 1) / numberOfTopics) * 55
        setProgress(Math.round(topicStart))
        setCurrentStep(`generating_topic_${topicNumber}`)

        const topicResponse = await fetch('/api/course-builder/generate-topic', {
          ...fetchOptions,
          body: JSON.stringify({
            courseData,
            contentSnippet: outline.contentSnippet,
            mappedDifficulty: outline.mappedDifficulty,
            topicNumber,
            topicOutline: outline.topicOutline,
            previousTopics: slimTopicsForContext(allTopics),
            lessonsPerTopic,
            totalTopics: numberOfTopics,
          }),
        })

        const topicResult = await consumeCourseSSE(topicResponse, {
          progressScale: {
            offset: topicStart,
            factor: 55 / numberOfTopics / 100,
          },
          onComplete: () => false,
        })

        if (!topicResult.lastEvent?.topic) {
          setLogs((prev) => [
            ...prev,
            `❌ Topic ${topicNumber}/${numberOfTopics} failed to generate. ${allTopics.length} topic(s) completed before this failure — retry, or reduce lessons per topic.`,
          ])
          setCreating(false)
          clearTimeout(timeoutId)
          return
        }

        allTopics.push(topicResult.lastEvent.topic)
        setProgress(Math.round(15 + (topicNumber / numberOfTopics) * 55))
      }

      const courseStructure = {
        course: {
          ...outline.courseMetadata,
          totalTopics: numberOfTopics,
          totalLessons: numberOfTopics * lessonsPerTopic,
          lessonsPerTopic,
          totalQuizzes: numberOfTopics,
        },
        topics: allTopics,
      }

      const statistics = {
        totalTopics: allTopics.length,
        totalLessons: allTopics.reduce((sum, t) => sum + (t.lessons?.length || 0), 0),
        totalQuizzes: allTopics.filter((t) => t.quiz).length,
        totalQuestions: allTopics.reduce((sum, t) => sum + (t.quiz?.questions?.length || 0), 0),
        totalTags: courseStructure.course.tags?.length || 0,
      }

      setLogs((prev) => [
        ...prev,
        `✅ All content ready: ${statistics.totalTopics} topics, ${statistics.totalLessons} lessons, ${statistics.totalQuizzes} quizzes. Publishing to Tutor LMS...`,
      ])
      setProgress(70)
      setCurrentStep('publishing')

      // Phase C: Tutor LMS publish (fresh 800s budget; images in background)
      const publishResponse = await fetch('/api/course-builder/publish-course', {
        ...fetchOptions,
        body: JSON.stringify({
          courseData,
          courseStructure,
          statistics,
        }),
      }).finally(() => {
        clearTimeout(timeoutId)
      })

      const publishResult = await consumeCourseSSE(publishResponse, {
        progressScale: { offset: 70, factor: 0.3 },
        onComplete: (data) => {
          setProgress(100)
          setCurrentStep('completed')
          setCreatedCourse(data.course)
          setTimeout(() => {
            setShowProgressModal(false)
            setCreating(false)
          }, 3000)
        },
      })

      if (!publishResult.completed) {
        setLogs((prev) => [
          ...prev,
          '❌ Publish phase ended before Tutor LMS finished. AI content was generated — check Tutor LMS / Created Courses for a partial course, then retry.',
        ])
        setCreating(false)
      }
    } catch (error: any) {
      console.error('Error creating course:', error)

      let errorMessage = 'Unknown error occurred'

      if (error.name === 'AbortError' || error.message?.includes('timeout')) {
        errorMessage =
          'Request timed out. Hard-refresh the page and try again with featured images disabled if needed.'
      } else if (error.message?.includes('Failed to fetch') || error.message?.includes('network')) {
        errorMessage =
          'Network error: Unable to connect to the server. Please check your connection and try again.'
      } else if (error.message) {
        errorMessage = error.message
      } else if (typeof error === 'string') {
        errorMessage = error
      }

      setLogs((prev) => [...prev, `❌ Error: ${errorMessage}`])
      setCreating(false)

      if (errorMessage.includes('Network error') || errorMessage.includes('Failed to fetch')) {
        const shouldCheckStatus = confirm(
          `Network Error\n\n${errorMessage}\n\n` +
            `The backend may have continued processing your course.\n\n` +
            `Would you like to check if the course was created in WordPress?`
        )

        if (shouldCheckStatus) {
          router.push('/admin-dashboard')
        }
      }
    }
  }

  // Function to check if a course was created (for recovery after network issues)
  const checkCourseStatus = async () => {
    try {
      const response = await fetch('/api/course-builder/get-created-courses')
      const data = await response.json()
      
      if (data.success && data.courses) {
        // Check if our course was created (by title match)
        const matchingCourse = data.courses.find((c: any) => 
          c.title.toLowerCase() === courseData.title.toLowerCase()
        )
        
        if (matchingCourse) {
          alert(`✅ Course was created successfully!\n\nTitle: ${matchingCourse.title}\nStatus: ${matchingCourse.status}\n\nCheck the admin dashboard for details.`)
          router.push('/admin-dashboard')
        } else {
          alert('Course not found. It may still be processing, or the creation may have failed. Check the logs or try creating again.')
        }
      }
    } catch (error) {
      console.error('Error checking course status:', error)
      alert('Could not check course status. Please check WordPress directly or view the logs.')
    }
  }

  if (authLoading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
          <p className="text-xl text-gray-600">Loading...</p>
        </div>
      </div>
    )
  }

  if (!adminUser) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <p className="text-xl text-gray-600">Redirecting to login...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="bg-white shadow">
        <div className="container mx-auto px-4 py-6">
          <div className="flex justify-between items-center">
            <div>
              <h1 className="text-4xl font-bold text-gray-900 mb-2">Course Builder</h1>
              <p className="text-xl text-gray-600">AI-Powered Course Creation</p>
            </div>
            <button
              onClick={() => router.push('/admin-dashboard')}
              className="px-4 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700 transition-colors"
            >
              Back to Dashboard
            </button>
          </div>
        </div>
      </div>

      <div className="container mx-auto px-4 py-8">
        <div className="max-w-4xl mx-auto">
          <div className="bg-white rounded-lg shadow-lg p-8">
            <h2 className="text-2xl font-bold text-gray-900 mb-6">Create New Course</h2>
            
            {/* AI-Powered Course Creation Info */}
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-6 mb-8">
              <div className="flex items-start">
                <div className="flex-shrink-0">
                  <svg className="w-6 h-6 text-blue-600 mt-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
                <div className="ml-3">
                  <h3 className="text-lg font-semibold text-blue-900 mb-2">AI-Powered Course Generation</h3>
                  <p className="text-blue-800 mb-3">
                    Control the structure, let AI create the content:
                  </p>
                  <ul className="text-blue-700 space-y-1 text-sm">
                    <li>• Choose number of topics and lessons per topic</li>
                    <li>• AI generates topic titles, summaries, and lesson content from knowledge base</li>
                    <li>• AI creates quiz per topic to assess understanding</li>
                    <li>• AI generates 10 keyword tags for discoverability</li>
                    <li>• AI fills out all "Additional" information</li>
                    <li>• AI generates/selects featured images for course and lessons</li>
                  </ul>
                </div>
              </div>
            </div>
            
            <div className="space-y-6">
              {/* Basic Information */}
              <div className="border-b pb-6">
                <h3 className="text-lg font-semibold text-gray-900 mb-4">Basic Information</h3>
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Course Title *
                    </label>
                    <input
                      type="text"
                      value={courseData.title}
                      onChange={(e) => handleInputChange('title', e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                      placeholder="e.g., OSHA 40-Hour HAZWOPER Training"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Course Description *
                    </label>
                    <textarea
                      value={courseData.description}
                      onChange={(e) => handleInputChange('description', e.target.value)}
                      rows={4}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                      placeholder="Describe what this course will cover and who it's for. AI will use this to generate topics, lessons, and content..."
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Difficulty Level
                      </label>
                      <select
                        value={courseData.difficulty}
                        onChange={(e) => handleInputChange('difficulty', e.target.value)}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                      >
                        <option value="beginner">Beginner</option>
                        <option value="intermediate">Intermediate</option>
                        <option value="expert">Expert</option>
                      </select>
                      <p className="text-xs text-gray-500 mt-1">Sets course level in LMS Tutor Basics</p>
                    </div>

                    <div className="space-y-3">
                      <label className="flex items-center cursor-pointer">
                        <input
                          type="checkbox"
                          checked={courseData.generateFeaturedImage}
                          onChange={(e) => handleInputChange('generateFeaturedImage', e.target.checked)}
                          className="w-5 h-5 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                        />
                        <span className="ml-3">
                          <span className="text-sm font-medium text-gray-700">Generate Images</span>
                          <p className="text-xs text-gray-500">AI will generate new featured images for the course and each lesson using GPT Image 2.</p>
                        </span>
                      </label>
                      
                      <label className="flex items-center cursor-pointer">
                        <input
                          type="checkbox"
                          checked={courseData.searchImages}
                          onChange={(e) => handleInputChange('searchImages', e.target.checked)}
                          className="w-5 h-5 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                        />
                        <span className="ml-3">
                          <span className="text-sm font-medium text-gray-700">Search Images</span>
                          <p className="text-xs text-gray-500">Search existing images in WordPress media library and match them to course content using keyword matching. Uses fewer AI tokens.</p>
                        </span>
                      </label>
                    </div>
                  </div>
                </div>
              </div>

              {/* Course Structure */}
              <div className="border-b pb-6">
                <h3 className="text-lg font-semibold text-gray-900 mb-4">Course Structure</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Number of Topics (3-20)
                    </label>
                    <input
                      type="number"
                      min="3"
                      max="20"
                      value={courseData.numberOfTopics}
                      onChange={(e) => handleInputChange('numberOfTopics', parseInt(e.target.value) || 3)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    />
                    <p className="text-xs text-gray-500 mt-1">AI will generate topics with titles & summaries</p>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Lessons Per Topic (2-10)
                    </label>
                    <input
                      type="number"
                      min="2"
                      max="10"
                      value={courseData.lessonsPerTopic}
                      onChange={(e) => handleInputChange('lessonsPerTopic', parseInt(e.target.value) || 2)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    />
                    <p className="text-xs text-gray-500 mt-1">Each lesson includes AI-generated content (400-600 words). Higher values work best when images are disabled.</p>
                  </div>
                </div>

                {/* Course Preview */}
                <div className="mt-6 bg-gray-50 rounded-lg p-4">
                  <h4 className="text-sm font-semibold text-gray-900 mb-3">Course Preview</h4>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm mb-4">
                    <div>
                      <span className="font-medium text-gray-700">Topics:</span>
                      <span className="ml-2 text-blue-600">{courseData.numberOfTopics}</span>
                    </div>
                    <div>
                      <span className="font-medium text-gray-700">Total Lessons:</span>
                      <span className="ml-2 text-blue-600">{courseData.numberOfTopics * courseData.lessonsPerTopic}</span>
                    </div>
                    <div>
                      <span className="font-medium text-gray-700">Quizzes:</span>
                      <span className="ml-2 text-blue-600">{courseData.numberOfTopics}</span>
                      <span className="text-xs text-gray-500 block">One per topic</span>
                    </div>
                    <div>
                      <span className="font-medium text-gray-700">Tags:</span>
                      <span className="ml-2 text-blue-600">10</span>
                      <span className="text-xs text-gray-500 block">AI-generated</span>
                    </div>
                  </div>
                  
                  {/* Token Cost Estimate */}
                  {(() => {
                    const costEstimate = calculateTokenCost()
                    return (
                      <div className="mt-4 bg-blue-50 border border-blue-200 rounded-lg p-4">
                        <h5 className="text-sm font-semibold text-blue-900 mb-2 flex items-center">
                          <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                          Estimated Token Cost
                          <span className="ml-2 font-normal text-blue-700">(GPT-5.6 Terra)</span>
                        </h5>
                        <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-xs">
                          <div>
                            <span className="text-gray-600">Input Tokens:</span>
                            <span className="ml-2 font-medium text-gray-900">{costEstimate.inputTokens.toLocaleString()}</span>
                            <div className="text-gray-500">${costEstimate.inputCost.toFixed(4)}</div>
                          </div>
                          <div>
                            <span className="text-gray-600">Output Tokens:</span>
                            <span className="ml-2 font-medium text-gray-900">{costEstimate.outputTokens.toLocaleString()}</span>
                            <div className="text-gray-500">${costEstimate.outputCost.toFixed(4)}</div>
                          </div>
                          {costEstimate.imageCost > 0 ? (
                            <div>
                              <span className="text-gray-600">Images (GPT Image 2):</span>
                              <span className="ml-2 font-medium text-gray-900">{1 + (courseData.numberOfTopics * courseData.lessonsPerTopic)}</span>
                              <div className="text-gray-500">${costEstimate.imageCost.toFixed(2)}</div>
                            </div>
                          ) : (
                            <div>
                              <span className="text-gray-600">Images:</span>
                              <span className="ml-2 font-medium text-green-600">Disabled</span>
                              <div className="text-green-600 text-xs">Saves ~${((1 + (courseData.numberOfTopics * courseData.lessonsPerTopic)) * 0.165).toFixed(2)}</div>
                            </div>
                          )}
                        </div>
                        <div className="mt-3 pt-3 border-t border-blue-200">
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-semibold text-blue-900">Total Estimated Cost:</span>
                            <span className="text-lg font-bold text-blue-600">${costEstimate.totalCost.toFixed(2)}</span>
                          </div>
                          <div className="mt-1 text-xs text-gray-600">
                            {costEstimate.useMultiCall ? (
                              <span>Using {costEstimate.numberOfCalls} API calls (multi-call mode for large course)</span>
                            ) : (
                              <span>Using single API call</span>
                            )}
                            {' • '}
                            <span>~{costEstimate.estimatedOutputTokens.toLocaleString()} output tokens</span>
                          </div>
                          <div className="mt-1 text-xs text-gray-500">
                            Rates: ${costEstimate.inputRate.toFixed(2)}/1M input · ${costEstimate.outputRate.toFixed(2)}/1M output
                            {costEstimate.useLongContextRates ? ' (long-context tier)' : ' (standard short-context)'}
                          </div>
                        </div>
                      </div>
                    )
                  })()}
                  
                  {/* Build Time Estimate */}
                  {(() => {
                    const timeEstimate = calculateBuildTime()
                    return (
                      <div className="mt-4 bg-purple-50 border border-purple-200 rounded-lg p-4">
                        <h5 className="text-sm font-semibold text-purple-900 mb-2 flex items-center justify-between">
                          <span className="flex items-center">
                            <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            Estimated Build Time
                          </span>
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min="10"
                              max="1000"
                              value={internetSpeed}
                              onChange={(e) => setInternetSpeed(parseInt(e.target.value) || 100)}
                              className="w-20 px-2 py-1 text-xs border border-purple-300 rounded focus:ring-1 focus:ring-purple-500"
                              placeholder="Mbps"
                            />
                            <span className="text-xs text-purple-600">Mbps</span>
                          </div>
                        </h5>
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-sm font-medium text-purple-900">Total Estimated Time:</span>
                          <span className="text-lg font-bold text-purple-600">
                            {timeEstimate.minutes > 0 ? `${timeEstimate.minutes}m ` : ''}{timeEstimate.seconds}s
                          </span>
                        </div>
                        <div className="text-xs text-purple-700 space-y-1">
                          <div className="flex justify-between">
                            <span>GPT-5.6 Terra Generation:</span>
                            <span>~{Math.round(timeEstimate.breakdown.gpt4)}s</span>
                          </div>
                          {timeEstimate.breakdown.gptImage > 0 && (
                            <div className="flex justify-between">
                              <span>GPT Image 2 Generation:</span>
                              <span>~{Math.round(timeEstimate.breakdown.gptImage)}s</span>
                            </div>
                          )}
                          <div className="flex justify-between">
                            <span>WordPress Operations:</span>
                            <span>~{Math.round(timeEstimate.breakdown.wordpress)}s</span>
                          </div>
                          <div className="flex justify-between">
                            <span>Pinecone Query:</span>
                            <span>~{Math.round(timeEstimate.breakdown.pinecone)}s</span>
                          </div>
                        </div>
                        <div className="mt-2 pt-2 border-t border-purple-200 text-xs text-purple-600">
                          Note: Actual time may vary based on API load and network conditions. Internet speed mainly affects image uploads.
                        </div>
                      </div>
                    )
                  })()}
                  
                  {/* Warning for large courses */}
                  {courseData.numberOfTopics * courseData.lessonsPerTopic > 30 && (
                    <div className="mt-4 bg-yellow-50 border border-yellow-200 rounded-lg p-3">
                      <div className="flex items-start">
                        <svg className="w-5 h-5 text-yellow-600 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                        </svg>
                        <div className="ml-3">
                          <h5 className="text-sm font-medium text-yellow-800">Large Course Warning</h5>
                          <p className="text-xs text-yellow-700 mt-1">
                            Large courses with {courseData.numberOfTopics * courseData.lessonsPerTopic} lessons may take 5–13 minutes to generate and use significant AI tokens. 
                            For best results without images, try 5-8 topics with 5-7 lessons each. Very large courses (10×10) may hit token limits.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Create Button & Status Check */}
              <div className="border-t pt-6 space-y-3">
                <button
                  onClick={handleCreateCourse}
                  disabled={creating || !courseData.title.trim() || !courseData.description.trim()}
                  className={`w-full py-4 px-6 rounded-lg font-semibold text-lg transition-colors ${
                    creating || !courseData.title.trim() || !courseData.description.trim()
                      ? 'bg-gray-400 text-white cursor-not-allowed'
                      : 'bg-gradient-to-r from-blue-600 to-purple-600 text-white hover:from-blue-700 hover:to-purple-700 shadow-lg hover:shadow-xl transform hover:-translate-y-0.5'
                  }`}
                >
                  {creating ? (
                    <span className="flex items-center justify-center">
                      <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white mr-3"></div>
                      Creating Complete Course...
                    </span>
                  ) : (
                    <span className="flex items-center justify-center">
                      <svg className="w-6 h-6 mr-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.746 0 3.332.477 4.5 1.253v13C19.832 18.477 18.246 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                      </svg>
                      Generate Complete Course with AI
                    </span>
                  )}
                </button>
                
                {/* Check Course Status Button (for recovery after network issues) */}
                {courseData.title.trim() && (
                  <button
                    onClick={checkCourseStatus}
                    className="w-full py-2 px-4 rounded-lg font-medium text-sm bg-gray-100 text-gray-700 hover:bg-gray-200 transition-colors border border-gray-300"
                  >
                    <span className="flex items-center justify-center">
                      <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                      Check if Course Was Created (Recovery)
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Progress Modal */}
      {showProgressModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg shadow-xl max-w-2xl w-full mx-4 max-h-[80vh] overflow-hidden">
            <div className="p-6 border-b border-gray-200">
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-semibold text-gray-900">Creating Course</h3>
                <button
                  onClick={() => setShowProgressModal(false)}
                  className="text-gray-400 hover:text-gray-600"
                >
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>
            
            <div className="p-6">
              {/* Progress Bar */}
              <div className="mb-6">
                <div className="flex justify-between items-center mb-2">
                  <span className="text-sm font-medium text-gray-700">
                    {currentStep === 'initializing' && '🔧 Initializing...'}
                    {currentStep === 'querying_pinecone' && '🔍 Searching knowledge base...'}
                    {currentStep === 'generating_content' && '🤖 Generating course content...'}
                    {currentStep === 'creating_course' && '📚 Creating course in Tutor LMS...'}
                    {currentStep === 'generating_images' && '🎨 Generating professional images with AI...'}
                    {currentStep === 'adding_lessons' && '📖 Adding lessons...'}
                    {currentStep === 'creating_quizzes' && '❓ Creating quizzes...'}
                    {currentStep === 'finalizing' && '🎯 Finalizing course...'}
                    {currentStep === 'completed' && '✅ Course created successfully!'}
                  </span>
                  <span className="text-sm text-gray-500">{progress}%</span>
                </div>
                <div className="w-full bg-gray-200 rounded-full h-2">
                  <div 
                    className="bg-blue-600 h-2 rounded-full transition-all duration-300"
                    style={{ width: `${progress}%` }}
                  ></div>
                </div>
              </div>

              {/* Logs */}
              <div className="bg-gray-50 rounded-lg p-4 max-h-64 overflow-y-auto">
                <h4 className="text-sm font-medium text-gray-700 mb-3">Process Logs:</h4>
                <div className="space-y-1">
                  {logs.map((log, index) => (
                    <div key={index} className="text-sm text-gray-600 font-mono">
                      {log}
                    </div>
                  ))}
                </div>
              </div>

              {/* Success Message */}
              {createdCourse && (
                <div className="mt-6 p-4 bg-green-50 border border-green-200 rounded-lg">
                  <h4 className="text-lg font-semibold text-green-800 mb-2">Course Created Successfully!</h4>
                  <p className="text-green-700 mb-3">Your course has been created in Tutor LMS.</p>
                  <div className="flex flex-wrap gap-3">
                    <a
                      href={createdCourse.permalink || (createdCourse.id ? `https://wordpress-1537294-5934650.cloudwaysapps.com/wp-admin/post.php?post=${createdCourse.id}&action=edit` : '#')}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors"
                    >
                      View in LMS
                    </a>
                    <button
                      type="button"
                      onClick={() => router.push('/admin-dashboard')}
                      className="inline-block px-4 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700 transition-colors"
                    >
                      View in Dashboard
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default CourseBuilder
