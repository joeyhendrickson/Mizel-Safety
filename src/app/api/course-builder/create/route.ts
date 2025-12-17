import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { queryPineconeContent, generateEnhancedCourse, createCourseInTutorLMS } from '@/lib/course-builder-helpers'

// Helper function to log to file for debugging
function logToFile(message: string, data?: any) {
  const logMessage = `[${new Date().toISOString()}] ${message}${data ? '\n' + JSON.stringify(data, null, 2) : ''}\n`
  const logFile = path.join(process.cwd(), 'course-builder-debug.log')
  fs.appendFileSync(logFile, logMessage)
  console.log(message, data)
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
      logToFile(`⚠️ Client disconnected, but continuing: ${message}`)
      return
    }
    
    try {
      await sendProgress(controller, step, progress, message)
    } catch (error: any) {
      if (error.message?.includes('closed') || error.message?.includes('aborted')) {
        clientConnected = false
        logToFile(`⚠️ Client disconnected during ${step}. Backend will continue processing...`)
      } else {
        throw error
      }
    }
  }
  
  try {
    logToFile('Course creation started with data:', courseData)
    
    // Step 1: Query Pinecone for relevant content (direct function call)
    await safeSendProgress('querying_pinecone', 10, '🔍 Searching knowledge base for relevant content...')
    
    const contentResult = await queryPineconeContent({
      title: courseData.title,
      description: courseData.description,
      duration: 3,
      difficulty: courseData.difficulty
    })

    if (!contentResult.success) {
      logToFile('Content query failed:', contentResult)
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
      logToFile('Generate result failed:', generateResult)
      throw new Error(generateResult.message || 'Failed to generate course structure')
    }
    
    console.log('Generate course result:', generateResult)

    await safeSendProgress('content_generated', 50, `✅ Generated ${generateResult.statistics.totalTopics} topics, ${generateResult.statistics.totalLessons} lessons, ${generateResult.statistics.totalQuizzes} quizzes`)

    // Step 3: Create enhanced course in Tutor LMS (direct function call)
    await safeSendProgress('creating_course', 60, '📚 Creating comprehensive course in Tutor LMS...')
    
    logToFile('Sending to Tutor LMS:', {
      courseTitle: generateResult.courseStructure?.course?.title,
      topicsCount: generateResult.courseStructure?.topics?.length,
      lessonsCount: generateResult.courseStructure?.topics?.reduce((sum: number, topic: any) => sum + topic.lessons.length, 0),
      quizzesCount: generateResult.courseStructure?.topics?.filter((t: any) => t.quiz).length,
      hasOverview: !!generateResult.courseStructure?.course?.overview,
      hasLearningObjectives: generateResult.courseStructure?.course?.learningObjectives?.length > 0
    })
    
    const tutorResult = await createCourseInTutorLMS(
      generateResult.courseStructure, 
      courseData.generateFeaturedImage,
      courseData.searchImages
    )
    logToFile('Tutor LMS result:', tutorResult)
    
    if (!tutorResult.success) {
      console.error('Tutor LMS failed:', tutorResult)
      throw new Error(tutorResult.message || 'Failed to create course in Tutor LMS')
    }

    await safeSendProgress('course_created', 80, '✅ Comprehensive course created successfully in Tutor LMS')

    // Step 4: Finalize
    await safeSendProgress('finalizing', 90, '🎯 Finalizing course setup with all content...')
    
    // Simulate finalization steps
    await new Promise(resolve => setTimeout(resolve, 1000))

    // Log completion for later retrieval
    logToFile('✅ Course creation completed successfully:', {
      courseId: tutorResult.courseId,
      title: courseData.title,
      permalink: tutorResult.permalink,
      statistics: generateResult.statistics,
      timestamp: new Date().toISOString()
    })

    // Save course to tracking file (even if client disconnected)
    try {
      const coursesFile = path.join(process.cwd(), 'created-courses.json')
      let createdCourses: any[] = []
      
      if (fs.existsSync(coursesFile)) {
        try {
          const fileContent = fs.readFileSync(coursesFile, 'utf8')
          createdCourses = JSON.parse(fileContent)
        } catch (error) {
          logToFile('Error reading created courses file:', error)
          createdCourses = []
        }
      }
      
      // Add or update the course
      const existingIndex = createdCourses.findIndex((c: any) => c.id === tutorResult.courseId)
      const savedCourseData = {
        id: tutorResult.courseId,
        title: courseData.title,
        description: generateResult.courseStructure?.course?.description || '',
        createdAt: new Date().toISOString(),
        status: 'draft', // Courses are created as draft
        permalink: tutorResult.permalink,
        statistics: generateResult.statistics
      }
      
      if (existingIndex >= 0) {
        createdCourses[existingIndex] = savedCourseData
      } else {
        createdCourses.push(savedCourseData)
      }
      
      fs.writeFileSync(coursesFile, JSON.stringify(createdCourses, null, 2))
      logToFile('✅ Course saved to tracking file:', tutorResult.courseId)
    } catch (error: any) {
      logToFile('⚠️ Failed to save course to tracking file:', error.message)
      // Don't fail the whole process if tracking fails
    }

    // Step 6: Complete - only send if client still connected
    if (clientConnected) {
      const finalData = JSON.stringify({
        type: 'complete',
        message: '🎉 Comprehensive course created successfully!',
        step: 'completed',
        progress: 100,
        course: {
          id: tutorResult.courseId,
          title: courseData.title,
          permalink: tutorResult.permalink,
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
        logToFile('⚠️ Could not send completion to client (disconnected), but course was created successfully')
      }
    } else {
      logToFile('✅ Course created successfully, but client was disconnected. Course ID:', tutorResult.courseId)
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
