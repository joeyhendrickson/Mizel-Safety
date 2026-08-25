import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { createClient } from '@supabase/supabase-js'
import { queryPineconeContent, generateEnhancedCourse, createCourseInTutorLMS } from '@/lib/course-builder-helpers'

// Allow long Tutor LMS + image generation runs (Pro max is 800s with Fluid Compute)
export const maxDuration = 800
export const runtime = 'nodejs'

/** Log for debugging. Uses console only (safe on Vercel/serverless read-only filesystem). */
function logDebug(message: string, data?: any) {
  console.log(`[course-builder] ${message}`, data ?? '')
}

export async function POST(request: NextRequest) {
  try {
    const courseData = await request.json()
    
    // Create a readable stream for real-time progress updates
    const stream = new ReadableStream({
      start(controller) {
        // Send initial status
        const initialData = JSON.stringify({
          type: 'status',
          message: '🚀 Starting course creation process...',
          step: 'initializing',
          progress: 0
        }) + '\n\n'
        controller.enqueue(new TextEncoder().encode(`data: ${initialData}`))

        // Execute the course creation pipeline
        executeCourseCreation(courseData, controller)
      }
    })

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Cache-Control'
      }
    })
    
  } catch (error: any) {
    console.error('❌ Course creation failed:', error)
    
    return NextResponse.json({
      success: false,
      message: 'Course creation failed',
      error: error.message
    }, { status: 500 })
  }
}

async function executeCourseCreation(courseData: any, controller: ReadableStreamDefaultController) {
  // Track if client is still connected
  let clientConnected = true
  
  // Try to send progress, but don't fail if client disconnected
  const safeSendProgress = async (step: string, progress: number, message: string) => {
    if (!clientConnected) {
      logDebug(`⚠️ Client disconnected, but continuing: ${message}`)
      return
    }
    
    try {
      await sendProgress(controller, step, progress, message)
    } catch (error: any) {
      if (error.message?.includes('closed') || error.message?.includes('aborted')) {
        clientConnected = false
        logDebug(`⚠️ Client disconnected during ${step}. Backend will continue processing...`)
      } else {
        throw error
      }
    }
  }
  
  try {
    logDebug('Course creation started with data:', courseData)
    
    // Step 1: Query Pinecone for relevant content (direct function call)
    await safeSendProgress('querying_pinecone', 10, '🔍 Searching knowledge base for relevant content...')
    
    const contentResult = await queryPineconeContent({
      title: courseData.title,
      description: courseData.description,
      duration: 3,
      difficulty: courseData.difficulty
    })

    if (!contentResult.success) {
      logDebug('Content query failed:', contentResult)
      throw new Error(contentResult.message || 'Failed to query course content')
    }

    await safeSendProgress('content_found', 20, `📊 Found ${contentResult.content.total} relevant documents`)

    // Step 2: Generate enhanced course structure with AI (direct function call)
    await safeSendProgress('generating_content', 30, '🤖 Generating comprehensive course structure and content...')
    
    const generateResult = await generateEnhancedCourse({
      courseData,
      content: contentResult.content
    })

    if (!generateResult.success) {
      console.error('Generate course failed:', generateResult)
      logDebug('Generate result failed:', generateResult)
      throw new Error(generateResult.message || 'Failed to generate course structure')
    }
    
    console.log('Generate course result:', generateResult)

    await safeSendProgress('content_generated', 50, `✅ Generated ${generateResult.statistics.totalTopics} topics, ${generateResult.statistics.totalLessons} lessons, ${generateResult.statistics.totalQuizzes} quizzes`)

    // Step 3: Create enhanced course in Tutor LMS (direct function call)
    await safeSendProgress('creating_course', 60, '📚 Creating comprehensive course in Tutor LMS...')
    
    logDebug('Sending to Tutor LMS:', {
      courseTitle: generateResult.courseStructure?.course?.title,
      topicsCount: generateResult.courseStructure?.topics?.length,
      lessonsCount: generateResult.courseStructure?.topics?.reduce((sum: number, topic: any) => sum + topic.lessons.length, 0),
      quizzesCount: generateResult.courseStructure?.topics?.filter((t: any) => t.quiz).length,
      hasOverview: !!generateResult.courseStructure?.course?.overview,
      hasLearningObjectives: generateResult.courseStructure?.course?.learningObjectives?.length > 0
    })
    
    const topicsTotal = generateResult.courseStructure?.topics?.length || 1
    const tutorResult = await createCourseInTutorLMS(
      generateResult.courseStructure, 
      courseData.generateFeaturedImage,
      courseData.searchImages,
      async (message: string, topicIndex?: number) => {
        const pct = topicIndex == null
          ? 62
          : Math.min(78, 62 + Math.round(((topicIndex + 1) / topicsTotal) * 16))
        await safeSendProgress('creating_course', pct, message)
      }
    )
    logDebug('Tutor LMS result:', tutorResult)
    
    if (!tutorResult.success) {
      console.error('Tutor LMS failed:', tutorResult)
      const detail = tutorResult.error || tutorResult.message || 'Unknown error'
      throw new Error(detail)
    }

    await safeSendProgress('course_created', 80, '✅ Complete course created successfully in Tutor LMS')

    // Step 4: Finalize
    await safeSendProgress('finalizing', 90, '🎯 Finalizing course setup with all content...')
    
    // Simulate finalization steps
    await new Promise(resolve => setTimeout(resolve, 1000))

    // Log completion for later retrieval
    logDebug('✅ Course creation completed successfully:', {
      courseId: tutorResult.courseId,
      title: courseData.title,
      permalink: tutorResult.permalink,
      statistics: generateResult.statistics,
      timestamp: new Date().toISOString()
    })

    const baseUrl = (process.env.TUTOR_BASE_URL || '').replace(/\/$/, '') || 'https://wordpress-1537294-5934650.cloudwaysapps.com'
    const permalink = tutorResult.permalink || (tutorResult.courseId ? `${baseUrl}/wp-admin/post.php?post=${tutorResult.courseId}&action=edit` : '')

    const savedCourseData = {
      id: tutorResult.courseId,
      title: courseData.title,
      description: generateResult.courseStructure?.course?.description || '',
      createdAt: new Date().toISOString(),
      status: 'draft',
      permalink,
      statistics: generateResult.statistics
    }

    if (process.env.VERCEL === '1') {
      try {
        const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || ''
        const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || ''
        if (supabaseUrl && supabaseKey) {
          const supabase = createClient(supabaseUrl, supabaseKey)
          const { error } = await supabase.from('created_courses').upsert(
            {
              id: savedCourseData.id,
              title: savedCourseData.title,
              description: savedCourseData.description,
              created_at: savedCourseData.createdAt,
              status: savedCourseData.status,
              permalink: savedCourseData.permalink ?? null,
              statistics: savedCourseData.statistics ?? null
            },
            { onConflict: 'id' }
          )
          if (error) {
            logDebug('⚠️ Supabase created_courses upsert failed:', error.message, error.code)
          } else {
            logDebug('✅ Course saved to created_courses (Supabase):', tutorResult.courseId)
          }
        } else {
          logDebug('Skipping created_courses save (Supabase not configured)')
        }
      } catch (err: any) {
        logDebug('⚠️ Failed to save course to Supabase:', err?.message)
      }
    } else {
      try {
        const coursesFile = path.join(process.cwd(), 'created-courses.json')
        let createdCourses: any[] = []
        if (fs.existsSync(coursesFile)) {
          try {
            const fileContent = fs.readFileSync(coursesFile, 'utf8')
            createdCourses = JSON.parse(fileContent)
          } catch (error) {
            logDebug('Error reading created courses file:', error)
            createdCourses = []
          }
        }
        const existingIndex = createdCourses.findIndex((c: any) => c.id === tutorResult.courseId)
        if (existingIndex >= 0) {
          createdCourses[existingIndex] = savedCourseData
        } else {
          createdCourses.push(savedCourseData)
        }
        fs.writeFileSync(coursesFile, JSON.stringify(createdCourses, null, 2))
        logDebug('✅ Course saved to tracking file:', tutorResult.courseId)
      } catch (error: any) {
        logDebug('⚠️ Failed to save course to tracking file:', error.message)
      }
    }

    // Step 6: Complete - only send if client still connected
    if (clientConnected) {
      const finalData = JSON.stringify({
        type: 'complete',
        message: '🎉 Complete course created successfully!',
        step: 'completed',
        progress: 100,
        course: {
          id: tutorResult.courseId,
          title: courseData.title,
          permalink,
          statistics: generateResult.statistics,
          hasFullContent: true,
          includesCurriculum: true,
          includesQuizzes: true,
          includesMetadata: true
        },
        timestamp: new Date().toISOString()
      }) + '\n\n'
      
      try {
        controller.enqueue(new TextEncoder().encode(`data: ${finalData}`))
        controller.close()
      } catch (error) {
        logDebug('⚠️ Could not send completion to client (disconnected), but course was created successfully')
      }
    } else {
      logDebug('✅ Course created successfully, but client was disconnected. Course ID:', tutorResult.courseId)
    }

  } catch (error: any) {
    console.error('Error in course creation pipeline:', error)
    
    const errorData = JSON.stringify({
      type: 'error',
      message: `❌ Course creation failed: ${error.message}`,
      step: 'error',
      progress: 0,
      timestamp: new Date().toISOString()
    }) + '\n\n'
    
    controller.enqueue(new TextEncoder().encode(`data: ${errorData}`))
    controller.close()
  }
}

async function sendProgress(controller: ReadableStreamDefaultController, step: string, progress: number, message: string) {
  const data = JSON.stringify({
    type: 'progress',
    message,
    step,
    progress,
    timestamp: new Date().toISOString()
  }) + '\n\n'
  
  controller.enqueue(new TextEncoder().encode(`data: ${data}`))
  
  // Small delay to make progress visible
  await new Promise(resolve => setTimeout(resolve, 500))
}
